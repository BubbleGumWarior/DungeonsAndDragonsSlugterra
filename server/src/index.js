import http from "http";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import express from "express";
import cors from "cors";
import "dotenv/config";
import { initSchema, pool } from "./db.js";
import { seedDefaultSlugTemplates, backfillSlugTemplateRarity, backfillSpeedstingerRicochet, backfillFandangoTempo, backfillMechanicFlags } from "./seedDefaultSlugs.js";
import authRouter from "./routes/auth.js";
import adminRouter from "./routes/admin.js";
import charactersRouter from "./routes/characters.js";
import settingsRouter from "./routes/settings.js";
import slugTemplatesRouter from "./routes/slugTemplates.js";
import slugsRouter from "./routes/slugs.js";
import blasterTemplatesRouter from "./routes/blasterTemplates.js";
import blastersRouter from "./routes/blasters.js";
import equipmentRouter from "./routes/equipment.js";
import equipmentTemplatesRouter from "./routes/equipmentTemplates.js";
import modTemplatesRouter from "./routes/modTemplates.js";
import modsRouter from "./routes/mods.js";
import mechaTemplatesRouter from "./routes/mechaTemplates.js";
import mechasRouter from "./routes/mechas.js";
import mechaModTemplatesRouter from "./routes/mechaModTemplates.js";
import mechaModsRouter from "./routes/mechaMods.js";
import chatRouter from "./routes/chat.js";
import challengeRouter from "./routes/challenge.js";
import diceRollRouter from "./routes/diceRoll.js";
import combatRouter from "./routes/combat.js";
import npcTemplatesRouter from "./routes/npcTemplates.js";
import gruntTemplatesRouter from "./routes/gruntTemplates.js";
import chronicleRouter from "./routes/chronicle.js";
import slugpediaRouter from "./routes/slugpedia.js";
import notesRouter from "./routes/notes.js";
import slugHuntRouter from "./routes/slugHunt.js";
import slugLabRouter from "./routes/slugLab.js";
import slugBundleRouter from "./routes/slugBundle.js";
import shipsRouter from "./routes/ships.js";
import travelRouter from "./routes/travel.js";
import voiceRouter from "./routes/voice.js";
import soundsRouter from "./routes/sounds.js";
import { syncDefaultSounds } from "./defaultSounds.js";
import marketRouter from "./routes/market.js";
import tradesRouter from "./routes/trades.js";
import consumablesRouter from "./routes/consumables.js";
import imagesRouter from "./routes/images.js";
import { seedDefaultShip } from "./seedDefaultShip.js";
import { seedDefaultOutfits } from "./seedDefaultOutfits.js";
import outfitsRouter from "./routes/outfits.js";
import fateRouter from "./routes/fate.js";
import { imageMiddleware } from "./imageStore.js";
import { requireAuth, signToken, assistantWriteGuard } from "./middleware/auth.js";
import { setupWebSocket, getOnlineUserIds } from "./ws.js";

const app = express();
app.use(cors());
app.use(express.json({ limit: "5mb" }));

// Big embedded images travel as cached /api/img/<hash> URLs instead of inline
// base64 -- see imageStore.js. The image endpoint itself sits outside the
// wrapper (it serves raw bytes, and needs no auth for an <img> tag).
app.use("/api/img", imagesRouter);
app.use("/api", imageMiddleware);
app.use("/api", assistantWriteGuard);

app.use("/api/auth", authRouter);
app.use("/api/admin", adminRouter);
app.use("/api/characters", charactersRouter);
app.use("/api/settings", settingsRouter);
app.use("/api/slug-templates", slugTemplatesRouter);
app.use("/api/slugs", slugsRouter);
app.use("/api/blaster-templates", blasterTemplatesRouter);
app.use("/api/blasters", blastersRouter);
app.use("/api/equipment", equipmentRouter);
app.use("/api/equipment-templates", equipmentTemplatesRouter);
app.use("/api/mod-templates", modTemplatesRouter);
app.use("/api/mods", modsRouter);
app.use("/api/mecha-templates", mechaTemplatesRouter);
app.use("/api/mechas", mechasRouter);
app.use("/api/mecha-mod-templates", mechaModTemplatesRouter);
app.use("/api/mecha-mods", mechaModsRouter);
app.use("/api/chat", chatRouter);
app.use("/api/challenge", challengeRouter);
app.use("/api/dice-roll", diceRollRouter);
app.use("/api/combat", combatRouter);
app.use("/api/npc-templates", npcTemplatesRouter);
app.use("/api/grunt-templates", gruntTemplatesRouter);
app.use("/api/chronicle", chronicleRouter);
app.use("/api/slugpedia", slugpediaRouter);
app.use("/api/notes", notesRouter);
app.use("/api/slug-hunt", slugHuntRouter);
app.use("/api/slug-lab", slugLabRouter);
app.use("/api/slug-bundle", slugBundleRouter);
app.use("/api/ships", shipsRouter);
app.use("/api/travel", travelRouter);
app.use("/api/voice", voiceRouter);
app.use("/api/sounds", soundsRouter);
app.use("/api/market", marketRouter);
app.use("/api/trades", tradesRouter);
app.use("/api/consumables", consumablesRouter);
app.use("/api/outfits", outfitsRouter);
app.use("/api/fate", fateRouter);

app.get("/api/presence/online", requireAuth, (req, res) => {
  res.json({ onlineUserIds: getOnlineUserIds() });
});

app.get("/api/me", requireAuth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      "SELECT id, username, role, status, must_change_password, theme, sound_volume, voice_input_mode, voice_peer_volumes, voice_cue_volume, voice_noise_cancel, master_volume, combat_sfx_volumes, ambient_volume, soundboard_volume FROM users WHERE id = $1",
      [req.user.sub]
    );
    const row = rows[0];
    if (!row) {
      return res.status(404).json({ error: "User not found." });
    }
    // The DM can change a role from the admin panel while this user is
    // signed in. The server already enforces the new role (requireAuth reads
    // it from the database), and a fresh token here brings the client's
    // stored token back in line so nothing still carries the old one.
    const refreshedToken = req.user.tokenRole && req.user.tokenRole !== row.role ? signToken(row) : undefined;
    res.json({
      token: refreshedToken,
      user: {
        id: row.id,
        username: row.username,
        role: row.role,
        status: row.status,
        mustChangePassword: row.must_change_password,
        theme: row.theme,
        soundVolume: row.sound_volume,
        voiceInputMode: row.voice_input_mode,
        voicePeerVolumes: row.voice_peer_volumes,
        voiceCueVolume: row.voice_cue_volume,
        voiceNoiseCancel: row.voice_noise_cancel,
        masterVolume: row.master_volume,
        combatSfxVolumes: row.combat_sfx_volumes,
        ambientVolume: row.ambient_volume,
        soundboardVolume: row.soundboard_volume,
      },
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Could not load user." });
  }
});

// Serves the built client (client/dist) when it exists, so the Cloudflare
// Tunnel can point straight at this process (port 4000) with no Vite dev
// server or its /api + /ws proxy in the path. Without a build (plain
// `npm run dev` in client/) this is skipped and Vite keeps serving the UI.
// Hashed /assets files never change, so they cache hard; index.html must
// always be revalidated so a new build is picked up on the next load.
const clientDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../client/dist");
if (fs.existsSync(path.join(clientDist, "index.html"))) {
  app.use(
    express.static(clientDist, {
      index: false,
      setHeaders(res, filePath) {
        if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        } else {
          res.setHeader("Cache-Control", "no-cache");
        }
      },
    })
  );
  app.get(/^\/(?!api(\/|$)|ws(\/|$)|assets\/).*/, (req, res) => {
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(path.join(clientDist, "index.html"));
  });
  console.log(`Serving built client from ${clientDist}`);
}

const port = process.env.PORT || 4000;
const server = http.createServer(app);
setupWebSocket(server);

initSchema()
  .then(() => seedDefaultSlugTemplates())
  .then(() => backfillSlugTemplateRarity())
  .then(() => backfillSpeedstingerRicochet())
  .then(() => backfillFandangoTempo())
  .then(() => backfillMechanicFlags())
  .then(() => seedDefaultShip())
  .then(() => seedDefaultOutfits())
  .then(() =>
    syncDefaultSounds()
      .then(({ added, removed }) => {
        if (added || removed) console.log(`Default sounds folder: ${added} added, ${removed} removed.`);
      })
      .catch((err) => console.warn("Could not read the default sounds folder:", err.message))
  )
  .then(() => {
    server.listen(port, () => console.log(`Server listening on port ${port}`));
  })
  .catch((err) => {
    console.error("Failed to initialize database schema:", err);
    process.exit(1);
  });
