// Who is hearing whom, from server/voice-health.log (see
// client/src/voiceHealth.js).   node scripts/voice-report.mjs [seconds=60] [logfile]
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const seconds = Number(process.argv[2] || 60);
const file = process.argv[3] || fileURLToPath(new URL("../server/voice-health.log", import.meta.url));
const rows = readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l));
const since = Date.parse(rows.at(-1).at) - seconds * 1000;
const recent = rows.filter((r) => Date.parse(r.at) >= since);

const people = new Map(); // userId -> { name, last report, per-peer totals }
for (const row of recent) {
  const person = people.get(row.userId) || { name: row.username, peers: new Map(), micPeak: 0 };
  person.last = row;
  person.micPeak = Math.max(person.micPeak, row.report.mic?.level || 0);
  for (const p of row.report.peers) {
    const t = person.peers.get(p.id) || { inBytes: 0, outBytes: 0, heard: 0, videoFrames: 0 };
    t.inBytes += p.inBytes;
    t.outBytes += p.outBytes;
    t.videoFrames += p.videoFrames;
    t.heard = Math.max(t.heard, p.heard);
    t.now = p;
    person.peers.set(p.id, t);
  }
  people.set(row.userId, person);
}

const name = (id) => people.get(id)?.name ?? `user ${id}`;
console.log(`${recent.length} reports over the last ${seconds}s, up to ${rows.at(-1).at}\n`);
for (const [id, person] of [...people].sort((a, b) => a[0] - b[0])) {
  const r = person.last.report;
  const browser = /(Edg|OPR|Firefox|CriOS|Chrome|Version)\/[\d.]+/.exec(r.agent)?.[0] ?? "?";
  const device = /\(([^)]*)\)/.exec(r.agent)?.[1] ?? "?";
  console.log(`== ${person.name} (${id})  ${browser} | ${device}`);
  console.log(
    `   playback=${r.context} pickedSpeaker=${r.outputPicked} selfMuted=${r.selfMuted} mode=${r.inputMode} hidden=${r.hidden}` +
      `\n   mic="${r.mic?.label}" state=${r.mic?.state} enabled=${r.mic?.enabled} systemMuted=${r.mic?.systemMuted} noiseCancel=${r.mic?.noiseCancel} loudest=${person.micPeak}`
  );
  for (const [peerId, t] of [...person.peers].sort((a, b) => a[0] - b[0])) {
    const p = t.now;
    console.log(
      `   <- ${name(peerId).padEnd(18)} ${p.conn}/${p.ice} ${p.path} audioIn=${(t.inBytes / 1024).toFixed(1)}KB heard=${t.heard}` +
        ` audioOut=${(t.outBytes / 1024).toFixed(1)}KB video=${t.videoFrames}f track=${p.track} sending=${p.sending}` +
        ` playback=${p.playback} element=${p.element} volume=${p.volume}`
    );
  }
}
