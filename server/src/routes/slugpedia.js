import { Router } from "express";
import { pool } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { toClientSlugpediaEntry } from "../slugpediaStore.js";

const router = Router();

// The slugpedia is party knowledge, not DM-only prep -- every approved user
// (player or DM) can read it.
router.use(requireAuth);

router.get("/", async (req, res) => {
  try {
    // `is_new` is per user: never looked at, or caught since they last looked.
    const { rows } = await pool.query(
      `SELECT e.*, (v.entry_id IS NULL OR (e.discovered AND NOT v.seen_discovered)) AS is_new
       FROM slugpedia_entries e
       LEFT JOIN slugpedia_views v ON v.entry_id = e.id AND v.user_id = $1
       ORDER BY e.name ASC, e.first_seen_at ASC`,
      [req.user.sub]
    );
    res.json({ entries: rows.map((row) => ({ ...toClientSlugpediaEntry(row), isNew: row.is_new })) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Could not load the slugpedia." });
  }
});

// The user has looked at these entries, so they lose their "New" tag.
router.post("/seen", async (req, res) => {
  const ids = req.body?.ids;
  if (!Array.isArray(ids) || ids.length > 500 || !ids.every((id) => Number.isInteger(id) && id > 0 && id < 2 ** 31)) {
    return res.status(400).json({ error: "ids must be a list of entry ids." });
  }
  try {
    await pool.query(
      `INSERT INTO slugpedia_views (user_id, entry_id, seen_discovered)
       SELECT $1, id, discovered FROM slugpedia_entries WHERE id = ANY($2::int[])
       ON CONFLICT (user_id, entry_id) DO UPDATE SET seen_discovered = EXCLUDED.seen_discovered`,
      [req.user.sub, ids]
    );
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Could not mark those entries as read." });
  }
});

// Which slug *templates* have ever shown up in the slugpedia -- used to
// restrict the NPC-guessing gallery to slugs the party has actually seen
// before (see routes/npcTemplates.js). A one-off slug with no template
// (template_id null) can't be guessed against since guessing works by
// template id, so those never appear here.
router.get("/known-template-ids", async (req, res) => {
  try {
    const { rows } = await pool.query(
      "SELECT DISTINCT template_id FROM slugpedia_entries WHERE template_id IS NOT NULL"
    );
    res.json({ templateIds: rows.map((r) => r.template_id) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Could not load known slugs." });
  }
});

export default router;
