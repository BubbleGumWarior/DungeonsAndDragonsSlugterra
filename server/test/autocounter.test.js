import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluateAutoCounter } from "../src/autoCounter.js";

const slug = (over = {}) => ({ id: 1, name: "S", type: "Earth", clash_power: 6, clash_defense: 6, ap_cost: 1, ...over });

// An ordinary NPC (+2) facing an ordinary shooter (+5): about a 1 in 5 dive.
const decide = (over = {}) =>
  evaluateAutoCounter({
    incoming: slug(),
    attacker: { current_grit: 40 },
    defender: { current_grit: 30, data: { dexMod: 2 } },
    counters: [],
    canDodge: true,
    dodgeFallback: true,
    acrobaticsMod: 2,
    windowMs: 1500,
    attackRoll: { roll: 12, attackTotal: 17, dc: 12 },
    rand: () => 0,
    ...over,
  });

test("dodges at long odds when there is no counter", () => {
  assert.equal(decide().action, "dodge");
});

test("without the fallback the same shot is left to land", () => {
  assert.equal(decide({ dodgeFallback: false }).action, "none");
});

test("dodges instead of firing a counter that would lose", () => {
  assert.equal(decide({ counters: [slug({ id: 2, clash_power: 1, clash_defense: 1 })] }).action, "dodge");
});

test("a counter worth firing still comes first", () => {
  const result = decide({ counters: [slug({ id: 2, clash_power: 20, clash_defense: 20 })] });
  assert.equal(result.action, "counter");
  assert.equal(result.slugId, 2);
});

test("no dive when it cannot succeed", () => {
  assert.equal(decide({ attackRoll: { roll: 10, attackTotal: 50, dc: 12 } }).action, "none");
});

test("no dive when dodging isn't available", () => {
  assert.equal(decide({ canDodge: false }).action, "none");
});

test("a miss's blast is judged on every die, not only the ones that hit", () => {
  const shooter = { roll: 2, attackTotal: 7, dc: 30 };
  assert.equal(decide({ attackRoll: shooter }).action, "none");
  assert.equal(decide({ attackRoll: { ...shooter, dc: -Infinity } }).action, "dodge");
});
