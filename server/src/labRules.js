// Slug Lab rules -- pure, no DB access. A dismantled slug comes apart into
// components drawn at random from what it actually has; a component fitted to
// another slug overwrites that stat (or adds that ability) on the slug's own
// row, so combat picks it up with no special cases. The lab's tier sets both
// how many components a dismantle yields and how many mods a slug can carry
// (see the slug-lab blueprint in shipRules.js).

// The stat components. "Speed" is the AP cost: how quickly the slug can be fired.
export const STAT_COMPONENTS = {
  attack: { column: "clash_power", numeric: true },
  defense: { column: "clash_defense", numeric: true },
  speed: { column: "ap_cost", numeric: true },
  element: { column: "type", numeric: false },
};

// Every ability flag that changes how a slug plays. The visual-only ones
// (surrounds_target, pounce_strike, time_skip, lightning_strike, dagger_throw)
// are left out on purpose -- they would be a wasted draw.
export const COMPONENT_FLAGS = [
  "breaks_walls", "causes_knockback", "wall_maker", "bridge_maker", "aoe_blast", "hazard_maker",
  "causes_blind", "causes_snare", "causes_shock", "causes_jam", "causes_disarm",
  "pierces_walls", "causes_chain", "ricochets", "ultra_fast", "causes_invisible", "causes_fear",
  "causes_confusion", "trail_wall", "clash_tripled", "cone_blast", "spawns_pods", "mirage_decoy",
  "star_wall", "anchor_zone", "voids_fire_clash", "clears_fire_terrain", "disarm_zone", "mind_scramble",
  "swaps_position", "friction_shift", "crosswind_zone", "skips_reload", "emotion_surge", "uncounterable",
  "damage_tripled", "static_mark", "tempo_aura", "power_surge", "heal_over_time", "grapple",
  "causes_stun", "stalls_slugs", "amplifies_partner", "pulls_metal", "phases_walls", "mirrors_clash",
  "summons_plant", "causes_burn", "massive_aoe", "summons_ghost", "potent_poison", "causes_bleed",
  "life_drain", "adaptive_strain", "fracture", "simmer", "random_statuses",
];

export const camelFlag = (column) => column.replace(/_([a-z])/g, (_, c) => c.toUpperCase());

// Everything a slug row could come apart into.
export function componentPool(slug) {
  const stats = Object.entries(STAT_COMPONENTS).map(([kind, { column }]) => ({ kind, value: String(slug[column]) }));
  const flags = COMPONENT_FLAGS.filter((column) => slug[column]).map((column) => ({ kind: "flag", value: column }));
  return [...stats, ...flags];
}

// `count` different components, picked at random (fewer if the pool is smaller).
export function drawComponents(slug, count, random = Math.random) {
  const pool = componentPool(slug);
  const drawn = [];
  while (drawn.length < count && pool.length) {
    drawn.push(...pool.splice(Math.floor(random() * pool.length), 1));
  }
  return drawn;
}

// What fitting `component` onto `slug` would do: the column to write, its new
// value and the slug's updated mod list -- or why it can't be done. A fitted
// component is permanent: nothing removes it, and a stat or element that already
// carries one can't be fitted over.
export function planFit(slug, component, slots) {
  const isFlag = component.kind === "flag";
  const stat = STAT_COMPONENTS[component.kind];
  if (isFlag ? !COMPONENT_FLAGS.includes(component.value) : !stat) {
    return { error: "That component can't be fitted." };
  }
  const column = isFlag ? component.value : stat.column;
  const value = isFlag ? true : stat.numeric ? Number(component.value) : component.value;
  if (slug[column] === value) {
    return { error: "That wouldn't change anything -- the slug already has it." };
  }
  const mods = Array.isArray(slug.mods) ? slug.mods : [];
  if (!isFlag && mods.some((m) => m.kind === component.kind)) {
    return { error: `This slug's ${component.kind} mod is permanent -- it can't be replaced.` };
  }
  if (mods.length >= slots) {
    return { error: `This slug already carries ${mods.length} of ${slots} mods.` };
  }
  const record = {
    kind: component.kind,
    value: component.value,
    from: component.source_name,
    previous: isFlag ? "false" : String(slug[column]),
  };
  return { column, value, mods: [...mods, record] };
}
