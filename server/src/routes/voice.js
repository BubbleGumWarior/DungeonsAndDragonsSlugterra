import { Router } from "express";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { requireAuth } from "../middleware/auth.js";
import { requireDmView } from "../roles.js";

const router = Router();

router.use(requireAuth);

// Cloudflare Realtime TURN (https://developers.cloudflare.com/realtime/turn/)
// is the primary relay: STUN is free and unlimited and the first 1,000 GB/mo
// of TURN egress is free, versus the 500MB Metered trial this replaced. The
// TURN key's API token lives only in this process's environment (server/.env,
// gitignored) -- the client only ever sees the iceServers array handed back.
// Credentials are minted with a long TTL and cached here, so every player's
// join (and the client's periodic refresh) shares one Cloudflare call instead
// of minting a fresh credential each time.
const CLOUDFLARE_TTL_SECONDS = 24 * 60 * 60;
const CLOUDFLARE_CACHE_MS = 6 * 60 * 60 * 1000;
let cloudflareCache = null; // { iceServers, expiresAt }

async function fetchCloudflareIceServers() {
  const keyId = process.env.CLOUDFLARE_TURN_KEY_ID;
  const apiToken = process.env.CLOUDFLARE_TURN_API_TOKEN;
  if (!keyId || !apiToken) return null;

  if (cloudflareCache && cloudflareCache.expiresAt > Date.now()) return cloudflareCache.iceServers;

  const upstream = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${keyId}/credentials/generate-ice-servers`, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ ttl: CLOUDFLARE_TTL_SECONDS }),
  });
  if (!upstream.ok) {
    throw new Error(`Cloudflare TURN request failed: ${upstream.status}`);
  }
  const data = await upstream.json();
  // Cloudflare documents that port-53 URLs time out in browsers unless trickle
  // ICE is used, so they're dropped rather than left to slow down gathering.
  const iceServers = (data.iceServers || [])
    .map((server) => ({ ...server, urls: [].concat(server.urls).filter((url) => !/:53(\?|$)/.test(url)) }))
    .filter((server) => server.urls.length > 0);
  if (iceServers.length === 0) throw new Error("Cloudflare TURN response was empty");

  cloudflareCache = { iceServers, expiresAt: Date.now() + CLOUDFLARE_CACHE_MS };
  return iceServers;
}

// Legacy fallback: Metered's REST endpoint, used only when the Cloudflare
// variables above aren't set (e.g. an older server/.env).
async function fetchMeteredIceServers() {
  const url = process.env.METERED_TURN_CREDENTIALS_URL;
  if (!url) return null;
  const upstream = await fetch(url);
  if (!upstream.ok) {
    throw new Error(`Metered request failed: ${upstream.status}`);
  }
  return upstream.json();
}

// See VoiceChatContext.jsx's fetchIceServers for the client side of this.
router.get("/turn-credentials", async (req, res) => {
  try {
    const iceServers = (await fetchCloudflareIceServers()) ?? (await fetchMeteredIceServers());
    if (!iceServers) {
      return res.status(500).json({ error: "Voice chat TURN server is not configured." });
    }
    res.json({ iceServers });
  } catch (err) {
    console.error("Could not fetch TURN credentials:", err);
    res.status(502).json({ error: "Could not fetch TURN credentials." });
  }
});

// Flight recorder for voice chat (client/src/voiceHealth.js). Audio never
// passes through this server, so these client reports are the only way to see
// who isn't hearing whom. One JSON line each; read with
// scripts/voice-report.mjs. Rolls over so it can't grow without bound.
const HEALTH_LOG = process.env.VOICE_HEALTH_LOG || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../voice-health.log");
const HEALTH_LOG_MAX_BYTES = 10 * 1024 * 1024;

// Each caller's newest report, for the DM's connection indicator.
const REPORT_FRESH_MS = 15_000; // clients report every 5s
const latestReports = new Map(); // userId -> { at, peers }

// A pair is only as good as its worse side: either end seeing it down or
// relayed is enough to say so.
const LINK_RANK = { direct: 0, relay: 1, connecting: 2, down: 3 };

function linkStatus(peer) {
  if (peer.conn === "failed" || peer.conn === "disconnected") return "down";
  if (peer.conn !== "connected") return "connecting";
  return String(peer.path).includes("relay") ? "relay" : "direct";
}

router.get("/links", requireDmView, (req, res) => {
  const fresh = [...latestReports].filter(([, r]) => Date.now() - r.at < REPORT_FRESH_MS);
  const reporting = new Set(fresh.map(([userId]) => userId));
  const pairs = new Map(); // "low-high" -> { a, b, status }
  for (const [userId, report] of fresh) {
    for (const peer of report.peers) {
      const other = Number(peer?.id);
      if (!Number.isInteger(other)) continue;
      const [a, b] = [userId, other].sort((x, y) => x - y);
      const status = linkStatus(peer);
      const known = pairs.get(`${a}-${b}`);
      if (!known || LINK_RANK[status] > LINK_RANK[known.status]) pairs.set(`${a}-${b}`, { a, b, status });
    }
  }
  res.json({ reporting: [...reporting], links: [...pairs.values()].filter((p) => p.status !== "direct") });
});

router.post("/report", async (req, res) => {
  latestReports.set(Number(req.user.sub), { at: Date.now(), peers: Array.isArray(req.body?.peers) ? req.body.peers : [] });
  const line = JSON.stringify({ at: new Date().toISOString(), userId: req.user.sub, username: req.user.username, report: req.body });
  if (line.length > 20_000) return res.status(413).json({ error: "Report too large." });
  try {
    const size = await fs.stat(HEALTH_LOG).then((s) => s.size, () => 0);
    if (size > HEALTH_LOG_MAX_BYTES) await fs.rename(HEALTH_LOG, HEALTH_LOG.replace(/\.log$/, ".old.log"));
    await fs.appendFile(HEALTH_LOG, `${line}\n`);
    res.status(204).end();
  } catch (err) {
    console.error("Could not write voice health report:", err.message);
    res.status(500).json({ error: "Could not save the report." });
  }
});

export default router;
