// The Slug Lab: a ship compartment where a player takes one of their slugs
// apart into components and fits components onto their other slugs. It only
// works while a slug-lab compartment on the active ship is online. A player
// acts on their own slugs; the Dungeon Master can act for any player (the
// components stay with whoever owned the slug); a DM Assistant only looks.

import { Router } from "express";
import { pool } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { canEditAsDm, canViewAsDm, isPlayerRole } from "../roles.js";
import { broadcastAll } from "../ws.js";
import { getShipEffects } from "../travelService.js";
import { shipEffects } from "../shipRules.js";
import { syncTempoAura } from "../slugAura.js";
import { camelFlag, componentPool, drawComponents, planFit } from "../labRules.js";
import { toClientSlug } from "./slugs.js";

const router = Router();
router.use(requireAuth);

class LabError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function toClientComponent(row) {
  const numeric = row.kind === "attack" || row.kind === "defense" || row.kind === "speed";
  return {
    id: row.id,
    kind: row.kind,
    value: numeric ? Number(row.value) : row.kind === "element" ? row.value : null,
    flag: row.kind === "flag" ? camelFlag(row.value) : null,
    sourceName: row.source_name,
  };
}

// Whose slugs this request is about.
function targetUser(req, asked) {
  if (isPlayerRole(req.user)) return req.user.sub;
  const id = Number(asked);
  return Number.isInteger(id) ? id : null;
}

// The lab, the slug's owner and a fight check, shared by both actions. Returns
// the owner's locked slug row and the lab's slot count.
async function openSlug(client, req, slugId) {
  if (!isPlayerRole(req.user) && !canEditAsDm(req.user)) {
    throw new LabError("You can look around the lab, but not use it.", 403);
  }
  const { rows: ships } = await client.query(
    "SELECT s.compartments FROM ships s JOIN campaign_settings c ON c.active_ship_id = s.id WHERE c.id = 1"
  );
  const slots = shipEffects(ships[0]?.compartments).labSlots;
  if (!slots) throw new LabError("There's no working Slug Lab aboard.", 409);

  const { rows } = await client.query("SELECT * FROM slugs WHERE id = $1 FOR UPDATE", [slugId]);
  const slug = rows[0];
  if (!slug || !slug.user_id || (isPlayerRole(req.user) && slug.user_id !== req.user.sub)) {
    throw new LabError("Slug not found.", 404);
  }
  const { rows: fighting } = await client.query(
    `SELECT 1 FROM combatants c JOIN encounters e ON e.id = c.encounter_id
     WHERE e.status = 'active' AND c.kind = 'character' AND c.ref_user_id = $1 LIMIT 1`,
    [slug.user_id]
  );
  if (fighting[0]) throw new LabError("The lab is off limits while the slug's owner is in a fight.", 409);
  return { slug, slots };
}

async function ownerName(client, userId) {
  const { rows } = await client.query("SELECT name FROM characters WHERE user_id = $1", [userId]);
  return rows[0]?.name ?? "A crew member";
}

async function postLabMessage(client, body) {
  const { rows } = await client.query(
    `INSERT INTO messages (user_id, username, role, body)
     VALUES (NULL, 'Slug Lab', 'Player', $1)
     RETURNING id, user_id, username, role, body, meta, created_at`,
    [body]
  );
  return rows[0];
}

function broadcastMessage(m) {
  broadcastAll({
    type: "chat-message",
    message: { id: m.id, userId: m.user_id, username: m.username, role: m.role, body: m.body, meta: m.meta, createdAt: m.created_at },
  });
}

// Runs `work` in a transaction and turns a LabError into its reply. Returns
// what `work` returned, or null once a reply has been sent.
async function inTransaction(res, failure, work) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    if (err instanceof LabError) res.status(err.status).json({ error: err.message });
    else {
      console.error(err);
      res.status(500).json({ error: failure });
    }
    return null;
  } finally {
    client.release();
  }
}

// Everything the lab window shows: how strong the lab is, one player's slugs and
// the components they've stored. DMs also get the crew list to choose from.
router.get("/", async (req, res) => {
  try {
    let crew = null;
    let userId = targetUser(req, req.query.userId);
    if (canViewAsDm(req.user)) {
      const { rows } = await pool.query(
        `SELECT c.user_id, c.name FROM characters c JOIN users u ON u.id = c.user_id
         WHERE u.role = 'Player' ORDER BY c.name ASC`
      );
      crew = rows.map((r) => ({ userId: r.user_id, name: r.name }));
      if (userId === null || !crew.some((c) => c.userId === userId)) userId = crew[0]?.userId ?? null;
    }
    const { labSlots } = await getShipEffects();
    const { rows: slugRows } = userId
      ? await pool.query("SELECT * FROM slugs WHERE user_id = $1 ORDER BY created_at ASC, id ASC", [userId])
      : { rows: [] };
    const { rows: components } = userId
      ? await pool.query("SELECT * FROM slug_components WHERE user_id = $1 ORDER BY id ASC", [userId])
      : { rows: [] };
    res.json({
      slots: labSlots,
      userId,
      crew,
      slugs: slugRows.map((row) => ({
        ...toClientSlug(row),
        // What a dismantle could turn up, so the choice is an informed one.
        parts: componentPool(row).map((p) => toClientComponent({ kind: p.kind, value: p.value, source_name: row.name })),
      })),
      components: components.map(toClientComponent),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Could not open the lab." });
  }
});

// Takes a slug apart for good.
router.post("/dismantle", async (req, res) => {
  const slugId = Number(req.body?.slugId);
  if (!Number.isInteger(slugId)) return res.status(400).json({ error: "Choose a slug to dismantle." });

  const done = await inTransaction(res, "Could not dismantle that slug.", async (client) => {
    const { slug, slots } = await openSlug(client, req, slugId);
    const components = [];
    for (const part of drawComponents(slug, slots)) {
      const { rows } = await client.query(
        "INSERT INTO slug_components (user_id, kind, value, source_name) VALUES ($1, $2, $3, $4) RETURNING *",
        [slug.user_id, part.kind, part.value, slug.name]
      );
      components.push(toClientComponent(rows[0]));
    }
    await client.query("DELETE FROM slugs WHERE id = $1", [slugId]);
    const label = slug.nickname ? `${slug.nickname} the ${slug.name}` : slug.name;
    const message = await postLabMessage(
      client,
      `${await ownerName(client, slug.user_id)}'s ${label} was dismantled in the Slug Lab, leaving ${components.length} components.`
    );
    return { components, message, userId: slug.user_id };
  });
  if (!done) return;

  broadcastAll({ type: "slug-updated", userId: done.userId, slug: null, slugId });
  broadcastMessage(done.message);
  // If it carried a Tempo Aura, the owner's other slugs lose the bonus.
  await syncTempoAura({ userId: done.userId }).catch((err) => console.error(err));
  res.json({ components: done.components });
});

// Fits one stored component onto a slug, using it up.
router.post("/fit", async (req, res) => {
  const slugId = Number(req.body?.slugId);
  const componentId = Number(req.body?.componentId);
  if (!Number.isInteger(slugId) || !Number.isInteger(componentId)) {
    return res.status(400).json({ error: "Choose a component and a slug." });
  }

  const done = await inTransaction(res, "Could not fit that component.", async (client) => {
    const { slug, slots } = await openSlug(client, req, slugId);
    const { rows: found } = await client.query(
      "SELECT * FROM slug_components WHERE id = $1 AND user_id = $2 FOR UPDATE",
      [componentId, slug.user_id]
    );
    const component = found[0];
    if (!component) throw new LabError("That component isn't in this slug's owner's stores.", 404);
    const plan = planFit(slug, component, slots);
    if (plan.error) throw new LabError(plan.error);
    // plan.column only ever comes from the fixed lists in labRules.js.
    const { rows } = await client.query(`UPDATE slugs SET "${plan.column}" = $1, mods = $2::jsonb WHERE id = $3 RETURNING *`, [
      plan.value,
      JSON.stringify(plan.mods),
      slugId,
    ]);
    await client.query("DELETE FROM slug_components WHERE id = $1", [componentId]);
    const message = await postLabMessage(
      client,
      `${await ownerName(client, slug.user_id)} fitted a part from a ${component.source_name} onto ${slug.nickname || slug.name} in the Slug Lab.`
    );
    return { row: rows[0], column: plan.column, message };
  });
  if (!done) return;

  // A fitted Tempo Aura re-sizes every one of the owner's slugs.
  let row = done.row;
  try {
    const changed = await syncTempoAura({ userId: row.user_id }, { fill: done.column === "tempo_aura" });
    row = changed.find((r) => r.id === row.id) ?? row;
  } catch (err) {
    console.error(err);
  }
  const slug = toClientSlug(row);
  broadcastAll({ type: "slug-updated", userId: slug.userId, slug });
  broadcastMessage(done.message);
  res.json({ slug });
});

export default router;
