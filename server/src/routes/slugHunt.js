import { Router } from "express";
import { readFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { pool } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { requireDmView, requireDmEdit } from "../roles.js";
import { broadcastAll, notifyUser } from "../ws.js";
import { characterSkillMod } from "../characterRules.js";
import {
  huntAttemptsFor,
  huntFindsOnlyFloppers,
  huntThresholdFor,
  bondShotsFor,
  arcanaOddsFactor,
  FLOPPER_NAME,
} from "../huntRules.js";
import { applyLoyaltyShots, LOYALTY_TIER_LABELS } from "../loyaltyRules.js";
import { LOYALTY_TIER_MAX } from "../slugRules.js";
import { recordSlugpediaEntry } from "../slugpediaStore.js";
import { grantSlugFromTemplate } from "../slugGrant.js";
import { isTraveling } from "../travelService.js";
import { worldHasWildlife } from "../planetRules.js";
import { toClientTemplate } from "./slugTemplates.js";
import { toClientSlug } from "./slugs.js";

const router = Router();
router.use(requireAuth);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ODDS_PATH = path.join(__dirname, "..", "data", "slugHuntOdds.json");

// { areas: [...17 names], oddsByArea: { [name]: [{name,type,chance}] } } --
// generated from docs/Slugs - OG Slugs.csv, same source as the client copy
// at client/src/slugHuntOdds.json. A distribution per area summing to ~100%.
let ODDS = { areas: [], oddsByArea: {} };
try {
  ODDS = JSON.parse(readFileSync(ODDS_PATH, "utf8"));
} catch (err) {
  console.error("Could not load slug hunt odds:", err);
}

const PENDING_TTL_MS = 30 * 60 * 1000;
const PITY_MISS_LIMIT = 5; // this many misses in a row guarantees the next hunt

// Player succeeded on the hunt roll, waiting on the DM to approve/reroll the
// slug it turned up. In-memory and short-lived, same as diceRoll.js's
// pendingRolls -- a hunt is a live moment, not durable state.
const pendingHunts = new Map();

function cleanupExpired() {
  const cutoff = Date.now() - PENDING_TTL_MS;
  for (const [id, hunt] of pendingHunts) {
    if (hunt.createdAt < cutoff) pendingHunts.delete(id);
  }
}

function rollD20() {
  return 1 + Math.floor(Math.random() * 20);
}

// Consecutive-miss pity counter -- persists across rests (unlike the
// per-rest lock) so a long dry spell is eventually guaranteed a hit.
async function getMissStreak(userId) {
  const { rows } = await pool.query("SELECT misses FROM slug_hunt_streaks WHERE user_id = $1", [userId]);
  return rows[0]?.misses ?? 0;
}

async function resetMissStreak(userId) {
  await pool.query(
    "INSERT INTO slug_hunt_streaks (user_id, misses) VALUES ($1, 0) ON CONFLICT (user_id) DO UPDATE SET misses = 0",
    [userId]
  );
}

async function incrementMissStreak(userId) {
  await pool.query(
    `INSERT INTO slug_hunt_streaks (user_id, misses) VALUES ($1, 1)
     ON CONFLICT (user_id) DO UPDATE SET misses = slug_hunt_streaks.misses + 1`,
    [userId]
  );
}

function areaName(areaIndex) {
  return ODDS.areas[areaIndex] ?? `Planet ${areaIndex + 1}`;
}

// Weighted random slug for an area, restricted to names the DM actually has a
// template for (so approving can always add a real entry to the slugpedia).
// Returns a slug_templates row, or null if nothing is eligible.
// `arcanaMod` (the hunter's Arcana) tilts the weights toward rarer templates;
// a reroll by the DM keeps the same tilt. A hunter with Nature below 1 only
// ever turns up Floppers, whatever the planet's odds say.
async function pickSlugForArea(areaIndex, arcanaMod = 0, natureMod = 0) {
  if (huntFindsOnlyFloppers(natureMod)) {
    const { rows } = await pool.query("SELECT * FROM slug_templates WHERE name = $1 LIMIT 1", [FLOPPER_NAME]);
    return rows[0] ?? null;
  }
  const entries = ODDS.oddsByArea[areaName(areaIndex)] || [];
  if (entries.length === 0) return null;

  const wanted = entries.map((e) => e.name);
  const { rows: templates } = await pool.query(
    "SELECT * FROM slug_templates WHERE name = ANY($1)",
    [wanted]
  );
  const byName = new Map(templates.map((t) => [t.name, t]));

  const weighted = entries
    .filter((e) => e.chance > 0 && byName.has(e.name))
    .map((e) => ({ name: e.name, weight: e.chance * arcanaOddsFactor(arcanaMod, byName.get(e.name).rarity) }));
  if (weighted.length === 0) return null;

  const total = weighted.reduce((sum, e) => sum + e.weight, 0);
  let r = Math.random() * total;
  for (const e of weighted) {
    r -= e.weight;
    if (r <= 0) return byName.get(e.name);
  }
  return byName.get(weighted[weighted.length - 1].name);
}

// The player's tally for this rest: how many actions (hunts and bonding
// sessions) they've used, how many their Nature allows, how many finds they've
// made, and what the next hunt has to beat.
async function huntStatusFor(userId, character) {
  const { rows } = await pool.query("SELECT attempts, finds FROM slug_hunt_locks WHERE user_id = $1", [userId]);
  const used = rows[0]?.attempts ?? 0;
  const finds = rows[0]?.finds ?? 0;
  const natureMod = characterSkillMod(character, "nature");
  const maxAttempts = huntAttemptsFor(natureMod);
  const attemptsLeft = Math.max(0, maxAttempts - used);
  return {
    locked: attemptsLeft === 0,
    floppersOnly: huntFindsOnlyFloppers(natureMod),
    finds,
    attemptsUsed: used,
    maxAttempts,
    attemptsLeft,
    threshold: huntThresholdFor(finds),
    bondShots: bondShotsFor(characterSkillMod(character, "creatureHandling")),
  };
}

// Takes one of this rest's actions, or returns false when none are left. A
// single conditional upsert, so two clicks can't both spend the last one.
async function spendAction(userId, maxAttempts) {
  const { rowCount } = await pool.query(
    `INSERT INTO slug_hunt_locks (user_id, attempts) VALUES ($1, 1)
     ON CONFLICT (user_id) DO UPDATE SET attempts = slug_hunt_locks.attempts + 1
     WHERE slug_hunt_locks.attempts < $2`,
    [userId, maxAttempts]
  );
  return rowCount > 0;
}

const OUT_OF_ACTIONS = "You're out of actions this rest -- wait for the party to rest.";

function huntPayload(hunt, template) {
  return {
    id: hunt.id,
    initiatingUserId: hunt.initiatingUserId,
    initiatingName: hunt.initiatingName,
    area: hunt.area,
    areaName: areaName(hunt.area),
    roll: hunt.roll,
    modifier: hunt.modifier,
    total: hunt.total,
    slug: toClientTemplate(template),
    at: Date.now(),
  };
}

async function notifyDungeonMasters(payload) {
  // DM Assistants see the pending list too (read-only), so they hear about it.
  const { rows } = await pool.query("SELECT id FROM users WHERE role IN ('Dungeon Master', 'DM Assistant')");
  for (const row of rows) notifyUser(row.id, payload);
}

// Drops a line into Party Chat. `role` picks the styling: "Dungeon Master"
// gets the highlighted DM treatment (a successful find), anything else is a
// plain message bubble (a hunt that came up empty).
async function postChatMessage(role, body) {
  const { rows } = await pool.query(
    `INSERT INTO messages (user_id, username, role, body)
     VALUES (NULL, 'Slug Hunt', $1, $2)
     RETURNING id, user_id, username, role, body, meta, created_at`,
    [role, body]
  );
  broadcastAll({
    type: "chat-message",
    message: {
      id: rows[0].id,
      userId: rows[0].user_id,
      username: rows[0].username,
      role: rows[0].role,
      body: rows[0].body,
      meta: rows[0].meta,
      createdAt: rows[0].created_at,
    },
  });
}

// How many hunts the current player has left this rest.
router.get("/status", async (req, res) => {
  try {
    const { rows: charRows } = await pool.query("SELECT stats, proficiencies, expertise FROM characters WHERE user_id = $1", [req.user.sub]);
    if (!charRows[0]) return res.json({ locked: false, finds: 0, attemptsUsed: 0, maxAttempts: 1, attemptsLeft: 1, threshold: huntThresholdFor(0), bondShots: 1 });
    res.json(await huntStatusFor(req.user.sub, charRows[0]));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Could not load hunt status." });
  }
});

// A player attempts a hunt at the party's current location. Rolls d20 + Slug
// Handling server-side; on a total above the threshold a pending hunt is created
// and the DM(s) are prompted with a weighted-random slug to approve or reroll. A
// rest allows as many actions as the hunter's Nature earns (see huntRules.js),
// shared with bonding, and every find raises the threshold for the next.
router.post("/attempt", async (req, res) => {
  try {
    const { rows: charRows } = await pool.query(
      "SELECT name, stats, proficiencies, expertise FROM characters WHERE user_id = $1",
      [req.user.sub]
    );
    const character = charRows[0];
    if (!character) {
      return res.status(400).json({ error: "You don't have a character sheet yet." });
    }

    // Nothing to hunt in deep space -- wait until the ship lands.
    if (await isTraveling()) {
      return res.status(409).json({ error: "The ship is in transit -- you can hunt once it lands." });
    }

    const { rows: settingRows } = await pool.query(
      "SELECT slug_hunt_area FROM campaign_settings WHERE id = 1"
    );
    const area = settingRows[0]?.slug_hunt_area ?? 0;

    // Some worlds (The Threshold) are dead hulls in vacuum -- no slugs live there.
    if (!worldHasWildlife(area)) {
      return res.status(409).json({ error: `No slugs live on ${areaName(area)} -- there's nothing to hunt here.` });
    }

    const before = await huntStatusFor(req.user.sub, character);
    if (before.attemptsLeft < 1) {
      return res.status(409).json({ error: OUT_OF_ACTIONS });
    }

    const modifier = characterSkillMod(character, "creatureHandling");
    const arcanaMod = characterSkillMod(character, "arcana");
    const natureMod = characterSkillMod(character, "nature");
    const roll = rollD20();
    const total = roll + modifier;

    // Pity rule: five misses in a row guarantees the next hunt succeeds,
    // regardless of the roll, so a bad-luck streak can't run forever.
    const missStreak = await getMissStreak(req.user.sub);
    const pityBreak = missStreak >= PITY_MISS_LIMIT;
    const success = pityBreak || total > before.threshold;

    // Arcana tilts which slug turns up; settle that before the attempt is
    // spent so an empty catalogue never costs a try.
    const template = success ? await pickSlugForArea(area, arcanaMod, natureMod) : null;
    if (success && !template) {
      return res.status(409).json({
        error: "No slugs are catalogued for this area yet -- ask the DM to import the slug templates.",
      });
    }

    // Spend the action; a success also raises the bar for the next hunt.
    if (!(await spendAction(req.user.sub, before.maxAttempts))) {
      return res.status(409).json({ error: OUT_OF_ACTIONS });
    }
    if (success) {
      await pool.query("UPDATE slug_hunt_locks SET finds = finds + 1 WHERE user_id = $1", [req.user.sub]);
    }
    const after = await huntStatusFor(req.user.sub, character);
    notifyUser(req.user.sub, { type: "slug-hunt-lock", userId: req.user.sub, status: after });

    if (!success) {
      await incrementMissStreak(req.user.sub);
      await postChatMessage(
        "Player",
        `${character.name} tried a slug hunt on ${areaName(area)} but found nothing.`
      );
      return res.json({ success: false, roll, modifier, total, threshold: before.threshold, area, areaName: areaName(area), status: after });
    }

    await resetMissStreak(req.user.sub);

    cleanupExpired();
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const hunt = {
      id,
      initiatingUserId: req.user.sub,
      initiatingName: character.name,
      area,
      slugTemplateId: template.id,
      arcanaMod,
      natureMod,
      roll,
      modifier,
      total,
      createdAt: Date.now(),
    };
    pendingHunts.set(id, hunt);

    await notifyDungeonMasters({ type: "slug-hunt-offered", hunt: huntPayload(hunt, template) });

    res.status(201).json({ success: true, roll, modifier, total, area, areaName: areaName(area), pityBreak, status: after });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Could not attempt the hunt." });
  }
});

// Bonding: one of the same rest actions, spent on one of the player's own slugs
// instead of a hunt. No roll -- it adds as many loyalty "shots" as their Slug
// Handling modifier (at least one). Works anywhere, in transit included.
router.post("/bond", async (req, res) => {
  const slugId = Number(req.body?.slugId);
  if (!Number.isInteger(slugId)) return res.status(400).json({ error: "Choose a slug to bond with." });
  try {
    const { rows: charRows } = await pool.query(
      "SELECT name, stats, proficiencies, expertise FROM characters WHERE user_id = $1",
      [req.user.sub]
    );
    const character = charRows[0];
    if (!character) return res.status(400).json({ error: "You don't have a character sheet yet." });

    const { rows: slugRows } = await pool.query("SELECT * FROM slugs WHERE id = $1 AND user_id = $2", [slugId, req.user.sub]);
    const slug = slugRows[0];
    if (!slug) return res.status(404).json({ error: "Slug not found." });
    const label = slug.nickname || slug.name;
    if (slug.loyalty_tier >= LOYALTY_TIER_MAX) {
      return res.status(400).json({ error: `${label} is already Bonded -- there's nothing more to earn.` });
    }

    const before = await huntStatusFor(req.user.sub, character);
    if (before.attemptsLeft < 1 || !(await spendAction(req.user.sub, before.maxAttempts))) {
      return res.status(409).json({ error: OUT_OF_ACTIONS });
    }

    const handling = characterSkillMod(character, "creatureHandling");
    const next = applyLoyaltyShots(slug.loyalty_tier, slug.loyalty_progress, before.bondShots, handling);
    const { rows: updated } = await pool.query(
      "UPDATE slugs SET loyalty_tier = $1, loyalty_progress = $2 WHERE id = $3 RETURNING *",
      [next.tier, next.progress, slugId]
    );
    const after = await huntStatusFor(req.user.sub, character);
    notifyUser(req.user.sub, { type: "slug-hunt-lock", userId: req.user.sub, status: after });
    broadcastAll({ type: "slug-updated", userId: req.user.sub, slug: toClientSlug(updated[0]) });
    broadcastAll({ type: "slug-loyalty-changed", userId: req.user.sub });
    if (next.rose) notifyUser(req.user.sub, { type: "slug-tier-up", slugId, slugName: label, tier: next.tier });

    await postChatMessage(
      "Player",
      `${character.name} spent some time bonding with ${label}.` +
        (next.rose ? ` ${label} is now ${LOYALTY_TIER_LABELS[next.tier]}!` : "")
    );

    res.json({
      shots: before.bondShots,
      rose: next.rose,
      tierLabel: LOYALTY_TIER_LABELS[next.tier],
      slug: toClientSlug(updated[0]),
      status: after,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Could not bond with that slug." });
  }
});

router.get("/pending", requireDmView, async (req, res) => {
  cleanupExpired();
  try {
    const hunts = [];
    for (const hunt of pendingHunts.values()) {
      const { rows } = await pool.query("SELECT * FROM slug_templates WHERE id = $1", [hunt.slugTemplateId]);
      if (rows[0]) hunts.push(huntPayload(hunt, rows[0]));
    }
    res.json({ hunts });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Could not load pending hunts." });
  }
});

router.post("/:id/reroll", requireDmEdit, async (req, res) => {
  const hunt = pendingHunts.get(req.params.id);
  if (!hunt) {
    return res.status(404).json({ error: "This hunt has expired or was already resolved." });
  }
  try {
    const template = await pickSlugForArea(hunt.area, hunt.arcanaMod ?? 0, hunt.natureMod ?? 0);
    if (!template) {
      return res.status(409).json({ error: "No eligible slugs to reroll." });
    }
    hunt.slugTemplateId = template.id;
    const payload = huntPayload(hunt, template);
    await notifyDungeonMasters({ type: "slug-hunt-updated", hunt: payload });
    res.json({ hunt: payload });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Could not reroll." });
  }
});

router.post("/:id/approve", requireDmEdit, async (req, res) => {
  const hunt = pendingHunts.get(req.params.id);
  if (!hunt) {
    return res.status(404).json({ error: "This hunt has expired or was already resolved." });
  }
  try {
    const { rows } = await pool.query("SELECT * FROM slug_templates WHERE id = $1", [hunt.slugTemplateId]);
    const template = rows[0];
    if (!template) {
      pendingHunts.delete(hunt.id);
      return res.status(409).json({ error: "That slug template no longer exists -- reroll." });
    }

    pendingHunts.delete(hunt.id);

    // The find joins the hunter's own slugs. Granting also records the party
    // slugpedia entry ("once seen, always known"; a no-op if already known).
    const given = await grantSlugFromTemplate(template.id, hunt.initiatingUserId);
    if (!given) await recordSlugpediaEntry({ ...template, template_id: template.id });

    await postChatMessage(
      "Dungeon Master",
      `${hunt.initiatingName} tracked down a wild ${template.name} -- a ${template.type}-type slug -- on ${areaName(hunt.area)}` +
        (given ? ", and it joined their slugs." : ".")
    );

    await notifyDungeonMasters({ type: "slug-hunt-resolved", id: hunt.id });
    notifyUser(hunt.initiatingUserId, {
      type: "slug-hunt-resolved",
      id: hunt.id,
      outcome: "found",
      slugName: template.name,
      slugType: template.type,
    });

    res.json({ ok: true, slug: toClientTemplate(template) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Could not approve the hunt." });
  }
});

router.post("/:id/dismiss", requireDmEdit, async (req, res) => {
  const hunt = pendingHunts.get(req.params.id);
  if (!hunt) {
    return res.status(404).json({ error: "This hunt has expired or was already resolved." });
  }
  try {
    pendingHunts.delete(hunt.id);
    // A waved-off find doesn't count against the next hunt's threshold.
    await pool.query("UPDATE slug_hunt_locks SET finds = GREATEST(0, finds - 1) WHERE user_id = $1", [hunt.initiatingUserId]);
    const { rows: chars } = await pool.query("SELECT stats, proficiencies, expertise FROM characters WHERE user_id = $1", [
      hunt.initiatingUserId,
    ]);
    if (chars[0]) {
      const status = await huntStatusFor(hunt.initiatingUserId, chars[0]);
      notifyUser(hunt.initiatingUserId, { type: "slug-hunt-lock", userId: hunt.initiatingUserId, status });
    }
    // Same plain-theme note as a failed roll -- the DM waving it off reads to
    // the table as the hunt simply turning up nothing.
    await postChatMessage(
      "Player",
      `${hunt.initiatingName} tried a slug hunt on ${areaName(hunt.area)} but found nothing.`
    );
    await notifyDungeonMasters({ type: "slug-hunt-resolved", id: hunt.id });
    notifyUser(hunt.initiatingUserId, { type: "slug-hunt-resolved", id: hunt.id, outcome: "dismissed" });
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Could not dismiss the hunt." });
  }
});

export default router;
