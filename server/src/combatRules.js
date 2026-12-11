// Combat system constants and pure-function rules. Centralized here (same
// spirit as characterRules.js / slugRules.js / mechaRules.js) so retuning a
// number never means hunting through route handlers.
//
// See docs/combat-system-design.md for the full spec these implement.

import { statModifier } from "./characterRules.js";
import { GATLING_AP_DISCOUNT, CANNON_CLASH_BONUS } from "./itemRules.js";
import { ENERGY_PIPS_MAX } from "./slugRules.js";

export { statModifier };
export { GATLING_AP_DISCOUNT, CANNON_CLASH_BONUS };

// ---- Movement -------------------------------------------------------------

export const MOVE_SPEED_PER_AP = 80; // map units moved per Move action -- walking distance only, shooting range/speed untouched (was 200; cut to 80 so a given walk costs 2.5x the AP)
// A mecha covers a character's normal walking distance times its own `speed`
// stat per Move-action AP -- speed 1 walks like a person, speed 3 covers three
// times the ground. A mounted rider moves at their mecha's rate, spending the
// mecha's AP (see /actions/move). Was a flat 12 units/speed-point, wholly
// disconnected from the walking scale.
export const MECHA_SPEED_PER_AP = (speed) => MOVE_SPEED_PER_AP * Math.max(1, speed || 1);
// How far a bludgeon (melee type) shoves its target -- half a step.
export const MELEE_KNOCKBACK_DISTANCE = MOVE_SPEED_PER_AP / 2;
export const MOUNT_RANGE = MOVE_SPEED_PER_AP; // 1 AP of walking -- how close you must be to mount/dismount, and how close a mecha must be to ram

// ---- Action costs -----------------------------------------------------

export const MOVE_AP_COST = 1;
// Patch Up (route /actions/hunker-down) has no fixed cost -- it sinks *all*
// remaining AP into the heal (see hunkerHeal / routes/combat.js). Kept only as
// the threshold above which the client asks for confirmation first.
export const HUNKER_MIN_AP = 1;
export const MOUNT_AP_COST = 1;
export const RAM_AP_COST = 2; // spent from the mecha's AP pool, on the rider's turn
export const SWITCH_WEAPON_AP_COST = 1;
// Dodge: a third counter-window reaction alongside firing a counter slug --
// no slug or energy pip spent, just a flat AP cost out of the defender's
// leftover AP, spent whether or not the dodge actually succeeds (same rule
// a slug counter already follows). See resolveDodgeAttempt in combat.js.
export const DODGE_AP_COST = 1;

// ---- Weapons ------------------------------------------------------------

// Exactly two equip slots exist per player (see blasters.js's equip route):
// 0 = primary, 1 = secondary. A character always starts a fight on their
// primary; Switch Weapon toggles between the two. Only slugs loaded into
// the *currently active* slot's blaster can be fired.
export const PRIMARY_WEAPON_SLOT = 0;
export const SECONDARY_WEAPON_SLOT = 1;

// ---- Base-type combat effects ----------------------------------------
// A handful of blaster base types (see BASE_TYPES in itemRules.js) do
// something in combat beyond their raw accuracy/range/mag stat line. Each
// helper is keyed on the fired blaster's `base_type` and no-ops for every
// other type, so the Shoot Slug flow can call them unconditionally.

// Bow: the one base type whose attack roll also folds in the shooter's own
// DEX modifier, on top of the usual blaster/quality/type/loyalty accuracy
// terms. `shooter` is the acting combatant row (dexMod lives on its data
// blob, defaulting to 0 for NPCs that never had one).
export function blasterTypeAccuracyBonus(blaster, shooter) {
  if (blaster?.base_type !== "Bow") return 0;
  return shooter?.data?.dexMod ?? 0;
}

// Gatling: every slug it fires costs GATLING_AP_DISCOUNT less AP to shoot,
// never dropping below 1.
export function gatlingShotApCost(blaster, baseApCost) {
  if (blaster?.base_type !== "Gatling") return baseApCost;
  return Math.max(1, baseApCost - GATLING_AP_DISCOUNT);
}

// Cannon: the slug it fires gets +CANNON_CLASH_BONUS clash power. Returns a
// cloned slug (never mutates the caller's row) so the boost can flow through
// both resolveClash and the eventual dealHit damage. Any other base type
// returns the slug untouched.
export function applyBlasterTypeToSlug(blaster, slug) {
  if (!slug || blaster?.base_type !== "Cannon") return slug;
  return { ...slug, clash_power: slug.clash_power + CANNON_CLASH_BONUS };
}

// ---- Loyalty tier modifiers -------------------------------------------

// A slug's loyalty tier (0-4, see LOYALTY_TIER_MIN/MAX in slugRules.js) isn't
// just flavor -- it shifts the slug's own effective clash power/defense, and
// its shooter's accuracy, everywhere in combat. Tier 1 ("Indifferent") is the
// neutral baseline (both modifiers 0); tier 0 ("Wild") actively works against
// you, and each tier above 1 scales the bonus further, topping out at tier 4
// ("Bonded"). Both tables index directly on the tier number.
export const LOYALTY_CLASH_MODIFIERS = [-2, 0, 2, 4, 6];
export const LOYALTY_ACCURACY_MODIFIERS = [-2, 0, 2, 3, 5];

export function loyaltyClashModifier(tier) {
  return LOYALTY_CLASH_MODIFIERS[tier] ?? 0;
}

export function loyaltyAccuracyModifier(tier) {
  return LOYALTY_ACCURACY_MODIFIERS[tier] ?? 0;
}

// Clones a raw slug row (or ad-hoc DM stat block) with its clash_power/
// clash_defense bumped by its own loyalty tier's modifier -- applied exactly
// once, right where a slug first enters combat math (see
// resolveShooterSlugAndBlaster/findEligibleCounterSlugs in routes/combat.js),
// so everything downstream (dealHit, burn/poison/cone/hazard/pod damage,
// resolveClash, the counter-offer prompt) just reads clash_power/
// clash_defense normally and gets the effective number for free -- including
// through Emberblade's clash-tripling, which multiplies whatever it's handed.
// The result can end up above CLASH_POWER_MAX/CLASH_DEFENSE_MAX (10) once
// this is added on top of an already-maxed base stat -- that's intentional,
// not a bug. loyalty_tier itself is left untouched on the clone, since
// loyaltyAccuracyModifier is looked up separately, off the original tier,
// wherever an attack roll is made.
//
// This is also where a player's nickname for the slug takes over `name`: every
// combat log line, counter prompt and shot effect reads slug.name, so swapping
// it here (on the clone only -- the stored species name is untouched) names the
// slug the way its owner does everywhere in a fight.
export function applyLoyaltyToSlug(slug) {
  if (!slug) return slug;
  const mod = loyaltyClashModifier(slug.loyalty_tier);
  const nickname = typeof slug.nickname === "string" ? slug.nickname.trim() : "";
  if (!mod && !nickname) return slug;
  return {
    ...slug,
    ...(nickname ? { name: nickname } : {}),
    ...(mod ? { clash_power: slug.clash_power + mod, clash_defense: slug.clash_defense + mod } : {}),
  };
}

// ---- Mega Morph -------------------------------------------------------------

// A slug the DM has flagged mega_morph_allowed can fire a Mega Morph shot in
// place of a normal Attack: it needs a weapon with at least
// MEGA_MORPH_MIN_SPEED (the blaster's own speed stat, not its range -- a
// Mega Morph is about how fast the bolt flies, not how far it reaches),
// burns MEGA_MORPH_PIP_COST energy pips instead of one, doubles clash power
// (stacking multiplicatively with Emberblade's/Meduslug's triple, which
// apply separately at clash/damage time), and after the usual windup flies
// twice as fast -- which halves the reaction window, on top of Zeus's
// ultra_fast halving if it has that too.
export const MEGA_MORPH_MIN_SPEED = 165;
export const MEGA_MORPH_PIP_COST = 3;
export const MEGA_MORPH_CLASH_MULTIPLIER = 2;
export const MEGA_MORPH_WINDOW_FACTOR = 0.5;

// Clones the slug with doubled clash_power and a `mega_morphed` marker that
// rides along on offer.slug, so the window maths (slugWindowFactor) and any
// ricochet leg can see it. Applied after loyalty/Cannon so it doubles the
// effective number.
export function applyMegaMorphToSlug(slug) {
  if (!slug) return slug;
  return { ...slug, clash_power: slug.clash_power * MEGA_MORPH_CLASH_MULTIPLIER, mega_morphed: true };
}

// ---- Slug cooldown --------------------------------------------------------

// A fired slug (shot or used as a counter) is away in flight/recovering --
// it can't be fired again until it's counted down through this many of its
// owner's own turns. Ticks down once per owner turn-start (see advanceTurn
// in routes/combat.js), independent of energy pips (which model ammo, not
// "is the slug physically here to load").
export const SLUG_RETURN_TURNS = 3;

// ---- Tempo aura (Fandango's passive) ------------------------------------------

// While a slug with `tempo_aura` is loaded in one of its owner's equipped
// weapons, *every* slug that owner has loaded (the aura slug included) comes
// back from a shot in TEMPO_RETURN_TURNS instead of SLUG_RETURN_TURNS, and
// carries TEMPO_STAMINA_MULTIPLIER x its normal max energy pips, rounded up
// and capped at the same ENERGY_PIPS_MAX every slug is bound by. See
// slugAura.js, which keeps the stored pip arrays in step with that.
export const TEMPO_RETURN_TURNS = 2;
export const TEMPO_STAMINA_MULTIPLIER = 1.5;

export function tempoMaxPips(maxEnergyPips) {
  return Math.min(ENERGY_PIPS_MAX, Math.ceil(maxEnergyPips * TEMPO_STAMINA_MULTIPLIER));
}

// ---- Power surge (Fandango's velocity ability) --------------------------------

// Once a `power_surge` slug has been shot, every *other* shot its owner fires
// for the rest of that same turn has its power doubled -- applied as the very
// last step (after loyalty, Cannon, Mega Morph and a dual shot's fusing, and
// again at damage time for the type's own power modifier), so it doubles the
// finished number rather than any one ingredient. Rides on the shooter as a
// `powerSurge` status that advanceTurn clears when their turn ends.
export const POWER_SURGE_MULTIPLIER = 2;

// Clones the slug with doubled clash_power and a `power_doubled` marker that
// dealHit reads so the type's own powerMod is doubled too (2 x (power + mod),
// not 2 x power + mod). Everything else that reads clash_power -- the clash
// comparison, burn, cone, hazard, Healing -- just sees the doubled number.
export function applyPowerSurgeToSlug(slug) {
  if (!slug) return slug;
  return { ...slug, clash_power: slug.clash_power * POWER_SURGE_MULTIPLIER, power_doubled: true };
}

// ---- Patch Up (self-heal) ---------------------------------------------

// Patch Up spends every remaining AP on patching yourself up: a flat
// `max(1, CON modifier)` Grit per AP consumed, no roll. The per-AP floor of 1
// means a zero or negative CON still gets something back rather than a wasted
// turn.
export function hunkerHeal(conModifier, apSpent = 1) {
  return Math.max(1, conModifier) * Math.max(1, apSpent);
}

// Patch Up only heals you up to this share of max Grit -- past that you
// need a Medpack, First Aid or a rest. Mirrored in client combatSkills.js.
export const HUNKER_MAX_GRIT_FRACTION = 0.5;

export function hunkerGritCap(maxGrit) {
  return Math.floor(maxGrit * HUNKER_MAX_GRIT_FRACTION);
}

// ---- Shooting -----------------------------------------------------------

// The type ranges below were originally hand-tuned as small numbers (10-32)
// with sensible relative spread (Air long, Rock/Earth short, etc.) but no
// real-world scale. RANGE_SCALE blows that spread up so the *average*
// combined range lands at ~500 map units, while keeping every type's range
// relative to the others exactly as originally tuned. Fixed in absolute map
// units -- intentionally independent of MOVE_SPEED_PER_AP, so retuning
// walking distance never silently changes shooting range.
const RANGE_SCALE = 25;

export const RANGE_PENALTY_STEP = 8 * RANGE_SCALE; // -1 accuracy per this many units past half range
export const WALL_BREAK_RADIUS = 24; // map units either side of the impact: the break size for a Clash Power 5 slug (see wallBreakRadius)
// How much of a wall one hit takes out scales with the slug's Clash Power: it removes this many map
// units on each side of the impact per point of power (so power 5 = the old fixed 24-ish, power 10
// takes out 100 units of a 140-unit slug wall). A hit can never remove more than
// WALL_BREAK_MAX_FRACTION of a wall's length, so even a Mega Morph can't erase a whole wall in one go.
export const WALL_BREAK_RADIUS_PER_POWER = 5;
export const WALL_BREAK_MIN_RADIUS = 8;
export const WALL_BREAK_MAX_FRACTION = 0.8;
export function wallBreakRadius(clashPower) {
  return Math.max(WALL_BREAK_MIN_RADIUS, Math.round((Number(clashPower) || 0) * WALL_BREAK_RADIUS_PER_POWER));
}
export const KNOCKBACK_DISTANCE = 16; // map units a knockback shove covers -- also Metal's base shove, see below

// Metal always gives a short shove on hit; Earth always gives a large one --
// these two are the only types with a *default* knockback, per
// docs/combat-system-design.md §4. Ticking `causesKnockback` on a Metal or
// Earth slug template doesn't turn knockback on (it's already on for those
// two types) -- it doubles that type's own base distance instead. For every
// other type, that same flag is what turns knockback on at all, always at
// the flat short distance, never doubled.
export const KNOCKBACK_SHORT_DISTANCE = KNOCKBACK_DISTANCE; // 16
export const KNOCKBACK_LARGE_DISTANCE = KNOCKBACK_DISTANCE * 2; // 32

// A successful Dodge sidesteps the defender this far, perpendicular to the
// attacker->defender line, instead of a knockback's straight shove away from
// the shooter. Comfortably under AOE_RADIUS (120, below) -- dodging the
// direct hit deliberately doesn't reliably get you out of a blast too.
export const DODGE_SIDESTEP_DISTANCE = 40;
// Acrobatics stretches the sidestep: +DODGE_SIDESTEP_PER_MOD per point of
// modifier. 40 + 18*5 = 130 > AOE_RADIUS (120), so a +5 dodger can clear a
// blast outright, while lower modifiers still can't.
export const DODGE_SIDESTEP_PER_MOD = 18;
export const dodgeSidestepDistance = (acrobaticsMod) =>
  DODGE_SIDESTEP_DISTANCE + DODGE_SIDESTEP_PER_MOD * Math.max(0, acrobaticsMod || 0);

// A knockback hit that lands on a mounted rider has this chance of jarring
// them clean out of the saddle -- the shove throws the rider, the mecha stays
// put (see the dismount roll in dealHit's knockback block).
export const KNOCKBACK_DISMOUNT_CHANCE = 0.6;

// ---- Fame -----------------------------------------------------------------

// A successful Dodge is the flashier of the two counter-window reactions --
// its flat Fame award is deliberately larger than a *typical* won
// counter-clash's margin bonus (see resolveCounterOffer's clashMargin in
// combat.js, which has no fixed constant of its own -- it's just the raw
// power-over-defense gap of whichever side won). Placeholder, tune once real
// clash margins are seen in play.
export const DODGE_FAME_BONUS = 8;

export function slugKnockbackDistance(type, causesKnockback) {
  if (type === "Metal") return causesKnockback ? KNOCKBACK_SHORT_DISTANCE * 2 : KNOCKBACK_SHORT_DISTANCE;
  if (type === "Earth") return causesKnockback ? KNOCKBACK_LARGE_DISTANCE * 2 : KNOCKBACK_LARGE_DISTANCE;
  return causesKnockback ? KNOCKBACK_SHORT_DISTANCE : 0;
}

// ---- Status effects (damage-over-time / crowd control) --------------------

// Burn (Fire) and Poison (Toxic) are both persistent DoTs that tick at the
// start of the affected combatant's own next turn (see tickStatusEffects,
// called from advanceTurn) -- neither one deals its damage on the
// triggering hit itself. Burn doesn't stack: getting burned again just
// refreshes it back to BURN_DURATION_TURNS turns, with its damage
// recalculated off the new hit's own clashPower (so a second, stronger Fire
// slug replaces a weaker burn rather than adding to it). Poison instead
// stacks: each poisoning hit adds a stack (so the per-turn damage grows)
// *and* resets the shared duration back to POISON_DURATION_TURNS, so it
// never falls off while it's being kept up. Snare (Plant) fully blocks the
// Move action (see /actions/move) for SNARE_DURATION_TURNS of the target's
// own turns, ticking down the same way. See docs/combat-system-design.md §4.
export const BURN_DURATION_TURNS = 3;
export const BURN_DAMAGE_FRACTION = 1; // of the burning slug's own clashPower, per turn
export const POISON_DAMAGE_PER_STACK = 1;
// Poison never wears off by itself -- tickStatusEffects leaves it alone until First Aid cures it
// (it's one of NEGATIVE_STATUS_KEYS). turnsLeft is only kept on the status for older saved rows.
export const POISON_DURATION_TURNS = 3;

// Psychic's stun (and any causes_stun flag): the target loses STUN_AP_FRACTION of the damage the hit dealt
// as AP off their next turn (at least 1). `stunned` is { ap }; an older boolean `true` means 1 AP.
export const STUN_AP_FRACTION = 0.5;
export function computeStunAp(damage) {
  return Math.max(1, Math.round((damage || 0) * STUN_AP_FRACTION));
}
export function stunApOf(stunned) {
  if (!stunned) return 0;
  return Number(stunned.ap) > 0 ? Math.round(Number(stunned.ap)) : 1;
}

// Healing slugs restore this many times their clash power.
export const HEAL_POWER_MULTIPLIER = 2;
// Metal hits that nobody countered (no counter-clash, so a plain hit) deal this much extra damage.
export const METAL_UNCOUNTERED_MULTIPLIER = 1.25;
// Bleeding (a causes_bleed hit): the target loses BLEED_MAX_GRIT_FRACTION of their own MAX Grit at the
// start of each of their next BLEED_DURATION_TURNS turns, whatever the slug's power. Doesn't stack: a
// fresh bleed just resets the duration.
export const BLEED_DURATION_TURNS = 3;
export const BLEED_MAX_GRIT_FRACTION = 0.1;
// Plaguebell's potent_poison: each poisoning hit adds this many times the usual stacks (and each stack
// is a point of damage per turn), so the poison hurts this many times as much.
export const POTENT_POISON_MULTIPLIER = 2;
export const SNARE_DURATION_TURNS = 2;
// Helixel's adaptive_strain: every hit on the same enemy makes the next one from that shooter's slug
// land ADAPT_BONUS_PER_HIT harder, up to ADAPT_MAX_STACKS hits' worth (so at most double damage).
// Remembered on the target as `status_effects.adapted = { [shooterCombatantId]: hits }` for the rest
// of the encounter, so it never reaches the dozens-of-stacks territory a per-turn effect could.
export const ADAPT_BONUS_PER_HIT = 0.25;
export const ADAPT_MAX_STACKS = 4;
export const adaptStacksOn = (statusEffects, shooterId) => Math.min(ADAPT_MAX_STACKS, Number(statusEffects?.adapted?.[shooterId]) || 0);

// -- Panaceon: random_statuses applies RANDOM_STATUS_COUNT distinct effects, drawn at
// random from this pool, to whoever it hits (see applyRandomStatuses in routes/combat.js).
export const RANDOM_STATUS_COUNT = 3;
// A brew drunk by its own shooter is weaker: only this many helpful effects.
export const RANDOM_STATUS_SELF_COUNT = 2;
// Every status effect the game has. Thrown at an enemy a brew draws only from the harmful ones
// (burn, poison, blind, snare, shock, stun, jam, fear, confusion, disarm, reversed direction,
// slowed reaction, slippery, marked); thrown at an ally or yourself, only from the helpful ones
// (regeneration, invisibility, keen vision, enhanced reaction).
export const RANDOM_STATUS_NEGATIVE = [
  "burn", "poison", "blind", "snare", "shock", "stun", "jam", "fear", "confusion", "disarm",
  "reversedDirection", "slowedReaction", "slippery", "marked", "bleed",
];
export const RANDOM_STATUS_POSITIVE = ["regen", "invisible", "keenVision", "enhancedReaction"];
export const RANDOM_STATUS_POOL = [...RANDOM_STATUS_NEGATIVE, ...RANDOM_STATUS_POSITIVE];
export const RANDOM_STATUS_LABELS = {
  burn: "set ablaze",
  poison: "poisoned",
  blind: "blinded",
  snare: "snared",
  shock: "shocked",
  stun: "stunned",
  jam: "has their blaster jammed",
  fear: "terrified",
  confusion: "confused",
  disarm: "disarmed",
  reversedDirection: "has their sense of direction reversed",
  slowedReaction: "has slowed reactions",
  slippery: "gets slippery footing",
  marked: "is marked with static",
  bleed: "starts bleeding",
  regen: "starts regenerating",
  invisible: "fades from sight",
  keenVision: "gains keen vision",
  enhancedReaction: "has sharper reactions",
};

// -- Pieper: stalls_slugs puts every slug the hit target owns on cooldown, or
// stretches an existing cooldown by one more turn. A cooldown ticks down at the
// very start of its owner's own turn (see tickSlugCooldowns), so a bare 1 would
// be gone before they could act; STALL_COOLDOWN_TURNS is "one more than the
// turns it actually costs them" (same convention as SNARE_DURATION_TURNS), i.e.
// the slugs are out for exactly one of their turns.
export const STALL_COOLDOWN_TURNS = 2;

// -- Slicksilver: pulls_metal drags Metal-made walls and bridges (the ones a
// Metal-type slug built, tagged with slugType "Metal") within METAL_PULL_RADIUS
// of where its shot lands METAL_PULL_DISTANCE units toward that point -- never
// past it.
export const METAL_PULL_DISTANCE = 60;
export const METAL_PULL_RADIUS = 480;

// ---- Heal over time (regen) -----------------------------------------------
// A `heal_over_time` slug that lands on an ally (a Healing-type slug) or on
// its own shooter (any type, fired at yourself) leaves a persistent `regen`
// status instead of healing everything up front: the target recovers Grit at
// the start of each of their own next REGEN_DURATION_TURNS turns (see
// tickStatusEffects, called from advanceTurn). In total it restores
// REGEN_TOTAL_MULTIPLIER x the slug's clash power, so waiting is paid back
// with a bonus. It doesn't stack -- a fresh hit refreshes the duration and
// keeps whichever per-turn amount is stronger.
export const REGEN_DURATION_TURNS = 3;
export const REGEN_TOTAL_MULTIPLIER = 1.5;
export function computeRegenAmount(clashPower) {
  return Math.max(1, Math.round((clashPower * REGEN_TOTAL_MULTIPLIER) / REGEN_DURATION_TURNS));
}

// -- Cynosure: causes_disarm fries the target's blaster on hit or miss
// alike (same "regardless of hit/miss" rule as causes_jam), blocking the
// Shoot Slug action entirely (see /actions/shoot) for their next
// DISARM_DURATION_TURNS - 1 turns -- same "duration constant is one more
// than the turns it actually blocks" convention as SNARE_DURATION_TURNS.
// Its disarm_zone flag leaves a lingering electromagnetic field that pins
// anyone standing in it to fully disarmed every one of their turns (never
// decaying while they stay put), then lets it decay normally -- exactly
// DISARM_DURATION_TURNS - 1 more turns of grace -- once they actually step
// out. See tickStatusEffects' `insideDisarmZone` param below and
// addDisarmZone/DISARM_ZONE_RADIUS/DISARM_ZONE_DURATION_ROUNDS in
// routes/combat.js.
export const DISARM_DURATION_TURNS = 2;

// -- Perplexus: mind_scramble replaces Psychic's own baseline "stunned" trait
// entirely (see the tb.trait === "stun" gate in dealHit) with a chosen
// effect instead of a roll -- 3 debuffs when fired at someone else, 2 buffs
// when fired at yourself. The shoot route narrows an incoming effectChoice
// to whichever pool actually applies to this shot's targeting and falls
// back to a random pick from that same pool if none was given (an NPC fired
// without the client's picker, or an invalid/mismatched choice) -- see
// dealHit's own mind_scramble block, which does this same narrowing again
// as its actual source of truth (the route's own check is just an early,
// friendlier rejection).
export const MIND_SCRAMBLE_ENEMY_EFFECTS = ["reverse", "darkness", "slow"];
export const MIND_SCRAMBLE_SELF_EFFECTS = ["enhance", "vision"];
export const MIND_SCRAMBLE_EFFECT_LABELS = {
  reverse: "their sense of direction flips -- their next Move goes the exact opposite way",
  darkness: "darkness falls over them -- their next attack roll has disadvantage",
  slow: "their reaction time slows -- less time to react to incoming shots",
  enhance: "their reaction time sharpens -- more time to react to incoming shots",
  vision: "their vision sharpens -- their next attack roll has advantage and ignores range falloff",
};
// reverse/slow/enhance are turn-counted (tickStatusEffects, same "duration
// constant is one more than the turns it actually blocks" convention as
// SNARE_DURATION_TURNS); darkness reuses the existing one-shot `blinded`
// status as-is, and vision is its own one-shot `keenVision` status, both
// consumed the instant the affected combatant's next attack roll happens
// (see the blinded/keenVision checks in resolveNormalHit/resolveCounterOffer).
export const MIND_SCRAMBLE_DURATION_TURNS = 2;
// Slower reaction shrinks the counter-clash window on the *next* incoming
// shot(s) aimed at the target -- same shrink Zeus's ultra_fast already
// applies to whoever Zeus itself shoots, just target-driven instead of
// shooter-driven. Enhanced reaction is the mirror buff.
export const REACTION_SLOW_FACTOR = 0.5;
export const REACTION_ENHANCE_FACTOR = 1.5;

// Multiplies a shot's windowMs based on the *target's* own reaction status
// (independent of whatever the shooter's own slug does, e.g. ultra_fast) --
// see the two call sites in routes/combat.js that compute windowMs for a
// shot aimed at a real combatant.
export function reactionWindowFactor(statusEffects) {
  if (statusEffects?.slowedReaction?.turnsLeft > 0) return REACTION_SLOW_FACTOR;
  if (statusEffects?.enhancedReaction?.turnsLeft > 0) return REACTION_ENHANCE_FACTOR;
  return 1;
}

// Mirrors `to` through `from` -- same distance, exactly opposite direction.
// Used for Perplexus's reversed-direction effect on a Move action (see
// /actions/move): the destination the combatant actually asked for gets
// flipped to its exact opposite before the wall-check/AP-cost math runs.
export function reverseMoveDestination(from, to) {
  return { x: from.x * 2 - to.x, y: from.y * 2 - to.y };
}

// -- Tesser: swaps_position, on a landed hit (never a self-shot, and mecha
// never reach this branch of dealHit to begin with), instantly trades the
// shooter's and target's map positions. No numbers to tune here -- it's a
// straight swap of two already-legal positions, so there's nothing to wall-
// check or clamp to map bounds either. If the target was riding a mecha (and
// the shooter is on foot), the swap also hijacks the ride: the shooter lands
// in the saddle the target just occupied and the target is dumped on the
// ground at the shooter's old spot. See the swapsPosition block in
// routes/combat.js's dealHit.

// -- Psi: friction_shift picks (via the same offer.effectChoice the shoot
// route already threads through for Perplexus) between two frictions,
// always a debuff (no self-target branch, unlike Perplexus's split pools --
// there's no "buff yourself with friction" reading of the source text):
// "harsh" cranks it up, rooting the target in place -- reuses the ordinary
// `snared` status outright, no separate mechanic needed. "slippery" drops
// it to nothing, giving the target ICE_SLIP_CHANCE odds of their turn
// ending abruptly on *any* Move attempt for the duration -- the exact same
// roll Ice's own hazard patch already uses (see ICE_SLIP_CHANCE), just
// carried on the combatant as a personal `slippery` status instead of
// requiring them to stand in a patch of terrain. Falls back to a random
// pick between the two if no valid choice came through (an NPC fired
// without the client's picker, e.g.) -- see dealHit's friction_shift block.
export const FRICTION_EFFECTS = ["harsh", "slippery"];
export const FRICTION_EFFECT_LABELS = {
  harsh: "their friction cranks up -- rooted in place, they can't Move for a turn",
  slippery: "their friction drops to nothing -- any Move risks their turn ending abruptly",
};
export const SLIPPERY_DURATION_TURNS = 2;

export function computeBurnDamage(clashPower) {
  return Math.max(1, Math.round(clashPower * BURN_DAMAGE_FRACTION));
}

// ---- Fracture (Vitrel) --------------------------------------------------------
// A `fracture` slug fired at its own shooter adds a stack, kept on the combatant
// as `status_effects.fracture = { stacks }` for the rest of the encounter (it is
// not a negative status, so First Aid can't cure it). Every stack gives all of
// that shooter's slugs FRACTURE_POWER_PER_STACK Clash Power (Clash Defense never
// changes) and makes every instance of damage they take
// FRACTURE_DAMAGE_PER_STACK bigger. Fired at an enemy, the slug spends every
// stack at launch -- hit, miss, dodge or misfire -- for
// FRACTURE_UNLOAD_PER_STACK Clash Power each instead of the passive bonus.
export const FRACTURE_MAX_STACKS = 3;
export const FRACTURE_POWER_PER_STACK = 2;
export const FRACTURE_DAMAGE_PER_STACK = 2;
export const FRACTURE_UNLOAD_PER_STACK = 4;
// A self-shot is back in hand this soon, rather than after SLUG_RETURN_TURNS.
export const FRACTURE_SELF_RETURN_TURNS = 1;

export function fractureStacksOf(statusEffects) {
  return Math.max(0, Math.min(FRACTURE_MAX_STACKS, Number(statusEffects?.fracture?.stacks) || 0));
}

export const fractureDamageBonus = (statusEffects) => fractureStacksOf(statusEffects) * FRACTURE_DAMAGE_PER_STACK;

// Clones the slug with its shooter's stack bonus on clash_power. Applied after
// every multiplier (Mega Morph, Power Surge), so a bonus is never multiplied.
// `unload` is the fracture slug's own shot at an enemy; `fracture_consumed` is
// what its bolt is drawn from.
export function applyFractureToSlug(slug, stacks, { unload = false } = {}) {
  if (!slug) return slug;
  if (unload) return { ...slug, clash_power: slug.clash_power + stacks * FRACTURE_UNLOAD_PER_STACK, fracture_consumed: stacks };
  if (!stacks) return slug;
  return { ...slug, clash_power: slug.clash_power + stacks * FRACTURE_POWER_PER_STACK };
}

// ---- Simmer Heat --------------------------------------------------------------
// A `simmer` slug that sits chambered gains 1 Heat at the start of each of its
// slinger's turns, kept per slug on the combatant as
// `status_effects.simmer = { [slugId]: heat }` (so it lasts one encounter).
// Firing it -- or countering with it -- spends all of it for
// SIMMER_POWER_PER_HEAT Clash Power each, and from SIMMER_BLAST_HEAT it bursts
// like an AOE Blast. Left chambered for a turn at SIMMER_MAX_HEAT it boils over:
// SIMMER_BOIL_DAMAGE to its own slinger and the Heat is gone.
export const SIMMER_MAX_HEAT = 5;
export const SIMMER_POWER_PER_HEAT = 3;
export const SIMMER_BLAST_HEAT = 3;
export const SIMMER_BOIL_DAMAGE = 10;

export function simmerHeatOf(statusEffects, slugId) {
  return Math.max(0, Math.min(SIMMER_MAX_HEAT, Number(statusEffects?.simmer?.[slugId]) || 0));
}

// The same status_effects with one slug's Heat set (0 removes the entry).
export function withSimmerHeat(statusEffects, slugId, heat) {
  const next = { ...(statusEffects || {}) };
  const simmer = { ...(next.simmer || {}) };
  if (heat > 0) simmer[slugId] = heat;
  else delete simmer[slugId];
  if (Object.keys(simmer).length > 0) next.simmer = simmer;
  else delete next.simmer;
  return next;
}

// One start-of-turn step for a chambered slug.
export function simmerStep(heat) {
  return heat >= SIMMER_MAX_HEAT ? { heat: 0, boiled: true } : { heat: heat + 1, boiled: false };
}

// Clones a `simmer` slug with its Heat on it; any other slug comes back as is.
// Applied after every multiplier, so Heat is never multiplied. `burn_power`
// keeps the unheated number: a Fire burn is the slug's full power three turns
// running, so Heat would otherwise count four times over. Safe to apply again
// with a fresher count.
export function applyHeatToSlug(slug, statusEffects) {
  if (!slug?.simmer) return slug;
  const heat = slug.id == null ? 0 : simmerHeatOf(statusEffects, slug.id);
  const base = slug.burn_power ?? slug.clash_power;
  const baseBlast = slug.base_aoe_blast ?? Boolean(slug.aoe_blast);
  return {
    ...slug,
    clash_power: base + heat * SIMMER_POWER_PER_HEAT,
    burn_power: base,
    base_aoe_blast: baseBlast,
    aoe_blast: baseBlast || heat >= SIMMER_BLAST_HEAT,
    heat_spent: heat,
  };
}

// Called once, right as a combatant's own turn starts (see advanceTurn) --
// applies any pending burn/poison damage and counts snare/poison/burn/
// confusion/invisibility/disarm down, all in one pass. Pure function: takes
// the combatant's current status_effects (with `stunned` already stripped by
// the caller, since that one only affects AP refill, not damage) and returns
// the damage to apply plus the status_effects to write back. `insideDisarmZone`
// -- whether this combatant is currently standing inside a live Cynosure
// field -- is the one exception to "pure duration countdown": while true, it
// re-pins `disarmed` to the full duration every call instead of decrementing
// it, so the effect never lapses while they're still in the field.
export function tickStatusEffects(statusEffects, insideDisarmZone = false, maxGrit = null) {
  const next = { ...(statusEffects || {}) };
  let damage = 0;
  const notes = [];
  // Per-effect breakdown (kind/amount/who applied it) for the Battle Report.
  const sources = [];
  // Regen heals the other way -- summed separately so the caller can apply the
  // DoT first and only then top up whatever Grit is left.
  let heal = 0;
  const healSources = [];

  if (next.burning) {
    damage += next.burning.damage;
    notes.push(`${next.burning.damage} burn`);
    sources.push({ kind: "burn", amount: next.burning.damage, by: next.burning.by ?? null });
    const turnsLeft = next.burning.turnsLeft - 1;
    if (turnsLeft > 0) next.burning = { ...next.burning, turnsLeft };
    else delete next.burning;
  }

  if (next.bleeding) {
    // Bleeding scales with the victim's own max Grit (see BLEED_MAX_GRIT_FRACTION); nothing to bleed with no Grit.
    if (maxGrit) {
      const bleedDamage = Math.max(1, Math.round(maxGrit * BLEED_MAX_GRIT_FRACTION));
      damage += bleedDamage;
      notes.push(`${bleedDamage} bleeding`);
      sources.push({ kind: "bleed", amount: bleedDamage, by: next.bleeding.by ?? null });
    }
    const turnsLeft = next.bleeding.turnsLeft - 1;
    if (turnsLeft > 0) next.bleeding = { ...next.bleeding, turnsLeft };
    else delete next.bleeding;
  }

  if (next.poison) {
    const poisonDamage = next.poison.stacks * POISON_DAMAGE_PER_STACK;
    damage += poisonDamage;
    notes.push(`${poisonDamage} poison`);
    sources.push({ kind: "poison", amount: poisonDamage, by: next.poison.by ?? null });
    // No countdown: poison lasts until First Aid cures it.
  }

  // Fractured: every damage-over-time tick is its own instance of damage.
  const brittle = fractureDamageBonus(statusEffects);
  if (brittle > 0 && sources.length > 0) {
    for (const source of sources) source.amount += brittle;
    damage += brittle * sources.length;
    notes.push(`${brittle * sources.length} from fractures`);
  }

  if (next.regen) {
    heal += next.regen.amount;
    healSources.push({ kind: "regen", amount: next.regen.amount, by: next.regen.by ?? null });
    const turnsLeft = next.regen.turnsLeft - 1;
    if (turnsLeft > 0) next.regen = { ...next.regen, turnsLeft };
    else delete next.regen;
  }

  if (next.snared) {
    const turnsLeft = (next.snared.turnsLeft ?? 1) - 1;
    if (turnsLeft > 0) next.snared = { turnsLeft };
    else delete next.snared;
  }

  // Fandango's confusion (a chance of a full 180-degree misfire on the
  // confused combatant's own shots) and Thugglet's invisibility both tick
  // down the same way -- pure duration countdowns, no per-turn damage.
  if (next.confused) {
    const turnsLeft = (next.confused.turnsLeft ?? 1) - 1;
    if (turnsLeft > 0) next.confused = { turnsLeft };
    else delete next.confused;
  }

  if (next.invisible) {
    const turnsLeft = (next.invisible.turnsLeft ?? 1) - 1;
    if (turnsLeft > 0) next.invisible = { turnsLeft };
    else delete next.invisible;
  }

  // Perplexus's reversedDirection/slowedReaction/enhancedReaction all tick
  // down the same pure-duration-countdown way -- see MIND_SCRAMBLE_DURATION_TURNS.
  if (next.reversedDirection) {
    const turnsLeft = next.reversedDirection.turnsLeft - 1;
    if (turnsLeft > 0) next.reversedDirection = { turnsLeft };
    else delete next.reversedDirection;
  }
  if (next.slowedReaction) {
    const turnsLeft = next.slowedReaction.turnsLeft - 1;
    if (turnsLeft > 0) next.slowedReaction = { turnsLeft };
    else delete next.slowedReaction;
  }
  if (next.enhancedReaction) {
    const turnsLeft = next.enhancedReaction.turnsLeft - 1;
    if (turnsLeft > 0) next.enhancedReaction = { turnsLeft };
    else delete next.enhancedReaction;
  }

  // Psi's slippery -- same pure duration countdown, checked against
  // ICE_SLIP_CHANCE on each Move attempt in /actions/move rather than here.
  if (next.slippery) {
    const turnsLeft = next.slippery.turnsLeft - 1;
    if (turnsLeft > 0) next.slippery = { turnsLeft };
    else delete next.slippery;
  }

  // Cynosure's disarm: standing inside the field re-pins to the full
  // duration every turn (so it can never lapse while you're still in it);
  // outside it, an existing disarm just counts down like every other status
  // above.
  if (insideDisarmZone) {
    next.disarmed = { turnsLeft: DISARM_DURATION_TURNS };
  } else if (next.disarmed) {
    const turnsLeft = next.disarmed.turnsLeft - 1;
    if (turnsLeft > 0) next.disarmed = { turnsLeft };
    else delete next.disarmed;
  }

  return { damage, heal, healSources, statusEffects: next, notes, sources };
}

// ---- AOE blast ----------------------------------------------------------

// A per-slug flag (like breaksWalls/causesKnockback/wallMaker/bridgeMaker) --
// on a hit, every other combatant within AOE_RADIUS of the primary target's
// position takes the same hit too (full clashPower + trait effects, not
// halved like Electricity's chain), each resolved as its own automatic hit
// with no attack roll and no counter-clash of its own -- the blast either
// catches you or it doesn't. See dealHit's aoe_blast block in
// routes/combat.js and findAoeTargets there. The client's AOE explosion
// burst is sized to exactly match this (see CombatMap.jsx's own copy of the
// number) so the visual always reads as the real blast radius -- keep them
// in sync if this changes again.
export const AOE_RADIUS = 120; // map units
// A slug with `massive_aoe` (Novaflare) blasts this many times as wide -- both who it
// catches (findAoeTargets) and how big the burst is drawn (CombatMap's aoeScale).
export const MASSIVE_AOE_MULTIPLIER = 2;
export const aoeRadiusMult = (slug) => (slug?.massive_aoe ? MASSIVE_AOE_MULTIPLIER : 1);

// ---- Ice hazards ------------------------------------------------------

// An Ice slug leaves a patch of ice on the ground wherever its shot lands
// (hit, miss, or clamped short by range/a wall) -- see
// docs/combat-system-design.md §4's Ice row. Persists on the encounter until
// the fight ends. Any non-mecha combatant whose Move destination lands
// inside one has a flat ICE_SLIP_CHANCE of slipping and immediately losing
// the rest of their AP for the turn. Fades after HAZARD_DURATION_ROUNDS.
export const ICE_PATCH_RADIUS = 60; // map units
export const ICE_SLIP_CHANCE = 0.75;
// Psi's personal `slippery` status keeps the old coin-flip.
export const SLIPPERY_SLIP_CHANCE = 0.5;

// Returns the first hazard (optionally filtered by `type`) whose radius
// contains `point`, or null.
export function findHazardAt(point, hazards, type, bridges) {
  // A bridge is a deck over the ground: standing on one, nothing beneath it reaches you.
  if (pointOnBridge(point, bridges)) return null;
  for (const hz of hazards || []) {
    if (type && hz.type !== type) continue;
    if (distance(point, hz) <= (hz.radius ?? 0)) return hz;
  }
  return null;
}

// Every hazard (optionally of `type`) a straight move from `from` to `to`
// touches -- not just where it ends. Walking through a patch counts even if
// both endpoints are outside it. Used for walking and every forced move
// (knockback, grapple pull, fear flee) so none can skip over terrain.
export function hazardsAlongPath(from, to, hazards, type, bridges) {
  const candidates = (hazards || []).filter((hz) => (!type || hz.type === type) && distanceToSegment(hz, from, to) <= (hz.radius ?? 0));
  if (candidates.length === 0 || !bridges || bridges.length === 0) return candidates;
  // Only the stretches of the walk that are NOT on a bridge can touch a patch --
  // crossing over the top of one is safe.
  const len = distance(from, to);
  const steps = Math.max(1, Math.ceil(len / 10));
  const ground = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const pt = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
    if (!pointOnBridge(pt, bridges)) ground.push(pt);
  }
  return candidates.filter((hz) => ground.some((pt) => distance(pt, hz) <= (hz.radius ?? 0)));
}

// ---- Damaging hazard terrain (Hazard Maker) --------------------------

// A sixth per-slug flag, `hazardMaker` -- generalizes Ice's "leaves a patch
// on the ground" pattern to any type, but this patch actually hurts instead
// of just risking a slip. On any Attack shot, a flagged slug leaves a
// `type: "damage"` hazard entry (tagged with the firing slug's own type and
// clashPower) wherever it lands, same unconditional hit/miss/out-of-range
// rule as Ice -- but its actual appearance is delayed to land only once the
// shot's flight/explosion animation would have finished, same as the rest
// of that shot's effects (see scheduleAfterFlight in routes/combat.js), and
// it grows in from nothing client-side instead of popping up. Any non-mecha
// combatant whose Move destination lands inside one takes
// HAZARD_DAMAGE_FRACTION of that slug's clashPower as Grit damage, plus that
// type's Burn/Poison DoT if it has one (Fire/Toxic) -- see
// applyHazardEffect in routes/combat.js. Fades after HAZARD_DURATION_ROUNDS,
// same as Ice's patches.
export const HAZARD_RADIUS = 180; // map units
// Every hazard patch (Ice and damaging alike) fades after this many full
// rounds, counting the round it was laid -- see tickHazards in routes/combat.js.
export const HAZARD_DURATION_ROUNDS = 4;
export const HAZARD_DAMAGE_FRACTION = 0.5; // of the leaving slug's own clashPower

// ---- Environment-shaping slug actions (Break Wall / Make Wall / Build Bridge) --

// A Shoot Slug action against a bare map point instead of a combatant --
// there's no defender to compute `10 + target DEX modifier` from, so
// accuracy is judged against a single flat difficulty instead.
export const ENV_ACTION_DC = 12;

// Player-made walls/bridges are both centered on the shot's (possibly
// deflected) impact point:
//  - a Wall Maker's wall is one line segment, its length running
//    perpendicular to the shot -- it faces the shooter like a shield raised
//    in their own line of fire, not laid out along the shot's direction.
//  - a Bridge Maker's bridge is a rectangle: its WIDTH runs that same
//    perpendicular direction (parallel to the shooter's stance), its LENGTH
//    extends onward, away from the shooter, past the impact point.
export const WALL_MAKER_LENGTH = 140; // map units, total line length
export const BRIDGE_WIDTH = 90; // map units, perpendicular to the shot
export const BRIDGE_LENGTH = 160; // map units, extending away from the shooter

// The three sizes above are the baseline (tier 1, "Indifferent"); a slug's
// loyalty tier scales them -- a Wild slug builds smaller, a Bonded one bigger.
// Indexes directly on the tier number, like LOYALTY_CLASH_MODIFIERS.
export const LOYALTY_ENV_SCALES = [0.75, 1, 1.2, 1.4, 1.6];

export function loyaltyEnvScale(tier) {
  return LOYALTY_ENV_SCALES[tier] ?? 1;
}

// Direction from `from` to `to`, in degrees -- atan2 in SVG's own (y-down)
// convention, so this can be handed straight to an SVG `rotate()` transform
// client-side with no sign-flipping.
export function angleBetween(from, to) {
  return (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI;
}

// Endpoints of a line segment of `length`, centered on `point`, perpendicular
// to the direction from `shooterPos` to `point`. See WALL_MAKER_LENGTH.
export function perpendicularSegment(shooterPos, point, length) {
  return perpendicularSegmentAtAngle(point, angleBetween(shooterPos, point), length);
}

// The same segment for a wall the shooter has turned by hand: `facing` is the
// direction (degrees) the wall faces -- the line runs perpendicular to it, so
// a facing of the shot's own direction is the default wall.
export function perpendicularSegmentAtAngle(point, facing, length) {
  const angleRad = (facing * Math.PI) / 180 + Math.PI / 2;
  const dx = Math.cos(angleRad) * (length / 2);
  const dy = Math.sin(angleRad) * (length / 2);
  return { x1: point.x - dx, y1: point.y - dy, x2: point.x + dx, y2: point.y + dy };
}

// A Make Wall / Build Bridge shot may carry the orientation the shooter chose
// on the map (`buildAngle`, degrees). Anything that isn't a finite number
// means "no choice made" -- the structure then follows the shot as it always
// did. Returned in (-180, 180], to a tenth of a degree.
export function normalizeBuildAngle(raw) {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return null;
  let a = raw % 360;
  if (a > 180) a -= 360;
  if (a <= -180) a += 360;
  return Math.round(a * 10) / 10;
}

// Is `point` inside the (possibly rotated) rectangle described by a bridge
// {x, y, angle, width, length} -- x/y is the near edge's center (closest to
// the shooter that built it), angle is the direction (degrees) it extends
// away from the shooter, width is perpendicular to that, length is along it.
export function pointInBridge(point, bridge) {
  const rad = (bridge.angle * Math.PI) / 180;
  const dx = point.x - bridge.x;
  const dy = point.y - bridge.y;
  // Rotate the point into the bridge's own frame: "along" runs from the near
  // edge (0) to the far edge (length); "across" is the perpendicular offset.
  const along = dx * Math.cos(rad) + dy * Math.sin(rad);
  const across = -dx * Math.sin(rad) + dy * Math.cos(rad);
  return along >= 0 && along <= bridge.length && Math.abs(across) <= bridge.width / 2;
}

// Is `point` standing on any of these bridges?
export function pointOnBridge(point, bridges) {
  return Array.isArray(bridges) && bridges.some((b) => pointInBridge(point, b));
}

// Slug type ballistics table -- see docs/combat-system-design.md §4.
// Kept in sync with the DM's planned roster (docs/Slugs - OG Slugs.csv):
// exactly these 16 types, no more, no less.
//
// Ranges halved from their original tuning (Air was 32, Earth 16, etc.) --
// a type's own reach used to be able to override a much shorter-ranged
// weapon's reach entirely (combinedRange took the max of the two), which
// let a slow, short-range Pistol fire a long-reach type clear across the
// map at a snail's pace. combinedRange (routes/combat.js) now takes the
// *lower* of the two instead, so a type's range only ever matters as a
// hard ceiling under its own weapon's reach -- halving these keeps that
// ceiling meaningfully tighter than a Sniper Rig's own 450-unit range (see
// BASE_TYPES in itemRules.js) rather than trivially always losing to it.
export const TYPE_BALLISTICS = {
  Air: { range: 16 * RANGE_SCALE, accuracyMod: 2, powerMod: 0, reactionSpeed: "Fast", trait: null },
  Dark: { range: 10 * RANGE_SCALE, accuracyMod: -1, powerMod: 0, reactionSpeed: "Medium", trait: "phase" },
  Earth: { range: 8 * RANGE_SCALE, accuracyMod: -2, powerMod: 1, reactionSpeed: "Slow", trait: "knockback-large" },
  Electricity: { range: 11 * RANGE_SCALE, accuracyMod: 1, powerMod: 0, reactionSpeed: "Fast", trait: "chain" },
  Energy: { range: 10 * RANGE_SCALE, accuracyMod: 1, powerMod: 0, reactionSpeed: "Fast", trait: "recharge" },
  Fire: { range: 9 * RANGE_SCALE, accuracyMod: 2, powerMod: 0, reactionSpeed: "Fast", trait: "burn" },
  Healing: { range: 9 * RANGE_SCALE, accuracyMod: 1, powerMod: 0, reactionSpeed: "Medium", trait: "heal" },
  Ice: { range: 10 * RANGE_SCALE, accuracyMod: 0, powerMod: 0, reactionSpeed: "Medium", trait: "ice" },
  Light: { range: 14 * RANGE_SCALE, accuracyMod: 3, powerMod: 0, reactionSpeed: "Very fast", trait: "blind" },
  Metal: { range: 9 * RANGE_SCALE, accuracyMod: 0, powerMod: 1, reactionSpeed: "Slow", trait: "knockback-short" },
  None: { range: 5 * RANGE_SCALE, accuracyMod: 0, powerMod: 0, reactionSpeed: "Slow", trait: null },
  Plant: { range: 9 * RANGE_SCALE, accuracyMod: -1, powerMod: 0, reactionSpeed: "Slow", trait: "snare" },
  Psychic: { range: 9 * RANGE_SCALE, accuracyMod: 0, powerMod: -2, reactionSpeed: "Medium", trait: "stun" },
  Toxic: { range: 10 * RANGE_SCALE, accuracyMod: 1, powerMod: -1, reactionSpeed: "Medium", trait: "poison" },
  Unique: { range: 10 * RANGE_SCALE, accuracyMod: 0, powerMod: 0, reactionSpeed: "Medium", trait: null },
  Water: { range: 12 * RANGE_SCALE, accuracyMod: 1, powerMod: 0, reactionSpeed: "Medium", trait: "douse" },
};

export function typeBallistics(type) {
  return TYPE_BALLISTICS[type] || TYPE_BALLISTICS.Unique;
}

// ---- Dual shots ---------------------------------------------------------------
//
// Two slugs fired as one bolt (see /actions/shoot's partnerSlugId). The pair
// becomes a single synthetic "fused" slug -- built by buildDualShotSlug and
// carrying `dual` (the combo/trait data) plus `secondary_type` -- so the one
// bolt, one reaction window and one clash all keep working off "a slug". Where
// the code used to read a single element's `tb.trait`, it now asks
// slugHasTrait, which a fused slug answers from its combo instead.

export const DUAL_SHOT_MIN_LOYALTY = 3; // both slugs must be at least this bonded (Loyal/Bonded)
export const DUAL_SHOT_BASE_TYPE = "Twin Slinger"; // this base type can always dual shot; a mod can grant it to any other

// Each element's baseline on-hit trait, the ids the combat code checks for.
// (Air/Unique have none; Healing/None never dual shot.)
const ELEMENT_TRAITS = {
  Dark: "phase",
  Earth: "knockback-large",
  Electricity: "chain",
  Energy: "recharge",
  Fire: "burn",
  Ice: "ice",
  Light: "blind",
  Metal: "knockback-short",
  Plant: "snare",
  Psychic: "stun",
  Toxic: "poison",
  Water: "douse",
};

// Named element combos, keyed by the two element names sorted alphabetically
// and joined with "+". A listed pair REPLACES both elements' own traits with
// `traits` and (optionally) switches on extra slug flags / tuning knobs:
//   flags        -- boolean slug flags forced on (reuses existing mechanics)
//   damageMult   -- multiplies the hit's damage
//   burnMult     -- multiplies the burn DoT's per-turn damage
//   poisonStacks -- poison stacks added per hit (default 1)
//   chainFull    -- the chain arc hits at full power instead of half
//   iceMult      -- ice patch radius multiplier
// Any pair NOT listed here just fires both elements' traits together. Energy
// paired with anything is "Overcharge" (see buildDualShotSlug).
export const DUAL_COMBOS = {
  "Fire+Water": { name: "Steam", summary: "A scalding steam cloud at the impact point, and the target is blinded. No burn -- the two cancel out.", traits: ["blind"], flags: { clears_fire_terrain: true } },
  "Fire+Ice": { name: "Thermal Shock", summary: "x1.5 damage. No burn and no ice patch.", traits: [], damageMult: 1.5 },
  "Air+Fire": { name: "Firestorm", summary: "Burn, plus a blast radius -- everyone caught is burned.", traits: ["burn"], flags: { aoe_blast: true } },
  "Fire+Plant": { name: "Wildfire", summary: "Burn plus snare, and the burn deals double damage.", traits: ["burn", "snare"], burnMult: 2 },
  "Fire+Toxic": { name: "Noxious Blaze", summary: "Burn plus poison, and the poison adds 2 stacks.", traits: ["burn", "poison"], poisonStacks: 2 },
  "Earth+Fire": { name: "Magma", summary: "Large knockback, and a damaging hazard patch where it lands.", traits: ["knockback-large"], flags: { hazard_maker: true } },
  "Fire+Metal": { name: "Molten", summary: "Pierces the first wall in its path, plus burn.", traits: ["burn"], flags: { pierces_walls: true } },
  "Electricity+Fire": { name: "Plasma", summary: "Burn, and the chain arc burns too.", traits: ["chain", "burn"] },
  "Fire+Light": { name: "Solar Flare", summary: "Blind plus burn.", traits: ["burn", "blind"] },
  "Ice+Water": { name: "Deep Freeze", summary: "A large ice patch plus snare.", traits: ["ice", "snare"], iceMult: 2 },
  "Electricity+Water": { name: "Conduction", summary: "The chain arc hits at full power instead of half.", traits: ["chain"], chainFull: true },
  "Earth+Water": { name: "Mudslide", summary: "Snare plus a slippery patch.", traits: ["snare", "ice"] },
  "Air+Water": { name: "Tempest", summary: "Large knockback.", traits: ["knockback-large"] },
  "Air+Ice": { name: "Whiteout", summary: "Snare plus blind.", traits: ["snare", "blind"] },
  "Electricity+Ice": { name: "Cryo Shock", summary: "Stun.", traits: ["stun"] },
  "Electricity+Metal": { name: "Railgun", summary: "Pierces the first wall in its path, plus a chain arc.", traits: ["chain"], flags: { pierces_walls: true } },
  "Electricity+Psychic": { name: "Overload", summary: "Stun plus disarm.", traits: ["stun"], flags: { causes_disarm: true } },
  "Dark+Light": { name: "Eclipse", summary: "Blind, and the shot phases through walls.", traits: ["phase", "blind"] },
  "Dark+Psychic": { name: "Nightmare", summary: "Fear -- the target flees -- plus -1 AP.", traits: ["stun"], flags: { causes_fear: true } },
  "Dark+Toxic": { name: "Blight", summary: "Poison, and the shot phases through walls.", traits: ["poison", "phase"] },
  "Earth+Metal": { name: "Avalanche", summary: "Large knockback, and breaks through the first wall in its path.", traits: ["knockback-large"], flags: { pierces_walls: true } },
  "Earth+Plant": { name: "Rootquake", summary: "Snare plus large knockback.", traits: ["snare", "knockback-large"] },
  "Plant+Toxic": { name: "Venom Vine", summary: "Poison with an extra stack, plus snare.", traits: ["poison", "snare"], poisonStacks: 2 },
  "Light+Psychic": { name: "Hallucination", summary: "Confusion -- the target's shots risk firing wildly off target.", traits: [], flags: { causes_confusion: true } },
};

// Enigmo: in a dual shot, the other slug's power is multiplied by this.
export const AMPLIFY_PARTNER_MULTIPLIER = 3;

const OVERCHARGE = { name: "Overcharge", summary: "The partner's effect plus a 2-pip refund instead of 1." };

export function dualComboKey(typeA, typeB) {
  return [typeA, typeB].sort().join("+");
}

// Slug row keys that are booleans but NOT ability flags -- left alone when a
// fused slug ORs its two slugs' flags together.
const NON_FLAG_BOOLEANS = new Set(["loaded", "mega_morph_allowed", "injured"]);

// A shot's element(s): one for a normal slug, two for a fused dual shot.
export function slugHasType(slug, type) {
  return slug?.type === type || slug?.secondary_type === type;
}

export function slugTraits(slug) {
  if (slug?.dual) return slug.dual.traits;
  const trait = typeBallistics(slug?.type).trait;
  return trait ? [trait] : [];
}

export function slugHasTrait(slug, trait) {
  // `phases_walls` (Graspvine's burrowing) gives any slug Dark's wall-phasing,
  // whatever its own element.
  if (trait === "phase" && slug?.phases_walls) return true;
  return slugTraits(slug).includes(trait);
}

// typeBallistics for a slug: identical to typeBallistics(slug.type) for a
// normal one. A fused pair uses the SHORTER range, the WORSE accuracy and both
// elements' power modifiers summed; its `trait` is null since the real traits
// live in slugTraits.
export function slugBallistics(slug) {
  const tb = typeBallistics(slug?.type);
  if (!slug?.secondary_type) return tb;
  const other = typeBallistics(slug.secondary_type);
  return {
    ...tb,
    range: Math.min(tb.range, other.range),
    accuracyMod: Math.min(tb.accuracyMod, other.accuracyMod),
    powerMod: tb.powerMod + other.powerMod,
    trait: null,
  };
}

// Knockback distance for a fused shot, derived from its traits -- the same
// numbers slugKnockbackDistance gives Metal/Earth, with causes_knockback
// doubling them the same way. A normal slug still goes through
// slugKnockbackDistance directly (see shotKnockbackDistance).
export function shotKnockbackDistance(slug) {
  // A bludgeon's own shove (see /actions/melee) -- fixed, not an element's.
  if (slug?.melee_knockback) return slug.melee_knockback;
  if (!slug?.dual) return slugKnockbackDistance(slug.type, slug.causes_knockback);
  if (slug.dual.traits.includes("knockback-large")) {
    return slug.causes_knockback ? KNOCKBACK_LARGE_DISTANCE * 2 : KNOCKBACK_LARGE_DISTANCE;
  }
  if (slug.dual.traits.includes("knockback-short")) {
    return slug.causes_knockback ? KNOCKBACK_SHORT_DISTANCE * 2 : KNOCKBACK_SHORT_DISTANCE;
  }
  return slug.causes_knockback ? KNOCKBACK_SHORT_DISTANCE : 0;
}

// Every slug id that took part in a shot -- both halves of a dual shot. Used
// to eject / cool down everything that flew.
export function shotSlugIds(slug) {
  return slug?.dual_slug_ids ?? [slug?.id];
}

// Whether two slugs may be fired together, as an error string, or null if
// they can. Pure and mirrored client-side (client/src/dualShot.js) for the
// partner picker. Expects raw slug rows (snake_case).
export function dualShotPairError(a, b) {
  if (!a || !b || a.id === b.id) return "Pick two different slugs.";
  for (const s of [a, b]) {
    if (s.type === "Healing" || s.type === "None") return `${s.name} can't be fired in a dual shot.`;
    if ((s.loyalty_tier ?? 0) < DUAL_SHOT_MIN_LOYALTY) return `${s.name} isn't loyal enough -- both slugs need loyalty tier ${DUAL_SHOT_MIN_LOYALTY}+.`;
    if (s.uncounterable) return `${s.name} is uncounterable and can't be fired in a dual shot.`;
    if (s.ultra_fast) return `${s.name} is ultra-fast and can't be fired in a dual shot.`;
    // Helixel's bolt is already drawn as a two-strand DNA helix, which a fused dual bolt can't share.
    if (s.adaptive_strain) return `${s.name}'s bolt splits into a DNA helix and can't be fired in a dual shot.`;
    // Trackjaw's bolt stalks and pounces -- another custom bolt a fused dual bolt can't share.
    if (s.pounce_strike) return `${s.name}'s bolt stalks and pounces and can't be fired in a dual shot.`;
    // Bladier is a thrown dagger that slices through a wall, not something that can be fused into a bolt.
    if (s.dagger_throw) return `${s.name} throws a knife and can't be fired in a dual shot.`;
    // Vitrel's stack bonus must never be fused or amplified, and its bolt has its own shape.
    if (s.fracture) return `${s.name} spends its own fractures and can't be fired in a dual shot.`;
    if (s.simmer) return `${s.name} spends its own Heat and can't be fired in a dual shot.`;
  }
  if (a.type === b.type) return "Both slugs share an element -- a dual shot needs two different elements.";
  const needsPicker = (s) => Boolean(s.mind_scramble || s.friction_shift);
  if (needsPicker(a) && needsPicker(b)) return "Both slugs need an effect picked -- only one of them can be in a dual shot.";
  return null;
}

// Builds the fused slug for a dual shot from the two slugs' effective rows
// (loyalty already folded in, see applyLoyaltyToSlug). `a` is the slug the
// player picked first -- it lends its name/loyalty/id to the fused slug. Power
// adds, defense takes the higher, AP is the higher plus 1, flags OR together,
// and traits come from the combo table (or both elements', if unlisted).
export function buildDualShotSlug(a, b) {
  const combo = DUAL_COMBOS[dualComboKey(a.type, b.type)] ?? null;
  // Enigmo's `amplifies_partner`: the OTHER slug of the pair has its power
  // tripled before the two are added together.
  const powerA = a.clash_power * (b.amplifies_partner ? AMPLIFY_PARTNER_MULTIPLIER : 1);
  const powerB = b.clash_power * (a.amplifies_partner ? AMPLIFY_PARTNER_MULTIPLIER : 1);
  const amplifier = a.amplifies_partner ? a : b.amplifies_partner ? b : null;
  const isOvercharge = !combo && (a.type === "Energy" || b.type === "Energy");

  const baseTraits = [...new Set([ELEMENT_TRAITS[a.type], ELEMENT_TRAITS[b.type]].filter(Boolean))];
  const traits = combo ? combo.traits : baseTraits;

  const flags = {};
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const isFlag = typeof a[key] === "boolean" || typeof b[key] === "boolean";
    if (isFlag && !NON_FLAG_BOOLEANS.has(key)) flags[key] = Boolean(a[key] || b[key]);
  }
  Object.assign(flags, combo?.flags);

  return {
    ...a,
    ...flags,
    name: `${a.name} + ${b.name}`,
    secondary_type: b.type,
    clash_power: powerA + powerB,
    clash_defense: Math.max(a.clash_defense, b.clash_defense),
    ap_cost: Math.max(a.ap_cost || 0, b.ap_cost || 0) + 1,
    dual_slug_ids: [a.id, b.id],
    dual: {
      primaryName: a.name,
      partnerId: b.id,
      partnerName: b.name,
      primaryType: a.type,
      partnerType: b.type,
      comboName: combo?.name ?? (isOvercharge ? OVERCHARGE.name : null),
      comboSummary:
        (combo?.summary ?? (isOvercharge ? OVERCHARGE.summary : "Both elements' effects apply.")) +
        (amplifier ? ` ${amplifier.name} triples its partner's power.` : ""),
      traits,
      damageMult: combo?.damageMult ?? 1,
      burnMult: combo?.burnMult ?? 1,
      poisonStacks: combo?.poisonStacks ?? 1,
      chainFull: Boolean(combo?.chainFull),
      iceMult: combo?.iceMult ?? 1,
      refundPips: isOvercharge ? 2 : 1,
    },
  };
}

export function rollD20() {
  return 1 + Math.floor(Math.random() * 20);
}

// Applied to the attacker's roll (not the defender's DC) -- shooting past
// half a weapon's range gets harder, not easier. -1 per RANGE_PENALTY_STEP
// units past the halfway point, always <= 0.
export function rangePenalty(dist, weaponRange) {
  const half = weaponRange / 2;
  if (dist <= half) return 0;
  return -Math.floor((dist - half) / RANGE_PENALTY_STEP);
}

// ---- Counter-clash --------------------------------------------------------

// A shot's flight has a fixed windup beat, the same for every shot (no more
// type/quality/dex-driven variability): it crawls out slowly, then
// "transforms" and blazes the rest of the way -- while the launch sound
// (public/slugterra-velocity.mp3, ~1.83s, SHOT_SOUND_MS) is still playing
// for its last SHOT_TRANSFORM_LEAD_MS, not waiting for the sound to finish
// first. Mirrors client/src/CombatMap.jsx -- keep the numbers in sync.
export const SHOT_SOUND_MS = 1830;
export const SHOT_TRANSFORM_LEAD_MS = 1000;
export const SHOT_SLOW_PHASE_MS = SHOT_SOUND_MS - SHOT_TRANSFORM_LEAD_MS; // 830ms

// A weapon's projectile speed is its own explicit, DM-set stat now
// (blaster.speed, map units/second -- see BASE_TYPES in itemRules.js for
// defaults, editable per-instance just like range), not something derived
// from the weapon's range. Range only ever decides how FAR a shot can reach
// (combinedRange in routes/combat.js); speed is entirely separate, so a DM
// can build e.g. a long-ranged but slow siege weapon, or a short-ranged but
// blistering-fast one. `slug` lets a genuine speed trait -- Zeus's
// ultra_fast, a Mega Morph -- speed the bolt up further still (the same
// factor slugWindowFactor already applied to the old whole-window shrink).
export function shotEffectiveSpeed(blasterSpeed, slug) {
  const perMs = Math.max(0.001, blasterSpeed) / 1000;
  return perMs / slugWindowFactor(slug);
}

// After the windup, the bolt "transforms" and cruises at this multiple of the
// windup speed. The windup itself (its duration and the ground it covers) is
// NOT sped up -- it stays slow; only the cruise leg is.
export const SHOT_CRUISE_SPEED_MULTIPLIER = 2;

// The windup crawls at the weapon's own (effective) speed for
// SHOT_SLOW_PHASE_MS, so it covers a fixed distance for a given weapon+slug
// pairing -- not a fraction of range or of this particular shot's distance.
// Uses the weapon's plain speed, NOT the slug's boosted one: a Mega Morph or
// ultra_fast only speeds the cruise leg (see shotFlightMs), so it must not
// stretch the windup -- otherwise a Mega Morph "point-blank" fizzles at twice
// the range a normal shot does.
export function shotWindupDistance(blasterSpeed) {
  return (Math.max(0.001, blasterSpeed) / 1000) * SHOT_SLOW_PHASE_MS;
}

// Point-blank failure: if the target is within the ground the weapon's own
// windup alone would cross, the slug would have to land before it's even
// done leaving the barrel. The windup never compresses to make room -- that
// shot just fails outright instead, too close, full stop. Checked against
// the raw distance, not the target's own reaction-window modifiers
// (reactionWindowFactor) -- those change how hard the shot is to react to,
// not the physical travel time.
export function shotTooClose(dist, blasterSpeed, slug) {
  return dist <= shotWindupDistance(blasterSpeed, slug);
}

// A shot's actual flight time: the windup (SHOT_SLOW_PHASE_MS, normal speed)
// followed by the remaining ground at SHOT_CRUISE_SPEED_MULTIPLIER x that
// speed. Shots shorter than the windup distance (ricochet legs) just crawl the
// whole way. Matches the client's phasedFraction in CombatMap.jsx: a fixed
// windup time covering windupFraction of the distance, then a linear cruise.
export function shotFlightMs(dist, blasterSpeed, slug) {
  const windupSpeed = Math.max(0.001, blasterSpeed) / 1000;
  const windupDist = windupSpeed * SHOT_SLOW_PHASE_MS;
  if (dist <= windupDist) return Math.round(dist / windupSpeed);
  const cruiseMs = (dist - windupDist) / (shotEffectiveSpeed(blasterSpeed, slug) * SHOT_CRUISE_SPEED_MULTIPLIER);
  return Math.round(SHOT_SLOW_PHASE_MS + cruiseMs);
}

// A ricochet leg's flight time: the shot is already at full speed when it caroms off a
// target, so there is no windup crawl -- it just cruises the whole way at
// SHOT_CRUISE_SPEED_MULTIPLIER x the weapon's speed (and ultra_fast/Mega Morph, like every
// cruise). Floored at SHOT_MIN_LEG_MS, the shortest a leg is ever animated for on the client.
export const SHOT_MIN_LEG_MS = 400;
export function shotCruiseMs(dist, blasterSpeed, slug) {
  const cruiseMs = dist / (shotEffectiveSpeed(blasterSpeed, slug) * SHOT_CRUISE_SPEED_MULTIPLIER);
  return Math.max(SHOT_MIN_LEG_MS, Math.round(cruiseMs));
}

// Fraction of a shot's own total distance covered during its windup --
// used to place the bolt correctly mid-flight (shotDistanceFraction below,
// and its client mirror in CombatMap.jsx). A far shot's windup is a small
// sliver of its whole trip; a shot near the weapon's minimum range is
// almost all windup.
export function shotWindupFraction(dist, blasterSpeed, slug) {
  if (!(dist > 0)) return 0;
  return Math.min(1, shotWindupDistance(blasterSpeed, slug) / dist);
}

// The client's ShotEffect animation always plays for windowMs *
// SHOT_FLIGHT_MULTIPLIER, regardless of when the server actually resolves
// the shot (see CombatMap.jsx) -- that's what keeps a clash landing exactly
// at the moment the reaction window closes even when a player responds
// early. Now that the window runs the whole flight, this is 1: windowMs
// *is* the flight time. Wall-breaking hits mirror this value on the server
// (see scheduleWallBreak in routes/combat.js) so the wall doesn't vanish
// before the bolt visually reaches it. Keep this in sync with
// CombatMap.jsx's own copy of the number.
export const SHOT_FLIGHT_MULTIPLIER = 1;

// A bolt's two-phase speed profile, as a fraction (0..1) of the
// attacker->target distance covered after `elapsedMs` of a flight that
// takes `flightMs` end to end: a slow crawl out capped at SHOT_SLOW_PHASE_MS
// (with a small instant kick so it visibly leaves the barrel), then a fast
// linear burst for the rest. `windupFraction` is THIS shot's own
// shotWindupFraction (dist-dependent, since the windup covers a fixed
// distance but that's a varying share of different shots' total distance);
// callers with no real weapon/distance behind them (the chain arc, a pod
// blast) fall back to a flat 0.2 share. Mirrors client/src/CombatMap.jsx's
// phasedFraction exactly -- keep the two in sync. Used server-side to work
// out where an incoming shot actually was when a counter launched, so the
// clash lands where the two bolts really meet rather than always at the
// geometric midpoint.
export const SHOT_LAUNCH_KICK_RATIO = 0.4; // share of the windup's OWN distance covered by the instant launch kick
export const DEFAULT_WINDUP_FRACTION = 0.2; // fallback for fx with no real weapon/distance behind them

export function shotDistanceFraction(elapsedMs, flightMs, windupFraction = DEFAULT_WINDUP_FRACTION, noWindup = false) {
  if (elapsedMs <= 0) return 0;
  if (elapsedMs >= flightMs) return 1;
  // A ricochet leg (see shotCruiseMs) has no windup: straight linear cruise.
  if (noWindup) return elapsedMs / flightMs;
  const slowMs = Math.min(SHOT_SLOW_PHASE_MS, flightMs);
  const fastMs = flightMs - slowMs;
  const kickFraction = windupFraction * SHOT_LAUNCH_KICK_RATIO;
  if (fastMs <= 0) return elapsedMs / flightMs;
  if (elapsedMs <= slowMs) {
    const t = elapsedMs / slowMs;
    return kickFraction + t * (windupFraction - kickFraction);
  }
  const fastElapsed = elapsedMs - slowMs;
  return windupFraction + (1 - windupFraction) * (fastElapsed / fastMs);
}

// The inverse of shotDistanceFraction: how many ms into a `flightMs` flight the bolt has covered
// `fraction` of its distance. It lands a terrain change at the moment the bolt actually passes a
// wall (Bladier's wall break) instead of when it reaches the target. Mirrors the client's bolt
// position, so what the player sees and when the wall breaks agree.
export function shotTimeAtFraction(fraction, flightMs, windupFraction = DEFAULT_WINDUP_FRACTION, noWindup = false) {
  const f = Math.min(1, Math.max(0, fraction));
  if (noWindup) return f * flightMs;
  const slowMs = Math.min(SHOT_SLOW_PHASE_MS, flightMs);
  const fastMs = flightMs - slowMs;
  const kick = windupFraction * SHOT_LAUNCH_KICK_RATIO;
  if (fastMs <= 0) return f * flightMs;
  if (f <= kick) return 0;
  if (f <= windupFraction && windupFraction - kick > 1e-9) return (slowMs * (f - kick)) / (windupFraction - kick);
  return slowMs + ((f - windupFraction) / (1 - windupFraction)) * fastMs;
}

// Bladier's knife: shortly before its bolt reaches a wall it throws a small knife ahead of itself,
// which flies DAGGER_KNIFE_SPEEDUP times faster than the bolt and destroys the wall on landing; the
// bolt then passes through the gap. Both are fractions of the shot's path (attacker -> target):
// `throwT` is where the bolt is when the knife leaves it (DAGGER_THROW_LEAD map units before the
// wall, but never inside the windup, where the bolt hasn't transformed yet) and `landT` is where the
// bolt is when the knife hits the wall -- the moment the wall breaks. The client draws the knife
// from these two numbers, so the picture and the break always agree.
export const DAGGER_THROW_LEAD = 110;
export const DAGGER_KNIFE_SPEEDUP = 3;
export function daggerThrowPlan(pierceT, pathLength, windupFraction = DEFAULT_WINDUP_FRACTION) {
  const length = Math.max(1, pathLength);
  const throwT = Math.min(pierceT, Math.max(windupFraction, pierceT - DAGGER_THROW_LEAD / length));
  const landT = throwT + (pierceT - throwT) / DAGGER_KNIFE_SPEEDUP;
  return { throwT, landT };
}

// Straight-line interpolation between two map points, t in 0..1.
export function lerpPoint(a, b, t) {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

// A supportive shot helps whoever it lands on rather than hurting them -- a
// Healing slug. Fired at an ally (or yourself) it's a
// boon, not an attack: it never offers the target a counter-clash and never
// lands a type's negative trait effects, whoever it hits. Keyed on type
// alone so it holds for custom slugs too.
export function isSupportiveSlug(slug) {
  // Panaceon's random_statuses makes a Healing-type slug a thrown potion instead.
  if (slug?.random_statuses) return false;
  return slug?.type === "Healing";
}

// The raw Grit a slug's hit carries before any target-side reduction: its
// clash power plus its type's power modifier (doubled by a Power Surge),
// then the x3 damage flags and a dual-shot combo's multiplier, halved for a
// chain arc. Shared by dealHit and the auto-counter's damage forecast
// (autoCounter.js) so the forecast can never drift from what really lands.
// `ambushed`: Gloomstalk's triple-from-invisibility, decided by the caller
// (it depends on the shooter's live status). `adaptStacks`: Helixel's adaptive
// strain -- how many times this shooter's slug has already hit this target.
export function slugBaseHitAmount(slug, { ambushed = false, half = false, adaptStacks = 0 } = {}) {
  const tb = slugBallistics(slug);
  let amount = Math.max(0, slug.clash_power + tb.powerMod * (slug.power_doubled ? POWER_SURGE_MULTIPLIER : 1));
  if (slug.damage_tripled) amount *= CLASH_TRIPLE_MULTIPLIER;
  if (ambushed) amount *= CLASH_TRIPLE_MULTIPLIER;
  if (slug.adaptive_strain && adaptStacks > 0) amount = Math.floor(amount * (1 + ADAPT_BONUS_PER_HIT * Math.min(adaptStacks, ADAPT_MAX_STACKS)));
  if (slug.dual?.damageMult > 1) amount = Math.floor(amount * slug.dual.damageMult);
  if (half) amount = Math.floor(amount / 2);
  return amount;
}

// Mutual clash resolution. Returns one of:
//  "double-break" | "attacker-wins" | "defender-wins" | "bounce"
export function resolveClash({ attackerPower, attackerDefense, defenderPower, defenderDefense }) {
  const attackerWins = attackerPower > defenderDefense;
  const defenderWins = defenderPower > attackerDefense;
  if (attackerWins && defenderWins) return "double-break";
  if (attackerWins) return "attacker-wins";
  if (defenderWins) return "defender-wins";
  return "bounce";
}

// ---- Knockout ---------------------------------------------------------

export const KNOCKOUT_BASE_DC = 10;

export function knockoutDC(pipsUsed) {
  return KNOCKOUT_BASE_DC + pipsUsed;
}

export function countKnockoutPipsUsed(pips) {
  return Array.isArray(pips) ? pips.filter(Boolean).length : 0;
}

// ---- Mecha --------------------------------------------------------------

// A ram hit lands rammingPower * this against a mecha target (then cut by the
// target's armor, applied to Structure). Against a *character* the figure is
// ignored entirely -- a mecha slamming a person always deals
// RAM_CHARACTER_MAX_GRIT_FRACTION of that character's max Grit, regardless of
// how the mecha is built.
export const RAM_DAMAGE_MULTIPLIER = 5;
export const RAM_CHARACTER_MAX_GRIT_FRACTION = 0.5;

// Electricity slugs fry circuitry -- every point of damage that actually lands
// on a mecha's Structure (a direct hit, or the share a mounted rider's mecha
// soaks for them) is multiplied by this. The rider's own portion of a split
// hit is NOT multiplied -- only what the mecha eats.
export const ELECTRIC_MECHA_DAMAGE_MULTIPLIER = 2;

// When a mounted rider takes damage, their mecha soaks up this fraction of it
// (as Structure), rounded UP -- so a small hit that can't be cleanly quartered
// lands entirely on the mecha (2 or 3 damage -> all to the mecha; 5 -> 4 to
// the mecha, 1 to the rider). The rider takes whatever is left.
export const RIDER_DAMAGE_MECHA_FRACTION = 0.75;

export function splitRiderDamage(amount) {
  const mecha = Math.ceil(amount * RIDER_DAMAGE_MECHA_FRACTION);
  return { mecha, rider: Math.max(0, amount - mecha) };
}

export function computeMaxStructure({ armor, tier }) {
  return 20 + armor * 4 + tier * 5;
}

// ---- Geometry (freeform map: continuous coords, walls as segments) --------

export function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

// A shot that fails its accuracy roll (but was in range) used to still fly
// dead-on to the target and just pop a small "miss" burst there -- reads as
// a hit that inexplicably did nothing. Rotates the true impact point a few
// degrees around the attacker, same distance, random left/right, so a miss
// visibly goes wide instead. That deflected ray gets its own wall check
// (`walls`, optional) -- the original path being clear doesn't guarantee the
// deflected one is, so without this a miss could visibly clip straight
// through a wall the true shot never would have reached.
const MISS_DEFLECTION_DEG = 12;
export function missDeflection(attackerPos, trueImpactPoint, walls = []) {
  const dx = trueImpactPoint.x - attackerPos.x;
  const dy = trueImpactPoint.y - attackerPos.y;
  const dist = Math.hypot(dx, dy) || 1;
  const sign = Math.random() < 0.5 ? -1 : 1;
  const angle = (sign * MISS_DEFLECTION_DEG * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const rx = dx * cos - dy * sin;
  const ry = dx * sin + dy * cos;
  const len = Math.hypot(rx, ry) || 1;
  const scale = dist / len;
  const deflected = { x: attackerPos.x + rx * scale, y: attackerPos.y + ry * scale };

  const wallHit = firstWallHit(attackerPos, deflected, walls);
  if (!wallHit) return deflected;
  // The deflected ray hits a wall the true shot's path didn't -- stop it
  // there instead of letting the animation pass straight through.
  return { x: wallHit.hit.x, y: wallHit.hit.y };
}

// Point along the ray from `from` toward `to`, `dist` units out. Used to find
// where a shot that can't reach its target actually fizzles out, without
// exposing the target's exact range to the shooter.
export function pointAtDistance(from, to, dist) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  const t = Math.min(1, dist / len);
  return { x: from.x + dx * t, y: from.y + dy * t };
}

// Returns the intersection point of segments (p1,p2) and (p3,p4), or null.
export function segmentIntersection(p1, p2, p3, p4) {
  const d1x = p2.x - p1.x;
  const d1y = p2.y - p1.y;
  const d2x = p4.x - p3.x;
  const d2y = p4.y - p3.y;
  const denom = d1x * d2y - d1y * d2x;
  if (Math.abs(denom) < 1e-9) return null; // parallel

  const t = ((p3.x - p1.x) * d2y - (p3.y - p1.y) * d2x) / denom;
  const u = ((p3.x - p1.x) * d1y - (p3.y - p1.y) * d1x) / denom;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;

  return { x: p1.x + t * d1x, y: p1.y + t * d1y, t };
}

// Walks the shot path from `from` to `to` against a list of wall segments
// {id, x1, y1, x2, y2}. Returns the nearest blocking wall (with impact point)
// or null if the path is clear. `ignoreWallIds` lets a shot skip walls it
// already broke through earlier in its own path resolution.
export function firstWallHit(from, to, walls, ignoreWallIds = []) {
  let nearest = null;
  for (const wall of walls) {
    if (ignoreWallIds.includes(wall.id)) continue;
    const hit = segmentIntersection(from, to, { x: wall.x1, y: wall.y1 }, { x: wall.x2, y: wall.y2 });
    if (!hit) continue;
    // A hit at t ~ 0 means `from` itself sits on the wall's line -- e.g. a
    // fire-trail/star wall drawn right through the shooter's and target's own
    // squares (see addTrailWall/formStarWall in routes/combat.js), or a DM
    // wall dragged onto an occupied tile. That must never block leaving the
    // spot you're already standing on, or a combatant on that exact point
    // gets permanently walled in with no way to move. Only a wall actually
    // crossed partway along the path blocks it.
    // The map's edge is the exception: nobody is ever legitimately standing on it
    // (see clampToMapBounds' inset), so a path that starts there is still blocked.
    if (hit.t < 1e-6 && !wall.edge) continue;
    if (!nearest || hit.t < nearest.hit.t) {
      nearest = { wall, hit };
    }
  }
  return nearest;
}

// Trims a wall segment around an impact point: `radius` map units each side of it (see
// wallBreakRadius -- it follows the slug's Clash Power), but never more than
// WALL_BREAK_MAX_FRACTION of the wall's length in all, so a single hit always leaves part of the
// wall standing. Returns the replacement list of segments for that wall id (0, 1, or 2 pieces --
// 0 only for a wall too short for any piece to survive the trim).
export function breakWallSegment(wall, impact, radius = WALL_BREAK_RADIUS, maxFraction = WALL_BREAK_MAX_FRACTION) {
  const dx = wall.x2 - wall.x1;
  const dy = wall.y2 - wall.y1;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return [];
  const ux = dx / len;
  const uy = dy / len;
  const t = (impact.x - wall.x1) * ux + (impact.y - wall.y1) * uy; // distance along wall
  // How much of the wall a break of this radius would remove, clipped to the wall's own ends.
  const removed = (r) => Math.min(len, t + r) - Math.max(0, t - r);
  while (radius > 1 && removed(radius) > len * maxFraction) radius *= 0.95;
  const segments = [];
  if (t - radius > 1) {
    segments.push({ x1: wall.x1, y1: wall.y1, x2: wall.x1 + ux * (t - radius), y2: wall.y1 + uy * (t - radius) });
  }
  if (t + radius < len - 1) {
    segments.push({ x1: wall.x1 + ux * (t + radius), y1: wall.y1 + uy * (t + radius), x2: wall.x2, y2: wall.y2 });
  }
  return segments;
}

// Moves `from` a step of length KNOCKBACK_DISTANCE directly away from `shooter`,
// clamped to the first wall it would cross (character stops at the wall).
export function knockbackTarget(shooter, target, walls, distanceUnits = KNOCKBACK_DISTANCE) {
  const dx = target.x - shooter.x;
  const dy = target.y - shooter.y;
  const len = Math.hypot(dx, dy) || 1;
  const dest = { x: target.x + (dx / len) * distanceUnits, y: target.y + (dy / len) * distanceUnits };
  const blocked = firstWallHit(target, dest, walls);
  if (!blocked) return { point: dest, hitWall: false };
  // Stop a little short of the wall itself.
  const t = Math.max(0, blocked.hit.t - 0.05);
  return {
    point: { x: target.x + (dest.x - target.x) * t, y: target.y + (dest.y - target.y) * t },
    hitWall: true,
  };
}

// ---- Carnivorous bloom (Necrobloom's summons_plant) -----------------------------
// The Summon a Plant action plants a stationary "plant" combatant at the aimed
// point: PLANT_MAX_GRIT Grit, no knockout pips (it just dies at 0 -- see
// damagePlant in routes/combat.js), never takes a turn. It bites any enemy that
// walks up to within PLANT_BITE_RANGE -- the same melee reach as boarding a
// mecha -- for the summoning slug's clash power plus its element's DoT, and again
// whenever an enemy starts a turn still standing there. See plantBites.
export const PLANT_MAX_GRIT = 50;
export const PLANT_BITE_RANGE = MOUNT_RANGE;
// Phantasmo's summons_ghost reuses all of the above with kind "ghost" -- a ghost that
// manifests this far from the slinger it was shot at, instead of at a spot on the ground.
export const GHOST_SPAWN_OFFSET = 50;

// Does moving from `from` to `to` cross the circle of `range` around `center` -- going in,
// coming out, or passing clean through it? (Staying inside the whole way doesn't count.)
// This is what sets off a bloom's or ghost's bite: see plantBites in routes/combat.js.
export function pathCrossesRange(center, from, to, range) {
  const startsInside = distance(center, from) <= range;
  const endsInside = distance(center, to) <= range;
  if (startsInside !== endsInside) return true;
  if (startsInside) return false;
  return distanceToSegment(center, from, to) <= range;
}

// ---- Grapple ----------------------------------------------------------------
// The `grapple` slug flag (Arachnet and kin) has two uses. An Attack that lands
// on a slinger hooks them and reels them toward the shooter, instead of the
// usual knockback away. The dedicated Grapple action fires at a map point and,
// if it hooks a wall or a bridge, reels the *shooter* across to it -- a way to
// cover far more ground for one slug's AP than walking (MOVE_SPEED_PER_AP per
// AP). Either way the reel is capped at GRAPPLE_MAX_DISTANCE and stops at the
// first wall in its way.
export const GRAPPLE_MAX_DISTANCE = 5 * MOVE_SPEED_PER_AP; // the furthest one grapple reels anything, either direction
export const GRAPPLE_STOP_DISTANCE = 40; // a yanked slinger lands this far short of whoever pulled them
export const GRAPPLE_WALL_STOP_DISTANCE = 30; // a reeled-in shooter stops this far short of the wall they hooked

// Where `from` ends up when reeled toward `anchor`: up to `maxDistance` along
// the line, `stopShort` units short of the anchor, clamped to the first wall
// crossed on the way. `moved` is how far that actually is.
export function grappleDestination(from, anchor, walls, { maxDistance = GRAPPLE_MAX_DISTANCE, stopShort = GRAPPLE_STOP_DISTANCE } = {}) {
  const travel = Math.min(maxDistance, Math.max(0, distance(from, anchor) - stopShort));
  if (travel < 1) return { point: { x: from.x, y: from.y }, moved: 0, hitWall: false };
  let dest = pointAtDistance(from, anchor, travel);
  const blocked = firstWallHit(from, dest, walls);
  if (blocked) {
    const t = Math.max(0, blocked.hit.t - 0.05);
    dest = { x: from.x + (dest.x - from.x) * t, y: from.y + (dest.y - from.y) * t };
  }
  return { point: dest, moved: distance(from, dest), hitWall: Boolean(blocked) };
}

// Moves `targetPos` sideways by `distanceUnits`, perpendicular to the
// attacker->target line -- a successful Dodge's sidestep, instead of
// knockbackTarget's straight shove away from the shooter. Picks one of the
// two perpendicular directions at random and wall-clamps it exactly like
// knockbackTarget; if that side is blocked essentially at point-blank range
// (t <= 0.15, nowhere real to go), retries the other side once before
// giving up and leaving the target in place.
export function sidestepTarget(attackerPos, targetPos, walls, distanceUnits = DODGE_SIDESTEP_DISTANCE) {
  const seg = perpendicularSegment(attackerPos, targetPos, distanceUnits * 2);
  const sides =
    Math.random() < 0.5
      ? [{ x: seg.x1, y: seg.y1 }, { x: seg.x2, y: seg.y2 }]
      : [{ x: seg.x2, y: seg.y2 }, { x: seg.x1, y: seg.y1 }];
  for (const dest of sides) {
    const blocked = firstWallHit(targetPos, dest, walls);
    if (!blocked) return { point: dest, hitWall: false };
    if (blocked.hit.t > 0.15) {
      const t = Math.max(0, blocked.hit.t - 0.05);
      return {
        point: { x: targetPos.x + (dest.x - targetPos.x) * t, y: targetPos.y + (dest.y - targetPos.y) * t },
        hitWall: true,
      };
    }
    // blocked almost immediately on this side -- try the other before giving up
  }
  return { point: targetPos, hitWall: true };
}

// ---- Water terrain + mecha modes ---------------------------------------------
// The DM paints water onto the map during setup (hidden from the battle itself
// -- the map art shows it). It is stored per encounter as a list of cell ids,
// cell = floor(y / WATER_CELL) * 1000 + floor(x / WATER_CELL).
export const WATER_CELL = 25;
export const WATER_MOVE_COST_MULT = 2;
export const WATER_FOOT_COST_MULT = 4; // wading on foot (unmounted) is far slower than a mecha ploughing through // swimming/wading costs double AP unless flying or aquatic
export const waterCellId = (x, y) => Math.floor(y / WATER_CELL) * 1000 + Math.floor(x / WATER_CELL);
export const makeWaterSet = (water) => new Set(Array.isArray(water) ? water : []);
// A bridge covers whatever water lies beneath it: stepping onto one is dry land.
export const isWaterAt = (waterSet, point, bridges) =>
  waterSet.has(waterCellId(point.x, point.y)) && !pointOnBridge(point, bridges);

// AP to walk `from` -> `to`: straight-line distance over speedPerAp, with any
// stretch that crosses water counting WATER_MOVE_COST_MULT times (unless the
// mover ignores water). Always at least 1.
export function pathApCost(from, to, waterSet, speedPerAp, ignoresWater = false, waterMult = WATER_MOVE_COST_MULT, bridges) {
  const len = distance(from, to);
  let effective = len;
  if (!ignoresWater && waterSet.size > 0 && len > 0) {
    const steps = Math.max(1, Math.ceil(len / 10));
    let wet = 0;
    for (let i = 0; i < steps; i++) {
      const t = (i + 0.5) / steps;
      if (isWaterAt(waterSet, { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t }, bridges)) wet += 1;
    }
    effective = len + len * (wet / steps) * (waterMult - 1);
  }
  return Math.max(1, Math.ceil(effective / speedPerAp));
}

// True if any stretch of the straight path from -> to is water.
export function pathTouchesWater(from, to, waterSet, bridges) {
  if (waterSet.size === 0) return false;
  const len = distance(from, to);
  const steps = Math.max(1, Math.ceil(len / 10));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    if (isWaterAt(waterSet, { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t }, bridges)) return true;
  }
  return false;
}

// A mounted rider can flip their mecha into one of its mod-granted modes.
// Blaster and mecha speed scale per mode; bike also costs accuracy.
export const MECHA_MODES = ["bike", "glider", "aquatic", "burrow"];
export const BIKE_ACCURACY_PENALTY = 4;
export const modeBlasterSpeedFactor = (mode, inWater) =>
  mode === "bike" ? 2 : mode === "glider" ? 0.5 : mode === "aquatic" ? (inWater ? 1.5 : 0.5) : 1;
export const modeMechaSpeedFactor = (mode, inWater) =>
  mode === "burrow" ? 0.75 : modeBlasterSpeedFactor(mode, inWater);
export const modeIgnoresWater = (mode) => mode === "glider" || mode === "aquatic";
// The mode a combatant is acting in: a mecha's own, or a mounted rider's
// (the mode is stored on both rows; a rider who isn't mounted has none).
export const effectiveMode = (c) => (c?.kind === "mecha" || c?.mounted_on != null ? c.data?.mode ?? null : null);
// Burrowed units can't be targeted by anything and are hidden from view.
export const isBurrowed = (c) => effectiveMode(c) === "burrow";

// ---- Character skills in combat ----------------------------------------------
// Characters snapshot every skill modifier onto data.skills when they join an
// encounter (see the combatants route). NPCs and grunts have no skills, so
// their DEX modifier stands in for all of them. Works on both DB rows and the
// client's combatant objects (both carry `kind` and `data`).
export function combatantSkillMod(combatant, skillKey) {
  const data = combatant?.data || {};
  if (combatant?.kind === "character") return data.skills?.[skillKey] ?? data.dexMod ?? 0;
  return data.dexMod ?? 0;
}

// Which team a combatant fights for: the party (characters, their mecha, and
// NPCs flagged Ally/Friend/Party) or everyone else. Two combatants are allies
// when they're on the same side.
const PARTY_RELATIONSHIPS = ["Ally", "Friend", "Party"];
// Teams the DM can field. "party" and "foes" are the classic two sides; an
// explicit `team` on a combatant overrides the kind/relationship default, so
// a rival crew can fight both, or a player can turn coat.
export const COMBAT_TEAM_IDS = ["party", "foes", "azure", "verdant", "violet", "rose"];
export function combatSide(combatant) {
  if (COMBAT_TEAM_IDS.includes(combatant?.team)) return combatant.team;
  if (combatant?.kind === "character" || combatant?.kind === "mecha") return "party";
  const rel = combatant?.relationship ?? combatant?.data?.relationship ?? null;
  return PARTY_RELATIONSHIPS.includes(rel) ? "party" : "foes";
}
export const areAllies = (a, b) => combatSide(a) === combatSide(b);

// Perception: rolled automatically (d20 + mod) -- meeting the DC spots things
// (same rule as Insight).
export const PERCEPTION_DC = 16;
export const PERCEPTION_RANGE = 400;

// Insight: as a fight opens, every character rolls d20 + Insight against each
// foe that carries slugs. Meeting the DC reads that foe's whole magazine (for
// that character); a foe nobody read keeps its slugs hidden until it fires
// them, one at a time.
export const INSIGHT_DC = 16;

// Athletics: +10% walking distance per AP for each point of modifier (a
// negative modifier never slows you down).
export const ATHLETICS_MOVE_BONUS_PER_MOD = 0.1;
export const moveSpeedPerAp = (athleticsMod) =>
  MOVE_SPEED_PER_AP * (1 + ATHLETICS_MOVE_BONUS_PER_MOD * Math.max(0, athleticsMod || 0));

// Outfit and climate effects (outfitRules.js buildGearSnapshot): a character's
// combatant carries `data.gear`, snapshotted when the fight begins. These read it
// for walking distance, attack rolls and reloads; NPCs and mechas have none.
export const gearMoveMult = (combatant) => combatant?.data?.gear?.moveMult ?? 1;
export const gearAccuracyMod = (combatant) => combatant?.data?.gear?.accuracyMod ?? 0;
export const gearReloadAp = (combatant) => combatant?.data?.gear?.reloadApBonus ?? 0;
// Ill: every attack roll is made at disadvantage.
export const gearDisadvantage = (combatant) => Boolean(combatant?.data?.gear?.disadvantage);

// Sleight of Hand: shaves its modifier off a blaster's reload cost.
export const reloadApCostFor = (baseCost, sleightMod) => Math.max(1, (baseCost || 1) - Math.max(0, sleightMod || 0));

// Hide (Stealth): needs nobody hostile within HIDE_RANGE; d20 + Stealth above
// HIDE_DC makes the hider invisible for INVISIBLE_DURATION_TURNS.
export const HIDE_AP_COST = 2;
export const HIDE_RANGE = 400;
export const HIDE_DC = 16;

// Intimidate: d20 + Intimidation above INTIMIDATE_DC saps the target's AP
// next turn.
export const INTIMIDATE_AP_COST = 2;
export const INTIMIDATE_RANGE = 400;
export const INTIMIDATE_DC = 16;
export const INTIMIDATE_AP_PENALTY = 3;

// First Aid (Medicine): 6 AP minus the Medicine modifier, on an ally nearby.
export const FIRST_AID_BASE_AP = 6;
export const FIRST_AID_RANGE = 120;
export const firstAidApCost = (medicineMod) => Math.max(1, FIRST_AID_BASE_AP - (medicineMod || 0));
export const NEGATIVE_STATUS_KEYS = [
  "burning",
  "bleeding",
  "poison",
  "snared",
  "confused",
  "stunned",
  "shocked",
  "feared",
  "blinded",
  "jammed",
  "disarmed",
  "slippery",
  "reversedDirection",
  "slowedReaction",
  "marked",
  "intimidated",
];

// Performance: a hit that rolls d20 + Performance above STYLE_DC is a style
// shot -- extra Fame and a curved flight.
export const STYLE_DC = 18;
export const STYLE_FAME_BONUS = 10;

// ---- Wall Vault / Wall Run --------------------------------------------------
// Two Acrobatics hotbar actions that need the runner standing close to a wall.
// Both need a positive Acrobatics modifier. Mirrored in client/src/combatSkills.js
// and CombatPage.jsx for the buttons' previews.
//
// Wall Vault: spring off a nearby wall and drop down on its far side. Costs
// 6 AP minus the Acrobatics modifier (never less than 1).
export const WALL_VAULT_BASE_AP = 6;
export const WALL_VAULT_RANGE = 40; // how close to a wall the vaulter has to be
export const WALL_VAULT_LANDING_MIN = 20; // never land closer to the wall than this
export const wallVaultApCost = (acrobaticsMod) => Math.max(1, WALL_VAULT_BASE_AP - (acrobaticsMod || 0));

// Wall Run: kick off and slide along the length of the wall, staying on the
// same side of it. A flat WALL_RUN_AP_COST for up to WALL_RUN_BASE_DISTANCE
// units of wall (plus WALL_RUN_DISTANCE_PER_MOD per Acrobatics modifier) --
// well past what the same AP of walking covers -- stopping at the wall's end.
export const WALL_RUN_AP_COST = 2;
export const WALL_RUN_BASE_DISTANCE = 240;
export const WALL_RUN_DISTANCE_PER_MOD = 40;
export const WALL_RUN_MIN_DISTANCE = 20; // a shorter slide than this isn't worth the AP
export const wallRunDistance = (acrobaticsMod) =>
  WALL_RUN_BASE_DISTANCE + WALL_RUN_DISTANCE_PER_MOD * Math.max(0, acrobaticsMod || 0);

// The wall within `range` of `pos` that is closest to it, with the closest point
// on it (`near`, `t` along it from its first end) and how far away that is.
// Null if none is close enough.
function nearestWall(pos, walls, range) {
  let best = null;
  for (const wall of walls || []) {
    const dx = wall.x2 - wall.x1;
    const dy = wall.y2 - wall.y1;
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 1e-9) continue;
    let t = ((pos.x - wall.x1) * dx + (pos.y - wall.y1) * dy) / lenSq;
    t = Math.max(0, Math.min(1, t));
    const near = { x: wall.x1 + t * dx, y: wall.y1 + t * dy };
    const d = Math.hypot(pos.x - near.x, pos.y - near.y);
    if (d > range) continue;
    if (!best || d < best.d) best = { wall, near, d, t };
  }
  return best;
}

// Where a Wall Run from `pos` ends: along the nearest wall (within
// WALL_VAULT_RANGE) toward whichever end `towardPoint` is closer to -- or the
// wall's farther end when no point is given -- for at most `maxDistance` units,
// keeping the runner's own distance from the wall. Null if no wall is close
// enough; `distance` is how far the slide actually goes (0 if already at the end).
export function planWallRun(pos, walls, mapWidth, mapHeight, towardPoint = null, maxDistance = WALL_RUN_BASE_DISTANCE) {
  const best = nearestWall(pos, walls, WALL_VAULT_RANGE);
  if (!best) return null;
  const { wall, near, d } = best;
  const wallLen = Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1);
  const ux = (wall.x2 - wall.x1) / wallLen;
  const uy = (wall.y2 - wall.y1) / wallLen;
  const along = best.t * wallLen;

  let dir;
  if (towardPoint && Number.isFinite(towardPoint.x) && Number.isFinite(towardPoint.y)) {
    const pull = (towardPoint.x - near.x) * ux + (towardPoint.y - near.y) * uy;
    dir = pull >= 0 ? 1 : -1;
  } else {
    dir = along <= wallLen / 2 ? 1 : -1;
  }
  const travel = Math.max(0, Math.min(maxDistance, dir > 0 ? wallLen - along : along));

  // Stay on the runner's side of the wall; standing right on it, pick a side.
  const gap = Math.max(d, 10);
  const sideX = d > 1e-6 ? (pos.x - near.x) / d : -uy;
  const sideY = d > 1e-6 ? (pos.y - near.y) / d : ux;
  const landing = clampToMapBounds(
    { x: near.x + ux * dir * travel + sideX * gap, y: near.y + uy * dir * travel + sideY * gap },
    mapWidth,
    mapHeight
  );
  return { wall, landing, distance: travel };
}

// Wall Vault's landing: the spot straight across the nearest wall within
// WALL_VAULT_RANGE (a mirror of `pos` through the wall's line), or null if no
// wall is close enough.
export function planWallVault(pos, walls, mapWidth, mapHeight) {
  const best = nearestWall(pos, walls, WALL_VAULT_RANGE);
  if (!best) return null;
  // Unit vector from the runner toward the wall; if they're standing right on
  // it, step off perpendicular to the wall instead.
  let nx;
  let ny;
  if (best.d > 1e-6) {
    nx = (best.near.x - pos.x) / best.d;
    ny = (best.near.y - pos.y) / best.d;
  } else {
    const len = Math.hypot(best.wall.x2 - best.wall.x1, best.wall.y2 - best.wall.y1);
    nx = -(best.wall.y2 - best.wall.y1) / len;
    ny = (best.wall.x2 - best.wall.x1) / len;
  }
  const through = Math.max(best.d, WALL_VAULT_LANDING_MIN);
  const landing = clampToMapBounds(
    { x: best.near.x + nx * through, y: best.near.y + ny * through },
    mapWidth,
    mapHeight
  );
  return { wall: best.wall, landing };
}

// Clamps a point into the map's own bounds -- used alongside a wall-clamped
// push (knockbackTarget) so a forced move never puts anyone off the edge of
// the map, only up against it. See Frightgeist's fear below.
export function clampToMapBounds(point, mapWidth, mapHeight) {
  return {
    x: Math.max(MAP_EDGE_INSET, Math.min(mapWidth - MAP_EDGE_INSET, point.x)),
    y: Math.max(MAP_EDGE_INSET, Math.min(mapHeight - MAP_EDGE_INSET, point.y)),
  };
}

// The outside of the map is a wall. Four invisible segments along the map's
// edge, added to the DM's walls (withMapEdges) wherever a *body* moves -- a
// Move, a knockback, a grapple, a flee -- so nobody can be walked, shoved or
// reeled off the board. They are never stored: they follow the map size, can't
// be deleted or broken, and shots (which can fly off the map) ignore them.
// Positions are kept MAP_EDGE_INSET units inside, so no one ever rests exactly
// on one of them.
export const MAP_EDGE_INSET = 1;

// ---- Map size (physical scale) ------------------------------------------------
// Every range, radius and length in this file is in map units, and a map unit
// is a fixed physical distance: MAP_UNITS_PER_METER of them to the metre (so
// MOVE_SPEED_PER_AP = 80 is a 4 m step, a 500-unit blaster reach is 25 m).
// The DM never changes those numbers -- they set how big the *map* is, in
// metres, and the map's width/height in units follow. A bigger map is simply
// more units across, so a blaster reaches a smaller share of it, a hazard
// covers less of it, and so on, with no per-rule scaling. Mirrored client-side
// in client/src/mapScale.js -- keep the numbers in sync.
// (Was 10 -- doubled to halve every real-world range, so they suit rooms and
// small fights. The rules' numbers in units are untouched.)
export const MAP_UNITS_PER_METER = 20;
export const MIN_MAP_METERS = 30;
// Water cells are indexed y * 1000 + x (see waterCellId), so the map can't be
// more than 1000 cells (WATER_CELL units each) wide.
export const MAX_MAP_METERS = 1200;
export const DEFAULT_MAP_METERS = 160;

// Rescales everything the DM places during setup when the map is resized, so
// it stays over the same spot of the map image. Positions and walls scale
// directly; the water mask (cells of WATER_CELL units) is re-rasterised.
export function rescaleWater(water, kx, ky, newWidth, newHeight) {
  const old = makeWaterSet(water);
  if (old.size === 0 || (kx === 1 && ky === 1)) return [...old];
  const out = new Set();
  const maxX = Math.floor(newWidth / WATER_CELL);
  const maxY = Math.floor(newHeight / WATER_CELL);
  for (let cy = 0; cy <= maxY; cy++) {
    for (let cx = 0; cx <= maxX; cx++) {
      // Sample the old mask at the centre of this new cell.
      const ox = ((cx + 0.5) * WATER_CELL) / kx;
      const oy = ((cy + 0.5) * WATER_CELL) / ky;
      if (old.has(waterCellId(ox, oy))) out.add(cy * 1000 + cx);
    }
  }
  return [...out];
}

export function mapEdgeWalls(mapWidth, mapHeight) {
  const w = mapWidth ?? 1600;
  const h = mapHeight ?? 900;
  return [
    { id: "edge-n", edge: true, x1: 0, y1: 0, x2: w, y2: 0 },
    { id: "edge-e", edge: true, x1: w, y1: 0, x2: w, y2: h },
    { id: "edge-s", edge: true, x1: w, y1: h, x2: 0, y2: h },
    { id: "edge-w", edge: true, x1: 0, y1: h, x2: 0, y2: 0 },
  ];
}
export function withMapEdges(walls, mapWidth, mapHeight) {
  return [...(walls || []), ...mapEdgeWalls(mapWidth, mapHeight)];
}

// ---- Bespoke unique-slug mechanics -----------------------------------------
// One-off Velocity Abilities that don't fit the generic type/trait or
// "Causes X" flag pattern -- each gets its own dedicated per-slug boolean
// (same DM-authored, per-slug-metadata convention as breaksWalls etc.), and
// whatever bespoke logic that flag needs lives in routes/combat.js. The pure
// math/constants for each live here.

// -- Bladier: pierces walls on a normal Attack (instead of the shot being
// fully blocked, or needing the separate Break Wall action) -- the dagger
// clears the obstacle in passing, then keeps going to hit the real target at
// full power. Reuses WALL_BREAK_RADIUS for the actual break.

// -- Speedstinger: generalizes Electricity's "chain" trait to any type via
// causesChain (see TYPE_BALLISTICS's trait === "chain" check), *and* adds a
// second, independent "ricochet" flag: after a shot connects, the same
// full-power shot caroms on to another target, who gets their own completely
// separate counter-clash opportunity -- unlike the chain arc (fixed half
// power, never counterable), a ricochet is exactly as counterable and as
// strong as the original shot, just visually launched from the hit target's
// position instead of the shooter's. A shot "connects" for this purpose when
// it's uncountered (hit OR miss -- the bolt still glances off), when it's
// countered but the attacker still wins the clash, *and* when Speedstinger
// is the counter slug and wins -- the reflected shot caroms off the attacker
// on to another enemy, owned by the defender.
//
// It bounces RICOCHET_MAX_BOUNCES times total (each leg carries its own
// ricochetCount; the chain stops when that reaches the cap, or when a wall
// blocks a leg, or a clash bounces one dead). Each leg's target is the
// nearest combatant to the bounce point that isn't the shooter -- with no
// range cap ("always the closest") -- preferring one other than the target
// it's leaving, but falling back to that same target when it's the only one
// left (so a 1v1 still ping-pongs the full count). A target hit early in the
// chain is fair game again on a later bounce.
//
// Reuses findChainTarget's own search (fixed below to a real map-scale
// radius -- it was still using a pre-RANGE_SCALE literal -- though the
// ricochet path opts out of that radius entirely).
export const CHAIN_RADIUS = 32 * RANGE_SCALE; // 4x the original 8 -- the chain arc's search radius (the ricochet passes maxRadius: Infinity instead)
export const RICOCHET_MAX_BOUNCES = 4; // Speedstinger: caroms this many times after the shot first connects

// -- Zeus: shrinks the counter-clash window (and, for free, the projectile's
// own flight time -- the client's bolt speed is already driven directly off
// windowMs) to this fraction of what the shot's distance/weapon range would
// otherwise produce. "Near impossible", not literally impossible -- a
// lightning-fast reaction can still land inside it.
export const ULTRA_FAST_WINDOW_FACTOR = 0.5;

// How much a shooter's own slug shrinks the reaction window (and bolt flight
// time): Zeus's ultra_fast and a Mega Morph shot each halve it, and stack --
// an ultra_fast slug fired as a Mega Morph gets a quarter of the base window.
export function slugWindowFactor(slug) {
  return (slug?.ultra_fast ? ULTRA_FAST_WINDOW_FACTOR : 1) * (slug?.mega_morphed ? MEGA_MORPH_WINDOW_FACTOR : 1);
}

// -- Thugglet: self-targeted invisibility, 1 turn. Ticks down like
// snare/poison (see tickStatusEffects); cleared early the instant the
// invisible combatant takes any hit (including an AOE splash -- "AOE...
// reveals invisible targets" is just the general "any hit reveals you" rule,
// AOE included). Purely a visibility/targeting-UI effect, not an auto-miss:
// see CombatMap.jsx for the per-viewer opacity/hide rendering.
export const INVISIBLE_DURATION_TURNS = 1;

// -- Frightgeist: fear doesn't just skip the turn like Shock -- the target's
// AP is spent running FLEE_AP_EQUIVALENT worth of Move directly away from
// whoever shot them, clamped by walls (reuses knockbackTarget's own ray-step
// math, just with a much longer distance) and by the map's own edges
// (clampToMapBounds). Distance stays independent of MOVE_SPEED_PER_AP
// changing on its own accord? No -- unlike knockback (a fixed shove), a
// flee is explicitly "AP worth of movement", so it *does* scale with
// MOVE_SPEED_PER_AP, same as an ordinary Move action would.
export const FEAR_FLEE_AP_EQUIVALENT = 3;

// -- Fandango: redefined away from the original "field-wide beacon" idea --
// only the specific combatant Fandango hits gets confused (not a beacon
// everyone's shots might drift toward), and confusion is a *complete*
// 180-degree misfire chance, not the ordinary small missDeflection wobble.
export const CONFUSION_DURATION_TURNS = 3;
export const CONFUSION_CHANCE = 0.4; // flat chance per Attack while confused

// Rotates `trueImpactPoint` a full 180 degrees around `attackerPos` -- same
// distance, exactly opposite direction. Used for Fandango's confusion
// (a *complete* misfire, unlike missDeflection's small wobble) with its own
// wall check, same reasoning as missDeflection: the flipped ray isn't
// guaranteed clear just because the real path was.
export function confusedDeflection(attackerPos, trueImpactPoint, walls = []) {
  const dx = trueImpactPoint.x - attackerPos.x;
  const dy = trueImpactPoint.y - attackerPos.y;
  const flipped = { x: attackerPos.x - dx, y: attackerPos.y - dy };
  const wallHit = firstWallHit(attackerPos, flipped, walls);
  if (!wallHit) return flipped;
  return { x: wallHit.hit.x, y: wallHit.hit.y };
}

// -- Lentus: crosswind_zone, a lingering hazard (same battlefield-fixture
// lifecycle as Anchorage's/Cynosure's zones, tagged kind: "crosswind",
// ticked down by the same tickZones) that bends the course of ANY shot
// whose straight-line path passes within it -- not gated on the shooter's
// own slug at all, since this is a purely environmental hazard anyone's
// bolt can fly through. See the crosswind check in routes/combat.js's
// shoot route (right after Fandango's confusion check, which it can't fire
// alongside -- confusion already short-circuits the shot before this ever
// runs).
export const CROSSWIND_ZONE_RADIUS = 140; // map units, same as Anchorage's/Cynosure's
export const CROSSWIND_ZONE_DURATION_ROUNDS = 3;

// Rolls 0-180 inclusive, recentered on 90 as "no change" -- so the shot
// keeps flying wherever it was already headed (a roughly 1-in-181 chance)
// on exactly 90, and anything else is how many degrees off course it gets
// bent, -90..+90.
export function rollCrosswindOffset() {
  return Math.floor(Math.random() * 181) - 90;
}

// Rotates `trueImpactPoint` by `angleDeg` around `attackerPos` -- same
// distance, a different direction -- with the same wall-clamp fallback as
// confusedDeflection just above (which is this same operation at a fixed
// 180 degrees; kept as its own function rather than refactored out from
// under Fandango's already-tested path).
export function rotateDeflection(attackerPos, trueImpactPoint, angleDeg, walls = []) {
  const dx = trueImpactPoint.x - attackerPos.x;
  const dy = trueImpactPoint.y - attackerPos.y;
  const rad = (angleDeg * Math.PI) / 180;
  const rotated = {
    x: attackerPos.x + dx * Math.cos(rad) - dy * Math.sin(rad),
    y: attackerPos.y + dx * Math.sin(rad) + dy * Math.cos(rad),
  };
  const wallHit = firstWallHit(attackerPos, rotated, walls);
  if (!wallHit) return rotated;
  return { x: wallHit.hit.x, y: wallHit.hit.y };
}

// -- Lentus: skips_reload, straight out of its own protoform lore ("can be
// trained to enter blasters all by themselves") -- once its loyalty tier
// reaches LOYALTY_FRIENDLY_TIER or higher, it self-chambers the instant it
// returns from its ordinary cooldown instead of coming back `loaded: false`
// and waiting on a manual Reload -- see the selfLoads check in
// spendEnergyPip, routes/combat.js. Cooldown itself is untouched; only the
// separate reload step is skipped.
export const LOYALTY_FRIENDLY_TIER = 2; // see LOYALTY_TIER_LABELS in client/src/slugData.js

// -- Arcling: static_mark tags whoever it hits with a persistent `marked`
// status (no duration -- the source text never says it wears off) that
// makes them a lightning rod for every *other* hit this same slug lands:
// MARK_SPLASH_FRACTION of that other hit's own damage also lands on them,
// global -- no radius, no chain-style single bounce -- see
// applyMarkedSplash in routes/combat.js.
export const MARK_SPLASH_FRACTION = 0.25;

// -- Meduslug: uncounterable (its gaze locks the target in place before
// they can even react, so it never offers a counter -- see
// launchAndOfferCounter) and damage_tripled (unconditional x3, unlike
// Emberblade's clash-only clash_tripled -- reuses CLASH_TRIPLE_MULTIPLIER
// since it's the same factor) combine with the plain existing causes_shock
// flag to give the full "damage triples, target is fully shocked, and
// there's no clashing your way out of it" ability -- no bespoke status of
// its own needed beyond those three flags.

// -- Zephur: clash_tripled, Emberblade's own existing flag, reused outright
// -- no new mechanic, just a second slug built around the same "weak
// baseline, triples specifically while clashing" identity.

// -- Eunoa: emotion_surge, see its own block in dealHit (routes/combat.js)
// -- stacks two of Perplexus's existing buffs together on a self-shot, or
// two of its existing debuffs together on anyone else, no new statuses.

// -- Emberblade / Flaringo: both leave a wall of fire along the exact line
// the shot traveled (attacker's position -> impact point), not the
// perpendicular "shield" a Wall Maker slug raises. Unconditional on any
// Attack (hit, miss, or out-of-range), same trigger rule as Ice's patch --
// see routes/combat.js's shoot handler. This is pure geometry (the segment
// *is* the shot's own path), so no helper function is needed beyond the two
// endpoints already on hand there.

// Emberblade also triples its own clashPower/clashDefense specifically while
// it's the slug on either side of a counter-clash (not on an ordinary
// uncountered hit) -- see clash_tripled in routes/combat.js's
// resolveCounterOffer.
export const CLASH_TRIPLE_MULTIPLIER = 3;

// ---- Counter injuries ---------------------------------------------------
//
// A player's shot slug that loses a counter-clash (the counter's power beat
// its defense outright) may come back injured -- see the DM injured toggle,
// PATCH /api/slugs/:id/injured. Each loss bumps the slug's counter_losses
// tally (wiped when a fight starts and again when it ends, and once the slug
// is injured or healed), and the odds climb with it:
//   1st loss: 1%, flat, however hard the counter hit
//   2nd: 7%   3rd: 50%   then the chance of staying healthy halves each
//   time -- 4th 75%, 5th 87.5%, 6th 93.75%... (capped at 99%)
// From the 2nd loss on, a harder counter makes it worse: the margin (counter
// power minus the shot's defense) past COUNTER_INJURY_EASY_MARGIN raises the
// "stays healthy" odds to a higher power, so a narrow loss rolls exactly the
// numbers above and a crushing one far more.
export const COUNTER_INJURY_FIRST_CHANCE = 0.01;
export const COUNTER_INJURY_BASE_CHANCES = [0.01, 0.07, 0.5]; // losses 1..3
export const COUNTER_INJURY_EASY_MARGIN = 2;
export const COUNTER_INJURY_MARGIN_STEP = 0.25;
export const COUNTER_INJURY_MAX_SEVERITY = 3;
export const COUNTER_INJURY_MAX_CHANCE = 0.99;

export function counterInjuryChance(lossCount, margin = 0) {
  const n = Math.max(1, Math.floor(lossCount));
  if (n === 1) return COUNTER_INJURY_FIRST_CHANCE;
  const base = n <= COUNTER_INJURY_BASE_CHANCES.length ? COUNTER_INJURY_BASE_CHANCES[n - 1] : 1 - 0.5 ** (n - 2);
  const severity = Math.min(
    COUNTER_INJURY_MAX_SEVERITY,
    1 + Math.max(0, (Number(margin) || 0) - COUNTER_INJURY_EASY_MARGIN) * COUNTER_INJURY_MARGIN_STEP
  );
  return Math.min(COUNTER_INJURY_MAX_CHANCE, 1 - (1 - base) ** severity);
}

// -- Thornlash: not a circular AOE Blast -- the shot travels to its target
// as an ordinary hit (full clashPower), then a cone of spikes fans out
// *beyond* the impact point, continuing the same line of travel, dealing
// CONE_DAMAGE_FRACTION of clashPower to anyone else it catches. See
// cone_blast in dealHit's routes/combat.js.
export const CONE_HALF_ANGLE_DEG = 30; // total cone width is double this
export const CONE_LENGTH = 160; // map units, measured from the impact point
export const CONE_DAMAGE_FRACTION = 0.5;

// Is `point` inside the cone whose apex is `apex`, opening away from `from`
// (i.e. continuing the from->apex line), `halfAngleDeg` to each side, out to
// `length`. Used for Thornlash's cone (apex = impact point, from = shooter).
export function pointInCone(apex, from, point, halfAngleDeg, length) {
  const dirX = apex.x - from.x;
  const dirY = apex.y - from.y;
  const dirLen = Math.hypot(dirX, dirY) || 1;
  const vx = point.x - apex.x;
  const vy = point.y - apex.y;
  const vLen = Math.hypot(vx, vy);
  if (vLen > length) return false;
  if (vLen < 1e-6) return true; // right on the apex
  const cos = (dirX * vx + dirY * vy) / (dirLen * vLen);
  const angle = (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
  return angle <= halfAngleDeg;
}

// -- Pressure Tick: drops 3 permanent, independently-timed steam pods
// scattered near the impact point. Each pod gets a random fixed direction
// (set once, at creation) and a random counter -- ticking down on *every*
// combatant's turn-start, not just its owner's (see spawnPods/tickPods in
// routes/combat.js). At 0, it fires a damaging line along its own fixed
// direction, then re-arms with a fresh random counter instead of being
// consumed -- it stays live for the rest of the encounter.
export const POD_COUNT = 3;
export const POD_SCATTER_RADIUS = 180; // map units around the impact point -- wide enough that the 3 pods land clearly apart, not stacked
export const POD_MIN_TIMER = 3;
export const POD_MAX_TIMER = 10;
export const POD_LINE_LENGTH = 200; // map units the steam line reaches
export const POD_LINE_HIT_TOLERANCE = 24; // how close a combatant must be to the line to be caught in it

// -- Caligo: two flags, both Water-flavored counters to Fire. voidsFireClash
// forces any clash it's part of against a Fire-type slug straight to the
// "bounce" outcome (no damage, no ejects, no resolveClash roll at all) --
// see resolveCounterOffer in routes/combat.js. clearsFireTerrain fires on
// every Attack, same unconditional hit/miss/out-of-range trigger as every
// other terrain flag: within HAZARD_RADIUS of wherever the shot actually
// stopped, it snuffs out any Fire-tagged wall/bridge/hazard it finds, or
// leaves its own steam damage patch (an ordinary Hazard Maker-style patch,
// reusing addDamageHazard) if there was nothing to put out -- see
// clearOrCreateSteamTerrain in routes/combat.js.

export function rollPodTimer() {
  return POD_MIN_TIMER + Math.floor(Math.random() * (POD_MAX_TIMER - POD_MIN_TIMER + 1));
}

// A point scattered within `radius` of `center`. The distance is
// sqrt-weighted so points spread evenly across the whole disc -- a plain
// Math.random() * radius biases hard toward the center, which is what made
// the pods pile up on top of each other.
export function scatterPoint(center, radius) {
  const angle = Math.random() * 2 * Math.PI;
  const dist = Math.sqrt(Math.random()) * radius;
  return { x: center.x + Math.cos(angle) * dist, y: center.y + Math.sin(angle) * dist };
}

// Shortest distance from `point` to the line SEGMENT from `from` to `to`.
export function distanceToSegment(point, from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) return distance(point, from);
  let t = ((point.x - from.x) * dx + (point.y - from.y) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const proj = { x: from.x + t * dx, y: from.y + t * dy };
  return distance(point, proj);
}

// The line segment a pod fires along, given its fixed angle (degrees).
export function podLineEnd(pod) {
  const rad = (pod.angle * Math.PI) / 180;
  return { x: pod.x + Math.cos(rad) * POD_LINE_LENGTH, y: pod.y + Math.sin(rad) * POD_LINE_LENGTH };
}

// -- Regulator: on impact, forms a STAR_POINTS-segment star of fire walls
// radiating from the impact point. Anyone caught in a segment as it forms
// takes full clashPower damage (unconditional, once) -- after that the
// segments persist as ordinary walls, same as any other player-made wall
// (no further damage-on-touch). See formStarWall in routes/combat.js.
export const STAR_POINTS = 5;
export const STAR_SEGMENT_LENGTH = WALL_MAKER_LENGTH; // reuse the same wall-segment scale
export const STAR_HIT_TOLERANCE = 24;

// The STAR_POINTS line segments (each {x1,y1,x2,y2}) of a star centered on
// `center`, evenly spaced around the full circle.
export function starSegments(center, length = STAR_SEGMENT_LENGTH, points = STAR_POINTS) {
  const segments = [];
  for (let i = 0; i < points; i++) {
    const angle = (i * 2 * Math.PI) / points;
    segments.push({
      x1: center.x,
      y1: center.y,
      x2: center.x + Math.cos(angle) * length,
      y2: center.y + Math.sin(angle) * length,
    });
  }
  return segments;
}

// -- Anchorage: creates a zone that suppresses knockback and wall-breaking
// for anyone/anything inside it for its duration. Ticks down once per full
// round (not per combatant turn) -- it's a battlefield fixture, not a status
// on a person. See addAnchorZone/isInsideAnyZone in routes/combat.js.
export const ANCHOR_RADIUS = 140; // map units
export const ANCHOR_DURATION_ROUNDS = 3;

// -- Cynosure: a persistent electromagnetic field, same battlefield-fixture
// lifecycle as Anchorage's zone (see addDisarmZone/tickZones in
// routes/combat.js), just tagged its own `kind` so the two don't cross-wire
// -- Anchorage's suppresses knockback/wall-breaking, Cynosure's disarms
// blasters (see DISARM_DURATION_TURNS below). Radius/duration match
// Anchorage's own for now; tune independently if the field should feel
// bigger/longer-lived.
export const DISARM_ZONE_RADIUS = 140; // map units
export const DISARM_ZONE_DURATION_ROUNDS = 3;

// True if `point` falls inside any active zone (each {x, y, radius}).
// `kind`, if given, restricts the check to zones of that kind (e.g.
// "anchor", "disarm") -- zones of other kinds sharing the same `zones`
// array/lifecycle are otherwise invisible to this check. Omit it only for a
// generic "is anything at all here" query.
export function isInsideAnyZone(zones, point, kind) {
  return (zones || []).some((z) => (!kind || z.kind === kind) && distance(point, z) <= z.radius);
}

// -- Mirage Coil: self-targeted, spawns DECOY_COUNT decoys that mimic the
// owner's movement and (visually) their shots, until one of the three (a
// decoy or the real owner) is actually hit. A decoy popping removes just
// that one decoy; the real owner being hit clears all remaining decoys at
// once. See spawnMirageDecoys/moveDecoysWith in routes/combat.js.
export const DECOY_COUNT = 2;
// Each decoy sits at its own random offset from the owner -- a random angle
// and a random distance in [DECOY_MIN_RADIUS, DECOY_MAX_RADIUS], rolled
// independently per decoy. They scatter unpredictably (they can both land on
// the same side, or roughly in a line with the owner) instead of snapping
// into a fixed formation that gives away which token is the real one. The
// offset is fixed once, at spawn, and the decoy keeps it as it mimics the
// owner's movement -- see spawnMirageDecoys/moveDecoysWith in routes/combat.js.
export const DECOY_MIN_RADIUS = 40;
export const DECOY_MAX_RADIUS = 95;

export function randomDecoyOffset() {
  const angle = Math.random() * 2 * Math.PI;
  const dist = DECOY_MIN_RADIUS + Math.random() * (DECOY_MAX_RADIUS - DECOY_MIN_RADIUS);
  return { dx: Math.cos(angle) * dist, dy: Math.sin(angle) * dist };
}

// ---- Free aim -------------------------------------------------------------
// An Attack can be aimed at any point on the map, not only at a combatant. Where
// the point lands decides who (if anyone) the shot is "on", and which way a
// knockback shoves. The token sizes below mirror what the map draws
// (client/src/aimRules.js and mapScale.js) -- keep them in step.

export const TOKEN_RADIUS = 16;
export const MECHA_TOKEN_RADIUS = 24;
// How far outside a token a shot still clips it -- the room to aim "just beside"
// someone and knock them the other way. A blast slug gets none: anywhere off the
// token itself is a ground shot, and the blast does the reaching.
export const AIM_GRAZE_MARGIN = 16;
// Aimed within this fraction of the token's centre counts as dead on: the shot
// behaves exactly as a plain shot at that combatant (shove away from the shooter).
export const AIM_DEAD_ZONE_FRACTION = 0.5;

// How much bigger tokens are drawn on a bigger map (client markerScale).
export function aimMarkerScale(mapWidth) {
  const ratio = (mapWidth || 1600) / 1600;
  return Math.min(8, Math.max(0.5, Math.pow(ratio, 0.85)));
}

const aimTokenRadius = (kind) => (kind === "mecha" ? MECHA_TOKEN_RADIUS : TOKEN_RADIUS);

export function aimCatchRadius(kind, mapWidth, blast = false) {
  return (aimTokenRadius(kind) + (blast ? 0 : AIM_GRAZE_MARGIN)) * aimMarkerScale(mapWidth);
}

export function isOffCentre(point, combatant, mapWidth) {
  const deadZone = aimTokenRadius(combatant.kind) * AIM_DEAD_ZONE_FRACTION * aimMarkerScale(mapWidth);
  return distance(point, { x: combatant.x, y: combatant.y }) > deadZone;
}

// The combatant a shot landing on `point` clips: the nearest of `candidates`
// within reach, with no wall between the two (unless the slug phases). A rider
// and their mecha share a spot, so a tie goes to the rider.
export function pickAimTarget(point, candidates, { mapWidth, blast = false, walls = [], phases = false } = {}) {
  let best = null;
  let bestDist = Infinity;
  for (const c of candidates) {
    const pos = { x: c.x, y: c.y };
    const d = distance(point, pos);
    if (d > aimCatchRadius(c.kind, mapWidth, blast)) continue;
    if (!phases && firstWallHit(point, pos, walls || [])) continue;
    const tie = best && Math.abs(d - bestDist) < 1;
    if (tie ? c.mounted_on != null : d < bestDist) {
      best = c;
      bestDist = d;
    }
  }
  return best;
}

// Where someone who dives clear of a ground blast ends up: straight away from its
// centre, past its edge, and at least their own sidestep from where they stood.
// A wall in the way stops them short, which can leave them still inside it.
export function blastEscapePoint(centre, pos, radius, minStep, shotFrom, walls = []) {
  let dx = pos.x - centre.x;
  let dy = pos.y - centre.y;
  const here = Math.hypot(dx, dy);
  if (here < 1) {
    // Dead centre has no "away": go sideways off the line of the shot.
    dx = -(centre.y - shotFrom.y);
    dy = centre.x - shotFrom.x;
    if (Math.hypot(dx, dy) < 1) [dx, dy] = [1, 0];
  }
  const len = Math.hypot(dx, dy);
  const travel = Math.max(minStep, radius + 10 - here);
  const dest = { x: pos.x + (dx / len) * travel, y: pos.y + (dy / len) * travel };
  const blocked = firstWallHit(pos, dest, walls);
  if (!blocked) return dest;
  const t = Math.max(0, blocked.hit.t - 0.05);
  return { x: pos.x + (dest.x - pos.x) * t, y: pos.y + (dest.y - pos.y) * t };
}
