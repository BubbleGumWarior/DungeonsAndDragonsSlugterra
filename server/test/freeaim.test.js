import test from "node:test";
import assert from "node:assert/strict";
import {
  AOE_RADIUS,
  aimCatchRadius,
  blastEscapePoint,
  isOffCentre,
  knockbackTarget,
  pickAimTarget,
} from "../src/combatRules.js";

const MAP = 1600; // marker scale 1
const slinger = (id, x, y, extra = {}) => ({ id, kind: "npc", x, y, mounted_on: null, ...extra });

test("a shot just beside a token clips it, a wider one hits the ground", () => {
  const foe = slinger(1, 500, 500);
  assert.equal(pickAimTarget({ x: 500, y: 528 }, [foe], { mapWidth: MAP })?.id, 1);
  assert.equal(pickAimTarget({ x: 500, y: 540 }, [foe], { mapWidth: MAP }), null);
});

test("a blast slug must be put on the token itself to count as a direct hit", () => {
  const foe = slinger(1, 500, 500);
  assert.equal(pickAimTarget({ x: 500, y: 528 }, [foe], { mapWidth: MAP, blast: true }), null);
  assert.equal(pickAimTarget({ x: 500, y: 512 }, [foe], { mapWidth: MAP, blast: true })?.id, 1);
});

test("the nearest token wins, and a rider beats their own mecha", () => {
  const near = slinger(2, 520, 500);
  assert.equal(pickAimTarget({ x: 515, y: 500 }, [slinger(1, 495, 500), near], { mapWidth: MAP })?.id, 2);
  const mecha = { id: 3, kind: "mecha", x: 500, y: 500, mounted_on: null };
  const rider = slinger(4, 500, 500, { mounted_on: 3 });
  assert.equal(pickAimTarget({ x: 510, y: 500 }, [mecha, rider], { mapWidth: MAP })?.id, 4);
  assert.equal(pickAimTarget({ x: 510, y: 500 }, [rider, mecha], { mapWidth: MAP })?.id, 4);
});

test("a wall between the landing spot and the token stops the clip, unless phasing", () => {
  const walls = [{ id: 1, x1: 400, y1: 515, x2: 600, y2: 515 }];
  const foe = slinger(1, 500, 500);
  assert.equal(pickAimTarget({ x: 500, y: 525 }, [foe], { mapWidth: MAP, walls }), null);
  assert.equal(pickAimTarget({ x: 500, y: 525 }, [foe], { mapWidth: MAP, walls, phases: true })?.id, 1);
});

test("catch and dead-centre sizes grow with the map like the drawn tokens", () => {
  assert.ok(aimCatchRadius("npc", 3200) > aimCatchRadius("npc", 1600));
  assert.equal(isOffCentre({ x: 506, y: 500 }, slinger(1, 500, 500), MAP), false);
  assert.equal(isOffCentre({ x: 512, y: 500 }, slinger(1, 500, 500), MAP), true);
});

test("knockback away from the landing spot throws a clipped target the other way", () => {
  const target = { x: 500, y: 500 };
  const { point } = knockbackTarget({ x: 500, y: 520 }, target, [], 32);
  assert.equal(point.x, 500);
  assert.equal(point.y, 468);
});

test("diving clear of a ground blast ends outside it, from anywhere inside", () => {
  const centre = { x: 500, y: 500 };
  for (const pos of [{ x: 500, y: 500 }, { x: 530, y: 500 }, { x: 500, y: 615 }]) {
    const dest = blastEscapePoint(centre, pos, AOE_RADIUS, 58, { x: 100, y: 500 });
    assert.ok(Math.hypot(dest.x - centre.x, dest.y - centre.y) > AOE_RADIUS);
  }
});

test("a wall can pin a diver inside the blast", () => {
  const centre = { x: 500, y: 500 };
  const walls = [{ id: 1, x1: 560, y1: 400, x2: 560, y2: 600 }];
  const dest = blastEscapePoint(centre, { x: 530, y: 500 }, AOE_RADIUS, 58, { x: 100, y: 500 }, walls);
  assert.ok(dest.x < 560);
  assert.ok(Math.hypot(dest.x - centre.x, dest.y - centre.y) <= AOE_RADIUS);
});
