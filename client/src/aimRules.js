// Client mirror of the free-aim rules in server/src/combatRules.js ("Free aim") and
// of the knockback / blast rules the preview draws. The server decides what really
// happens, so a drift here only ever means a wrong preview. Keep the numbers in sync.
import { SIMMER_BLAST_HEAT } from "./slugData.js";

const TOKEN_RADIUS = 16;
const MECHA_TOKEN_RADIUS = 24;
const RIDER_TOKEN_RADIUS = 11;
// A mounted rider is drawn up and to the right of the spot they share with their mecha.
const RIDER_OFFSET = 15;
const AIM_GRAZE_MARGIN = 16;
const AIM_DEAD_ZONE_FRACTION = 0.5;
const AOE_RADIUS = 120;
const MASSIVE_AOE_MULTIPLIER = 2;
const HAZARD_RADIUS = 180;
const ICE_PATCH_RADIUS = 60;

// Element pairs whose combo shoves. Any other listed combo drops Earth/Metal's
// shove; an unlisted pair keeps each element's own.
const SHOVING_COMBOS = ["Earth+Fire", "Air+Water", "Earth+Metal", "Earth+Plant"];
const NO_SHOVE_COMBOS = ["Earth+Water", "Fire+Metal", "Electricity+Metal"];

// What the armed slug (and its dual-shot partner) would do where it lands.
export function aimProfile(slug, partner, combatant) {
  const slugs = [slug, partner].filter(Boolean);
  const any = (flag) => slugs.some((s) => s[flag]);
  const pair = partner ? [slug.type, partner.type].sort().join("+") : null;
  const heavy = (type) => type === "Earth" || type === "Metal";
  const elementShoves = pair
    ? SHOVING_COMBOS.includes(pair) || (!NO_SHOVE_COMBOS.includes(pair) && slugs.some((s) => heavy(s.type)))
    : heavy(slug?.type);
  const heat = slug?.simmer ? Number(combatant?.statusEffects?.simmer?.[slug.id]) || 0 : 0;
  const blast = any("aoeBlast") || pair === "Air+Fire" || heat >= SIMMER_BLAST_HEAT;
  return {
    blastRadius: blast ? AOE_RADIUS * (any("massiveAoe") ? MASSIVE_AOE_MULTIPLIER : 1) : 0,
    shoves: !any("grapple") && (elementShoves || any("causesKnockback")),
    patchRadius: any("hazardMaker") || pair === "Earth+Fire" ? HAZARD_RADIUS : !pair && slug?.type === "Ice" ? ICE_PATCH_RADIUS : 0,
    phases: any("phasesWalls") || (!pair && slug?.type === "Dark") || pair === "Dark+Light" || pair === "Dark+Toxic",
    pierces: any("piercesWalls") || pair === "Fire+Metal" || pair === "Electricity+Metal" || pair === "Earth+Metal",
  };
}

const kindRadius = (c) => (c.kind === "mecha" ? MECHA_TOKEN_RADIUS : TOKEN_RADIUS);

// Where a combatant's token is actually drawn, relative to its real position.
export function drawnOffset(c, scale) {
  return c.mountedOn != null ? { x: RIDER_OFFSET * scale, y: -RIDER_OFFSET * scale } : { x: 0, y: 0 };
}

export const drawnRadius = (c, scale) => (c.mountedOn != null ? RIDER_TOKEN_RADIUS : kindRadius(c)) * scale;

// Distance along a->b (0..1) of the first wall crossed, or null if the way is clear.
export function wallCrossing(a, b, walls) {
  let nearest = null;
  for (const w of walls || []) {
    const d1x = b.x - a.x;
    const d1y = b.y - a.y;
    const d2x = w.x2 - w.x1;
    const d2y = w.y2 - w.y1;
    const denom = d1x * d2y - d1y * d2x;
    if (Math.abs(denom) < 1e-9) continue;
    const t = ((w.x1 - a.x) * d2y - (w.y1 - a.y) * d2x) / denom;
    const u = ((w.x1 - a.x) * d1y - (w.y1 - a.y) * d1x) / denom;
    if (t < 1e-6 || t > 1 || u < 0 || u > 1) continue;
    if (nearest === null || t < nearest) nearest = t;
  }
  return nearest;
}

// What a click at `cursor` (map units) shoots: a combatant (`target`, null for open
// ground), the point to send the server (`point`, in real positions), and whether
// it is dead on the target's centre. `combatants` is only what the viewer can see.
export function resolveAim(cursor, { combatants, shooterId, profile, walls, scale }) {
  let best = null;
  let bestDist = Infinity;
  for (const c of combatants) {
    const off = drawnOffset(c, scale);
    const d = Math.hypot(cursor.x - (c.x + off.x), cursor.y - (c.y + off.y));
    // Yourself, and anyone when a blast slug is armed, must be clicked squarely.
    const reach =
      c.id === shooterId || profile.blastRadius > 0 ? drawnRadius(c, scale) : (kindRadius(c) + AIM_GRAZE_MARGIN) * scale;
    if (d > reach || d >= bestDist) continue;
    const real = { x: cursor.x - off.x, y: cursor.y - off.y };
    if (c.id !== shooterId && !profile.phases && wallCrossing(real, c, walls) !== null) continue;
    best = { target: c, point: real };
    bestDist = d;
  }
  if (!best) return { target: null, point: cursor, centred: false };
  const { target, point } = best;
  const centred =
    target.id === shooterId || Math.hypot(point.x - target.x, point.y - target.y) <= kindRadius(target) * AIM_DEAD_ZONE_FRACTION * scale;
  return { target, point: centred ? { x: target.x, y: target.y } : point, centred };
}
