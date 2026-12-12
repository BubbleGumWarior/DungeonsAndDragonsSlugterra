import pg from "pg";
import "dotenv/config";
import { computeMaxGrit } from "./characterRules.js";
import { BASE_TYPES, BASE_TYPE_KEYS, QUALITY_TIERS } from "./itemRules.js";
import { BASE_FLAG_COLUMNS, EXTRA_FLAG_COLUMNS } from "./slugpediaTraits.js";

export const pool = new pg.Pool({
  host: process.env.PGHOST,
  port: Number(process.env.PGPORT),
  user: process.env.PGUSER,
  password: process.env.PGPASSWORD,
  database: process.env.PGDATABASE,
});

async function backfillCurrentGrit() {
  const { rows } = await pool.query("SELECT id, stats FROM characters WHERE current_grit IS NULL");
  for (const row of rows) {
    await pool.query("UPDATE characters SET current_grit = $1 WHERE id = $2", [computeMaxGrit(row.stats), row.id]);
  }
}

// Default Mecha-Beast templates, seeded once so the DM has a starting catalog.
// `image` paths point at static files the DM can drop into client/public/mecha/.
const DEFAULT_MECHA_TEMPLATES = [
  {
    name: "LK-E",
    frameType: "Wolf",
    image: "/mecha/lk-e.jpg",
    speed: 4,
    handling: 4,
    armor: 1,
    rammingPower: 1,
    passengerCapacity: 1,
    modSlots: 4,
    tier: 0,
  },
  {
    name: "PNTH-3",
    frameType: "Panther",
    image: "/mecha/pnth-3.jpg",
    speed: 4,
    handling: 5,
    armor: 1,
    rammingPower: 2,
    passengerCapacity: 1,
    modSlots: 4,
    tier: 0,
  },
  {
    name: "TH1-DR",
    frameType: "Bull",
    image: "/mecha/thundarr.jpg",
    speed: 1,
    handling: 1,
    armor: 4,
    rammingPower: 5,
    passengerCapacity: 1,
    modSlots: 6,
    tier: 0,
  },
  {
    name: "H0R-SE",
    frameType: "Horse",
    image: "/mecha/h0r-se.jpg",
    speed: 3,
    handling: 3,
    armor: 2,
    rammingPower: 1,
    passengerCapacity: 2,
    modSlots: 4,
    tier: 0,
  },
  {
    name: "M-0",
    frameType: "Mole",
    image: "/mecha/m-0.jpg",
    speed: 2,
    handling: 2,
    armor: 2,
    rammingPower: 1,
    passengerCapacity: 1,
    modSlots: 3,
    tier: 0,
  },
  {
    name: "WR-TH0G",
    frameType: "Warthog",
    image: "/mecha/wr-th0g.jpg",
    speed: 2,
    handling: 1,
    armor: 3,
    rammingPower: 4,
    passengerCapacity: 1,
    modSlots: 4,
    tier: 0,
  },
];

// Mecha-Beast mod catalog. `speedMultiplier` is applied to the mecha's speed
// *after* every flat bonus is summed (see effectiveStats in mechaData.js), so a
// flat booster and a multiplier stack in that order rather than fighting.
const DEFAULT_MECHA_MOD_TEMPLATES = [
  {
    name: "Turbo Injector",
    effect:
      "A supplementary turbine spliced into the drive train that force-feeds compressed air to the engine on demand. It adds a flat block of raw speed to whatever the frame already puts out, at the cost of a thirstier fuel burn and a good deal more waste heat for the chassis to shed on a long run.",
    speedBonus: 2,
    speedMultiplier: 1,
    handlingBonus: 0,
    armorBonus: 0,
    rammingBonus: 0,
    unlocksMode: null,
  },
  {
    name: "Reinforced Plating",
    effect:
      "Overlapping ablative plates bolted across the hull and the most exposed joints, each layer keyed to peel and spread the force of a hit rather than let it punch straight through. The added mass dulls the mecha's acceleration a touch, but it can wade through fire that would cripple a bare frame.",
    speedBonus: 0,
    speedMultiplier: 1,
    handlingBonus: 0,
    armorBonus: 2,
    rammingBonus: 0,
    unlocksMode: null,
  },
  {
    name: "Ram Plow",
    effect:
      "A hardened, angled prow welded across the front of the frame and braced back into the roll cage. It lets the mecha shoulder through barricades, rubble and light cover without shredding its own bodywork, and it drives the full weight of a charge into whatever it hits.",
    speedBonus: 0,
    speedMultiplier: 1,
    handlingBonus: 0,
    armorBonus: 0,
    rammingBonus: 2,
    unlocksMode: null,
  },
  {
    name: "Hydraulic Suspension",
    effect:
      "Active hydraulic struts on every leg or wheel that read the ground a fraction of a second ahead and adjust ride height and damping on the fly. Sharp turns, broken rock and steep grades stop bleeding off control, so the pilot can hold a hard line at speed instead of nursing the mecha through it.",
    speedBonus: 0,
    speedMultiplier: 1,
    handlingBonus: 2,
    armorBonus: 0,
    rammingBonus: 0,
    unlocksMode: null,
  },
  {
    name: "Aquatic Converter",
    effect:
      "A sealed intake-and-impeller kit that closes off the engine bay and hands the drive over to water jets the moment the mecha is submerged. With it fitted the mecha can ford rivers, cross flooded caverns and run along the bed of open water instead of being turned back at the shoreline.",
    speedBonus: 0,
    speedMultiplier: 1,
    handlingBonus: 0,
    armorBonus: 0,
    rammingBonus: 0,
    unlocksMode: "aquatic",
  },
  {
    name: "Glider Fins",
    effect:
      "Retractable membrane fins that deploy from the flanks and tail, paired with a stabiliser bar that snaps out above the cockpit. They cannot lift the mecha from a standstill, but off a ledge or a ramp they turn a killing fall into a long, controlled glide down to lower ground.",
    speedBonus: 0,
    speedMultiplier: 1,
    handlingBonus: 0,
    armorBonus: 0,
    rammingBonus: 0,
    unlocksMode: "glider",
  },
  {
    name: "Bike Conversion Kit",
    effect:
      "A full transformation package: the limbs fold in, the frame collapses to a low two-wheeled profile and the pilot drops into a racing tuck. Frontal area and rolling resistance fall away and every bit of drive-train output goes straight into forward motion, doubling the mecha's effective speed once all other tuning has been added in.",
    speedBonus: 0,
    speedMultiplier: 2,
    handlingBonus: 0,
    armorBonus: 0,
    rammingBonus: 0,
    unlocksMode: "bike",
  },
  {
    name: "Auger Drill",
    effect:
      "A heavy helical drill head on a telescoping arm, fed by a spoil auger that clears loosened rock and soil back behind the mecha as it advances. It bites through packed earth, clay and soft sedimentary stone, letting the mecha open its own tunnels or simply dig down and out of a fight.",
    speedBonus: 0,
    speedMultiplier: 1,
    handlingBonus: 0,
    armorBonus: 1,
    rammingBonus: 0,
    unlocksMode: "burrow",
  },
  {
    name: "Nitro Cell",
    effect:
      "A single-charge canister of nitrous oxide plumbed straight into the intake and dumped in all at once for a violent shove of acceleration. It buys a large jump in top speed, but the sudden power spike leaves the steering vague and twitchy until the bottle is spent.",
    speedBonus: 3,
    speedMultiplier: 1,
    handlingBonus: -1,
    armorBonus: 0,
    rammingBonus: 0,
    unlocksMode: null,
  },
  {
    name: "Gyro Stabiliser",
    effect:
      "A heavy flywheel spinning low in the frame that resists sudden changes in attitude, keeping the mecha planted through hard cornering and broken footing. The mass it adds down low is dead weight on a straight, shaving a little off outright speed in exchange for far steadier handling.",
    speedBonus: -1,
    speedMultiplier: 1,
    handlingBonus: 3,
    armorBonus: 0,
    rammingBonus: 0,
    unlocksMode: null,
  },
  {
    name: "Blast Cage",
    effect:
      "An external cage of box-section bar wrapped around the cockpit and power core, built to hold its shape long after the outer panels are gone. It shrugs off impacts that would fold a lighter frame, at the price of bulk that blunts the mecha's agility.",
    speedBonus: 0,
    speedMultiplier: 1,
    handlingBonus: -1,
    armorBonus: 3,
    rammingBonus: 0,
    unlocksMode: null,
  },
  {
    name: "Weighted Bull Bar",
    effect:
      "A ballasted ram bar loaded with dense metal billets, turning the whole nose of the mecha into a battering mass. Anything it charges is hit with real momentum behind it, though hauling that weight everywhere costs the mecha some of its pace.",
    speedBonus: -1,
    speedMultiplier: 1,
    handlingBonus: 0,
    armorBonus: 0,
    rammingBonus: 3,
    unlocksMode: null,
  },
  {
    name: "Lightweight Chassis Kit",
    effect:
      "A rebuild around hollow-spar framing and composite panels that strips a large fraction of the mecha's mass. Everything it does becomes quicker and sharper, but the thinner structure gives ground the moment it takes a solid hit.",
    speedBonus: 1,
    speedMultiplier: 1,
    handlingBonus: 1,
    armorBonus: -1,
    rammingBonus: 0,
    unlocksMode: null,
  },
  {
    name: "All-Terrain Treads",
    effect:
      "Deep-lugged tracks and clawed pads that bite into scree, mud and loose sand where a road tyre would only spin. They keep the mecha moving and under control well off the beaten path, and cost it nothing on the flat.",
    speedBonus: 1,
    speedMultiplier: 1,
    handlingBonus: 2,
    armorBonus: 0,
    rammingBonus: 0,
    unlocksMode: null,
  },
  {
    name: "Impact Dampeners",
    effect:
      "Sacrificial crush cans and gas struts fitted behind every leading surface, soaking up the first jolt of a collision before it reaches the frame. They spare the mecha the worst of a crash and let it lean into a charge without punishing its own structure.",
    speedBonus: 0,
    speedMultiplier: 1,
    handlingBonus: 0,
    armorBonus: 2,
    rammingBonus: 1,
    unlocksMode: null,
  },
  {
    name: "Governor Bypass",
    effect:
      "A workshop job that pulls the factory rev limiter and leans the fuel map for maximum output across the whole range. The drive train gives noticeably more of itself, but runs hot and hard enough that the mecha's own plating takes the strain.",
    speedBonus: 0,
    speedMultiplier: 1.5,
    handlingBonus: 0,
    armorBonus: -1,
    rammingBonus: 0,
    unlocksMode: null,
  },
  {
    name: "Spring-Loaded Legs",
    effect:
      "Pre-tensioned leg actuators that store energy on the crouch and release it in one hard extension, launching the mecha into a pounce or a standing leap. The same coiled travel eats awkward landings and throws the mecha's weight forward on a charge.",
    speedBonus: 0,
    speedMultiplier: 1,
    handlingBonus: 1,
    armorBonus: 0,
    rammingBonus: 2,
    unlocksMode: null,
  },
  {
    name: "Ablative Skirt",
    effect:
      "A hanging apron of shed-plate around the lower hull that catches shrapnel, kerb strikes and low fire before it reaches anything vital. It is light enough not to slow the mecha, and it keeps grit out of the joints so the mecha stays cleaner and more responsive on rough ground.",
    speedBonus: 0,
    speedMultiplier: 1,
    handlingBonus: 1,
    armorBonus: 1,
    rammingBonus: 0,
    unlocksMode: null,
  },
  {
    name: "Ramjet Booster",
    effect:
      "A rear-mounted thrust duct that fires in short bursts, kicking the mecha forward independently of its wheels or legs. The shove adds to the mecha's speed on open ground and lands behind a charge, driving a ram home with extra force.",
    speedBonus: 2,
    speedMultiplier: 1,
    handlingBonus: 0,
    armorBonus: 0,
    rammingBonus: 1,
    unlocksMode: null,
  },
  {
    name: "Balanced Tuning Package",
    effect:
      "A full workshop session with nothing flashy about it: fluids flushed, geometry set true, every actuator shimmed and every panel re-torqued to spec. The mecha comes out a step better at everything it already did.",
    speedBonus: 1,
    speedMultiplier: 1,
    handlingBonus: 1,
    armorBonus: 1,
    rammingBonus: 1,
    unlocksMode: null,
  },
];

async function seedDefaultMechaTemplates() {
  const { rows } = await pool.query("SELECT COUNT(*)::int AS count FROM mecha_templates");
  if (rows[0].count > 0) return;
  for (const t of DEFAULT_MECHA_TEMPLATES) {
    await pool.query(
      `INSERT INTO mecha_templates
        (name, frame_type, image, speed, handling, armor, ramming_power, passenger_capacity, mod_slots, tier)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [t.name, t.frameType, t.image, t.speed, t.handling, t.armor, t.rammingPower, t.passengerCapacity, t.modSlots, t.tier]
    );
  }
}

// Idempotent per name: seeds the full default mod catalog on a fresh install
// and back-fills any entry a later release adds (the catalog grew from 8 to
// 20). A name a DM has deleted comes back on the next boot -- these are the
// house catalog, not curated content.
async function seedDefaultMechaModTemplates() {
  for (const m of DEFAULT_MECHA_MOD_TEMPLATES) {
    await pool.query(
      `INSERT INTO mecha_mod_templates
        (name, effect, speed_bonus, speed_multiplier, handling_bonus, armor_bonus, ramming_bonus, unlocks_mode)
       SELECT $1, $2, $3, $4, $5, $6, $7, $8
       WHERE NOT EXISTS (SELECT 1 FROM mecha_mod_templates WHERE name = $1)`,
      [m.name, m.effect, m.speedBonus, m.speedMultiplier ?? 1, m.handlingBonus, m.armorBonus, m.rammingBonus, m.unlocksMode]
    );
  }
}

// One-time refresh of the seeded mod catalog: fleshed-out effect text (no
// named characters) and the Bike Conversion Kit's new speed multiplier.
// Guarded on the *old* seed values so it fires once and never touches a mod
// a DM has since hand-edited. Applies to the catalog and to every player copy.
const SEEDED_MOD_REWRITES = [
  { name: "Turbo Injector", oldEffect: "A tuned turbine boost for bursts of speed." },
  { name: "Reinforced Plating", oldEffect: "Layered plating that shrugs off hits." },
  { name: "Ram Plow", oldEffect: "A reinforced prow for bull-rushing obstacles and blockades." },
  { name: "Hydraulic Suspension", oldEffect: "Precision hydraulics for sharp turns and rough terrain." },
  { name: "Aquatic Converter", oldEffect: "Kord Zane's amphibious conversion kit; lets the mecha cross open water." },
  { name: "Glider Fins", oldEffect: "Retractable fins that slow a long drop into a glide." },
  { name: "Bike Conversion Kit", oldEffect: "Folds the mecha down into a lean motorcycle form for tight tunnels." },
  { name: "Auger Drill", oldEffect: "A retractable drilling rig; lets the mecha tunnel through soil and soft rock." },
];

async function refreshSeededMechaMods() {
  for (const rw of SEEDED_MOD_REWRITES) {
    const seed = DEFAULT_MECHA_MOD_TEMPLATES.find((m) => m.name === rw.name);
    if (!seed) continue;
    for (const table of ["mecha_mod_templates", "mecha_mods"]) {
      await pool.query(
        `UPDATE ${table}
           SET effect = $1, speed_bonus = $2, speed_multiplier = $3
         WHERE name = $4 AND effect = $5`,
        [seed.effect, seed.speedBonus, seed.speedMultiplier ?? 1, rw.name, rw.oldEffect]
      );
    }
  }
}

// Blaster mod catalog -- the twin of DEFAULT_MECHA_MOD_TEMPLATES for the
// Inventory page. A DM equips these onto a player's blaster in its mod slots.
//
// Every mod has a `quality` tier (0 Crude, 1 Standard, 2 Fine, 3 Masterwork,
// 4 Legendary -- same labels as blasters) and its stats follow that tier's
// budget, so a higher tier is always stronger than the one below it in its
// own line:
//   tier          accuracy   reload AP   speed
//   0 Crude          +1         -1         +8
//   1 Standard       +2         -2        +28
//   2 Fine           +3         -3        +55
//   3 Masterwork     +4         -3/-4     +80
//   4 Legendary      +5         -4/-5    +105
// (accuracy and reload are interchangeable "points" inside the Handling
// mods; the Velocity line pays for its speed with a heavier reload.)
// The Velocity line is deliberately set against the Mega Morph threshold
// (MEGA_MORPH_MIN_SPEED = 165 in combatRules.js) and the default base speeds
// in itemRules.js: the cheapest Velocity mod (+8) is all a Bow (163) needs,
// a Repeater (138) needs Standard+, a Revolver (113) Fine+, a Pistol /
// Gatling (88) Masterwork+, and a Cannon / Twin Slinger (63) needs a
// Legendary one (+105). Sniper Rigs (225) always qualify.
// `accuracyBonus` folds straight into the attack roll (see effectiveAccuracy in
// itemData.js); `reloadApBonus` shifts the weapon's Reload cost (negative =
// cheaper, floored at 1 AP by effectiveReloadApCost); `speedBonus` adds to the
// weapon's projectile speed (see blasterEffectiveSpeed in routes/combat.js).
// House catalog, not curated content.
const DEFAULT_BLASTER_MOD_TEMPLATES = [
  // ---- Sights: accuracy ----------------------------------------------------
  { name: "Fibre-Optic Front Post", quality: 0, accuracyBonus: 1, reloadApBonus: 0, effect: "A front post threaded with a bright collector rod that gathers ambient light into a vivid aiming point, snapping the eye onto the sights in gloom or clutter." },
  { name: "Precision Sight", quality: 1, accuracyBonus: 2, reloadApBonus: 0, effect: "A finely machined adjustable aperture sight that locks solid once zeroed and holds that zero through recoil, knocks and rough handling." },
  { name: "Reflex Optic", quality: 2, accuracyBonus: 3, reloadApBonus: 0, effect: "A collimated dot floated above the breech, always parallel to the bore. Put the dot on the target and fire -- fast to pick up and forgiving of a poor cheek weld." },
  { name: "Match-Grade Rifling", quality: 3, accuracyBonus: 4, reloadApBonus: 0, effect: "A hand-cut rifling job held to tolerances no factory line bothers with. A slug leaves this barrel with almost no yaw, flying true to the edge of its range." },
  { name: "Gyro Wrist Mount", quality: 4, accuracyBonus: 5, reloadApBonus: 0, effect: "A small powered gimbal between grip and frame that reads fine tremor in the wrist and cancels it before it reaches the barrel. The sight sits dead steady even on a moving or winded shooter." },

  // ---- Feeds: reload -------------------------------------------------------
  { name: "Flared Magazine Well", quality: 0, accuracyBonus: 0, reloadApBonus: -1, effect: "A bevelled, oversized well that funnels a fresh magazine straight home even with cold hands or in the dark." },
  { name: "Speed-Loader Clip", quality: 1, accuracyBonus: 0, reloadApBonus: -2, effect: "A pre-indexed feed clip that presents a full row of slugs already lined up with their chambers, so a reload is one firm push." },
  { name: "Twin Feed Ramp", quality: 2, accuracyBonus: 0, reloadApBonus: -3, effect: "A split loading ramp that chambers slugs from both sides of the magazine at once, halving the strokes a full reload takes." },
  { name: "Autoloader Assembly", quality: 3, accuracyBonus: 1, reloadApBonus: -3, effect: "A spring-fed autoloader that walks the next slugs into place the instant the breech clears, cutting a reload down to releasing the catch." },
  { name: "Hyperfeed Autoloader", quality: 4, accuracyBonus: 1, reloadApBonus: -4, effect: "A servo-driven feed that strips, seats and locks a whole magazine in one motion. A reload is over before the shooter has finished the thought." },

  // ---- Handling: accuracy and reload together ------------------------------
  { name: "Recoil Compensator", quality: 1, accuracyBonus: 1, reloadApBonus: -1, effect: "A ported muzzle brake that vents propellant gas to push back against barrel climb, so the weapon stays flatter and settles faster." },
  { name: "Vented Handguard", quality: 2, accuracyBonus: 1, reloadApBonus: -2, effect: "A skeletonised guard that sheds heat and grams, keeping the nose light to control and quick to bring around for a reload." },
  { name: "Counterbalanced Bolt Carrier", quality: 3, accuracyBonus: 2, reloadApBonus: -2, effect: "A mass-tuned bolt carrier that runs flat and true. The sight settles faster after a shot and the action returns to battery already lined up for the next slug." },
  { name: "Featherweight Housing", quality: 4, accuracyBonus: 3, reloadApBonus: -2, effect: "A moulded polymer receiver shell that strips a real fraction of the weapon's mass without weakening the action. Holding aim, recovering from recoil and reloading all come easier." },

  // ---- Velocity: projectile speed, paid for with a heavier reload ----------
  { name: "Rifled Choke Insert", quality: 0, accuracyBonus: 0, reloadApBonus: 0, speedBonus: 8, effect: "A tightened muzzle insert that squeezes a little extra velocity out of every shot." },
  { name: "Extended Barrel", quality: 1, accuracyBonus: 0, reloadApBonus: 1, speedBonus: 28, effect: "A longer bored barrel that keeps the slug building speed for longer before it leaves the muzzle. The extra length makes the weapon slower to bring back on line for a fresh load." },
  { name: "Fluted Heavy Barrel", quality: 2, accuracyBonus: 0, reloadApBonus: 1, speedBonus: 55, effect: "A thick fluted barrel, stiff and cool, that launches slugs at a serious clip. Heavy to lever back down and reload under pressure." },
  { name: "Accelerator Coil Barrel", quality: 3, accuracyBonus: 0, reloadApBonus: 1, speedBonus: 80, effect: "A barrel wrapped in charged coils that drags each slug up to a speed no powder charge could manage alone. The coils need a moment to recycle between loads." },
  { name: "Mass-Driver Rail", quality: 4, accuracyBonus: 0, reloadApBonus: 2, speedBonus: 105, effect: "A magnetic launch rail bolted along the weapon, throwing slugs at a speed that turns even a slow siege weapon into a bolt of lightning. Powering it back up between loads is a chore." },

  // ---- Utility -------------------------------------------------------------
  { name: "Snub Handling Package", quality: 1, accuracyBonus: -1, reloadApBonus: -2, speedBonus: -8, effect: "A short heavy barrel and cut-down grip built for speed of handling in a close scrum -- fast to swing and fast to feed. Past a few paces the stubby bore throws slugs wide and slow." },
  { name: "Range Finder", quality: 1, accuracyBonus: 0, reloadApBonus: 0, grantsRangeFinder: true, effect: "A laser rangefinder clipped to the rail that reads the distance to whatever the barrel is pointed at and projects it into the shooter's eyeline, so they always know how far this weapon can reach before committing to the shot." },
  { name: "Twin Link Coupler", quality: 3, accuracyBonus: 0, reloadApBonus: 1, grantsDualShot: true, effect: "A paired feed rail and synchronised firing cam that lets the weapon chamber and discharge two slugs in one pull, fusing their energies into a single bolt. Both slugs must be fully bonded to the slinger, and their elements combine into something new." },
];

// Idempotent per name -- seeds the full blaster mod catalog on a fresh
// install and back-fills any entry a later release adds. A name a DM has
// deleted comes back on the next boot. Mirrors seedDefaultMechaModTemplates.
async function seedDefaultBlasterModTemplates() {
  for (const m of DEFAULT_BLASTER_MOD_TEMPLATES) {
    await pool.query(
      `INSERT INTO mod_templates (name, effect, accuracy_bonus, reload_ap_bonus, grants_dual_shot, grants_range_finder, speed_bonus, quality)
       SELECT $1, $2, $3, $4, $5, $6, $7, $8
       WHERE NOT EXISTS (SELECT 1 FROM mod_templates WHERE name = $1)`,
      [m.name, m.effect, m.accuracyBonus, m.reloadApBonus, Boolean(m.grantsDualShot), Boolean(m.grantsRangeFinder), m.speedBonus || 0, m.quality ?? 0]
    );
  }
}

// The starter equipment catalog (Market / "assign" shortcut): three melee weapons, shields, ammo belts
// and armor. Numbers are the benchmark set from scripts/combat-sim; prices stay derived
// (marketRules.js defaultEquipmentPrice) because base_price is left null.
const DEFAULT_EQUIPMENT_TEMPLATES = [
  { kind: "melee", name: "Rapier", damage: 4, accuracy: 3, apCost: 1, reach: 80, meleeType: "pierce" },
  { kind: "melee", name: "Longsword", damage: 6, accuracy: 1, apCost: 2, reach: 80, meleeType: "slash" },
  { kind: "melee", name: "Mace", damage: 6, accuracy: 0, apCost: 3, reach: 80, meleeType: "bludgeon" },
  { kind: "shield", name: "Buckler", absorb: 10 },
  { kind: "shield", name: "Round Shield", absorb: 20 },
  { kind: "shield", name: "Kite Shield", absorb: 30 },
  { kind: "shield", name: "Tower Shield", absorb: 50 },
  { kind: "ammo_belt", name: "Ammo Belt (+2)", extraSlots: 2 },
  { kind: "ammo_belt", name: "Ammo Belt (+4)", extraSlots: 4 },
  { kind: "armor", name: "Leather Armor", gritBonus: 8 },
  { kind: "armor", name: "Chain Armor", gritBonus: 15 },
  { kind: "armor", name: "Plate Armor", gritBonus: 25 },
];

// Idempotent per kind + name -- seeds the catalog on a fresh install and back-fills anything a
// later release adds; never touches a row a DM has edited. A deleted entry comes back on the
// next boot, same as the blaster mod catalog.
async function seedDefaultEquipmentTemplates() {
  for (const t of DEFAULT_EQUIPMENT_TEMPLATES) {
    await pool.query(
      `INSERT INTO equipment_templates (kind, name, damage, accuracy, ap_cost, reach, extra_slots, melee_type, absorb, grit_bonus)
       SELECT $1, $2, $3, $4, $5, $6, $7, $8, $9, $10
       WHERE NOT EXISTS (SELECT 1 FROM equipment_templates WHERE kind = $1 AND name = $2)`,
      [t.kind, t.name, t.damage ?? 0, t.accuracy ?? 0, t.apCost ?? 2, t.reach ?? 80, t.extraSlots ?? 0, t.meleeType ?? "slash", t.absorb ?? 0, t.gritBonus ?? 0]
    );
  }
}

// Starter blaster catalog: one template per base type per quality tier (8 types
// x 5 tiers), named "<Quality> <Type>" and carrying that base type's stock stats
// from BASE_TYPES. Quality's accuracy bonus and fail rate come from the tier
// itself (QUALITY_TIERS), and the Market price scales with it, so the templates
// only need the tier number.
//
// Idempotent per name -- seeds the full set on a fresh install and back-fills
// anything a later release adds; never touches a row a DM has edited. A deleted
// entry comes back on the next boot, same as the other house catalogs.
async function seedDefaultBlasterTemplates() {
  for (const baseType of BASE_TYPE_KEYS) {
    const base = BASE_TYPES[baseType];
    for (const q of QUALITY_TIERS) {
      await pool.query(
        `INSERT INTO blaster_templates (name, base_type, accuracy, reload_ap_cost, range, speed, mod_slots, magazine_size, quality)
         SELECT $1::text, $2, $3, $4, $5, $6, $7, $8, $9
         WHERE NOT EXISTS (SELECT 1 FROM blaster_templates WHERE name = $1::text)`,
        [`${q.label} ${baseType}`, baseType, base.accuracy, base.reloadApCost, base.range, base.speed, base.modSlots, base.magazineSize, q.tier]
      );
    }
  }
}

export async function initSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'Player',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);

  await pool.query(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'approved';
  `);
  await pool.query(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT false;
  `);

  // Per-user display/audio preferences -- theme swaps the app's red accent
  // for another hue (black/gold stay constant, see index.css's [data-theme]
  // blocks); sound_volume (0-1) scales the combat shoot sound. Both persist
  // across sign-ins but never gate access, so they're plain user columns
  // rather than their own table.
  await pool.query(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS theme TEXT NOT NULL DEFAULT 'burgundy';
  `);
  await pool.query(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS sound_volume REAL NOT NULL DEFAULT 0.5;
  `);

  // Voice chat preferences -- voice_input_mode picks how the mic activates
  // (always-live vs. push-to-talk, chosen in Settings.jsx); voice_peer_volumes
  // is a { [otherUserId]: 0-1 } mixer map so a "how loud I hear them" slider
  // in VoicePanel.jsx survives across sessions, same JSONB-map shape as
  // status_effects/data elsewhere in this schema.
  await pool.query(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS voice_input_mode TEXT NOT NULL DEFAULT 'live';
  `);
  await pool.query(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS voice_peer_volumes JSONB NOT NULL DEFAULT '{}';
  `);
  // voice_cue_volume (0-1) scales the Join/Leave chimes every client in a
  // call hears when someone enters or leaves it -- its own slider in
  // Settings.jsx, independent of sound_volume (the combat shoot sound).
  await pool.query(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS voice_cue_volume REAL NOT NULL DEFAULT 0.5;
  `);
  // voice_noise_cancel -- run the outgoing mic through RNNoise (a small
  // neural noise suppressor, client/src/micPipeline.js) before it reaches the
  // call. Off by default; the browser's lighter built-in suppression covers
  // the off state.
  await pool.query(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS voice_noise_cancel BOOLEAN NOT NULL DEFAULT false;
  `);
  // master_volume (0-1) is a convenience control only -- moving it writes
  // its value into every individual sound level at once (sound_volume,
  // voice_cue_volume, every combat_sfx_volumes entry). It never scales
  // playback itself, so once the individual sliders are nudged apart from it
  // they simply differ. Stored so the slider remembers where it was left.
  await pool.query(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS master_volume REAL NOT NULL DEFAULT 0.5;
  `);
  // combat_sfx_volumes -- a { fail|miss|hit|break|hazard: 0-1 } map, one
  // level per non-launch combat sound (see CombatMap.jsx's COMBAT_SFX). A
  // sparse map: a missing key means "use the 0.5 default", so a new sound
  // needs no migration here. Same JSONB-map shape as voice_peer_volumes.
  await pool.query(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS combat_sfx_volumes JSONB NOT NULL DEFAULT '{}';
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS characters (
      id SERIAL PRIMARY KEY,
      user_id INTEGER UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      age INTEGER,
      portrait TEXT,
      stats JSONB NOT NULL,
      proficiencies JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS campaign_settings (
      id INTEGER PRIMARY KEY DEFAULT 1,
      slugterra_revealed BOOLEAN NOT NULL DEFAULT false,
      CONSTRAINT single_row CHECK (id = 1)
    );
  `);
  await pool.query(`
    INSERT INTO campaign_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
  `);
  // The DM's "Hide Slugterra" switch: while true the whole Slugterra side of the
  // app is veiled for everyone, even players who have a character. Stored (not
  // in memory) so it survives a server restart.
  await pool.query(`
    ALTER TABLE campaign_settings ADD COLUMN IF NOT EXISTS slugterra_hidden BOOLEAN NOT NULL DEFAULT false;
  `);

  // The party's current planet for the dashboard Slug Hunt panel -- a flat
  // world index (see slugHuntOdds.json). A fresh campaign starts on The
  // Threshold (16, the last world); every other world stays unknown until
  // visited. The DM sets it from the panel's dropdown; players see it and hunt on it.
  await pool.query(`
    ALTER TABLE campaign_settings ADD COLUMN IF NOT EXISTS slug_hunt_area INTEGER NOT NULL DEFAULT 16;
  `);

  // The party's ship(s). One row per vessel the party has flown -- the DM
  // swaps/upgrades ships over the campaign and the old ones stay listed.
  // `image` is a downscaled data URL (same treatment as encounters.map_image);
  // `compartments` is [{id, label, description, status, xPct, yPct}] -- the
  // clickable nodes the DM drops on the deck-plan image. See routes/ships.js.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ships (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL DEFAULT 'The Ship',
      image TEXT,
      compartments JSONB NOT NULL DEFAULT '[]',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
  await pool.query(`
    ALTER TABLE campaign_settings ADD COLUMN IF NOT EXISTS active_ship_id INTEGER REFERENCES ships(id) ON DELETE SET NULL;
  `);

  // Ship stats. `speed` is distance units covered per day of travel (a
  // compartment's speed bonus stacks on top while it is online);
  // `compartment_slots` caps how many compartment pins the deck plan can hold.
  // Compartments themselves also carry templateKey / tier / upgradingTo / speedBonus / buildDays /
  // progressDays / engineers inside the `compartments` JSON -- see shipRules.js.
  await pool.query(`
    ALTER TABLE ships ADD COLUMN IF NOT EXISTS speed INTEGER NOT NULL DEFAULT 5;
    ALTER TABLE ships ADD COLUMN IF NOT EXISTS compartment_slots INTEGER NOT NULL DEFAULT 12;
  `);

  // Reusable compartments the DM has designed, alongside the built-in ones in
  // shipRules.js. A compartment copies these fields when it is built, so
  // deleting a template never changes a ship.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS compartment_templates (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      build_days INTEGER NOT NULL DEFAULT 3,
      speed_bonus INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);

  // The party's shared ship stores: the supplies compartments are built and
  // upgraded from, one counter per grade (see SUPPLY_GRADES in shipRules.js).
  // Players buy them from a market listing the DM posts; the DM can also set them.
  await pool.query(`
    ALTER TABLE campaign_settings ADD COLUMN IF NOT EXISTS ship_parts INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE campaign_settings ADD COLUMN IF NOT EXISTS ship_components INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE campaign_settings ADD COLUMN IF NOT EXISTS ship_cores INTEGER NOT NULL DEFAULT 0;
  `);

  // The campaign calendar and the party's voyage. A long rest is one day: it
  // bumps `campaign_day`, counts `days_left` down while `traveling`, and moves
  // compartment builds along (see travelService.js advanceDay). At most one
  // destination proposal is open at a time, with a yes/no vote per player.
  await pool.query(`
    ALTER TABLE campaign_settings ADD COLUMN IF NOT EXISTS campaign_day INTEGER NOT NULL DEFAULT 1;
    CREATE TABLE IF NOT EXISTS travel_state (
      id INTEGER PRIMARY KEY DEFAULT 1,
      traveling BOOLEAN NOT NULL DEFAULT false,
      origin INTEGER,
      destination INTEGER,
      days_total INTEGER NOT NULL DEFAULT 0,
      days_left INTEGER NOT NULL DEFAULT 0,
      proposal_area INTEGER,
      proposer_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      CONSTRAINT travel_single_row CHECK (id = 1)
    );
    INSERT INTO travel_state (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
    CREATE TABLE IF NOT EXISTS travel_votes (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      vote BOOLEAN NOT NULL
    );
  `);

  // The Veylan Drive model (shipRules.js SHIP_CLASSES, travelPhysics.js): a ship
  // has a class and its own sustained proper acceleration (g) and speed cap (c),
  // replacing the old units-per-day `speed` (left in place, no longer read).
  // The Traveler is the experimental/elite class; any other existing ship starts
  // as a civilian transport. Custom compartments add acceleration in g.
  // `gate_status` is the DM's per-system gate state ({ threxa: { operational,
  // authorized } }, missing = open); `travel_state.route` is the planned voyage
  // (legs and times) from routePlanner.js.
  await pool.query(`
    ALTER TABLE ships ADD COLUMN IF NOT EXISTS ship_class TEXT;
    ALTER TABLE ships ADD COLUMN IF NOT EXISTS accel_g REAL;
    ALTER TABLE ships ADD COLUMN IF NOT EXISTS max_speed_c REAL;
    UPDATE ships SET ship_class = CASE WHEN name = 'The Traveler' THEN 'experimental_elite' ELSE 'civilian_transport' END
      WHERE ship_class IS NULL;
    UPDATE ships SET accel_g = CASE WHEN ship_class = 'experimental_elite' THEN 1.0 ELSE 0.1 END WHERE accel_g IS NULL;
    UPDATE ships SET max_speed_c = CASE WHEN ship_class = 'experimental_elite' THEN 0.95 ELSE 0.75 END WHERE max_speed_c IS NULL;
    ALTER TABLE compartment_templates ADD COLUMN IF NOT EXISTS accel_bonus_g REAL NOT NULL DEFAULT 0;
    ALTER TABLE campaign_settings ADD COLUMN IF NOT EXISTS gate_status JSONB NOT NULL DEFAULT '{}';
    ALTER TABLE travel_state ADD COLUMN IF NOT EXISTS route JSONB;
  `);

  // Set once the starting ship has been seeded (or skipped because ships
  // already existed), so it is never re-created. See seedDefaultShip.js.
  await pool.query(`
    ALTER TABLE campaign_settings ADD COLUMN IF NOT EXISTS default_ship_seeded BOOLEAN NOT NULL DEFAULT false;
  `);

  // Worlds the party has set foot on. The nav console shows ??? for the name's
  // survey data (details, picture, climate) until a world is in here: landing
  // adds it, the world the party is on always counts, and the DM can reveal or
  // hide one by hand. See travelService.js.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS visited_worlds (
      area INTEGER PRIMARY KEY,
      first_day INTEGER NOT NULL DEFAULT 1,
      visited_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);

  // A player's "Try Hunt" tally for this rest: `attempts` used so far (their
  // Nature skill sets how many a rest allows, see huntRules.js) and `found`,
  // set by a successful roll -- one find ends the day's hunting. A row clears
  // on the next Long Rest (characters.js clears the whole table).
  await pool.query(`
    CREATE TABLE IF NOT EXISTS slug_hunt_locks (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      locked_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    ALTER TABLE slug_hunt_locks ADD COLUMN IF NOT EXISTS attempts INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE slug_hunt_locks ADD COLUMN IF NOT EXISTS found BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE slug_hunt_locks ADD COLUMN IF NOT EXISTS finds INTEGER NOT NULL DEFAULT 0;
  `);

  // Consecutive slug-hunt misses per player, tracked across rests (unlike
  // slug_hunt_locks, "Heal All" does NOT clear this) -- a pity counter so a
  // run of bad luck doesn't compound forever. See routes/slugHunt.js.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS slug_hunt_streaks (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      misses INTEGER NOT NULL DEFAULT 0
    );
  `);

  await pool.query(`
    ALTER TABLE characters ADD COLUMN IF NOT EXISTS knockout_pips JSONB NOT NULL DEFAULT '[false,false,false]';
  `);

  await pool.query(`
    ALTER TABLE characters ADD COLUMN IF NOT EXISTS current_grit INTEGER;
  `);
  await backfillCurrentGrit();

  // Fame/Heat: campaign-long reputation, never reset by a rest (see
  // heal-all in routes/characters.js, which deliberately leaves both alone).
  // Fame is earned automatically from combat (routes/combat.js's grantFame)
  // or adjusted by the DM; Heat mirrors every Fame increase 1:1 and can only
  // be lowered by a separate, explicit DM action.
  await pool.query(`
    ALTER TABLE characters ADD COLUMN IF NOT EXISTS fame INTEGER NOT NULL DEFAULT 0;
  `);
  await pool.query(`
    ALTER TABLE characters ADD COLUMN IF NOT EXISTS heat INTEGER NOT NULL DEFAULT 0;
  `);

  // Fate Ledger counters (routes/fate.js). Plain DM-set tallies, no rules
  // hang off them yet. Floored at 0.
  await pool.query(`
    ALTER TABLE characters ADD COLUMN IF NOT EXISTS wish INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE characters ADD COLUMN IF NOT EXISTS anti_wish INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE characters ADD COLUMN IF NOT EXISTS inspiration INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE characters ADD COLUMN IF NOT EXISTS discouragement INTEGER NOT NULL DEFAULT 0;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS slug_templates (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      protoform_image TEXT,
      velocity_image TEXT,
      clash_power INTEGER NOT NULL,
      ap_cost INTEGER NOT NULL,
      max_energy_pips INTEGER NOT NULL,
      loyalty_tier INTEGER NOT NULL DEFAULT 0,
      velocity_ability TEXT,
      protoform_utility TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
  await pool.query(`
    ALTER TABLE slug_templates ADD COLUMN IF NOT EXISTS clash_defense INTEGER NOT NULL DEFAULT 5;
  `);
  // 1 (commonest) .. 10 (rarest), from docs/Slugs - OG Slugs.csv's "Rarity"
  // column. Nullable: NULL means "unset" and the grunt-loadout roll
  // (routes/combat.js) treats it as mid-rarity. Backfilled for the OG roster
  // by backfillSlugTemplateRarity() in seedDefaultSlugs.js.
  await pool.query(`
    ALTER TABLE slug_templates ADD COLUMN IF NOT EXISTS rarity INTEGER;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS slugs (
      id SERIAL PRIMARY KEY,
      template_id INTEGER REFERENCES slug_templates(id) ON DELETE SET NULL,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      protoform_image TEXT,
      velocity_image TEXT,
      clash_power INTEGER NOT NULL,
      ap_cost INTEGER NOT NULL,
      max_energy_pips INTEGER NOT NULL,
      energy_pips JSONB NOT NULL,
      loyalty_tier INTEGER NOT NULL DEFAULT 0,
      velocity_ability TEXT,
      protoform_utility TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
  await pool.query(`
    ALTER TABLE slugs ADD COLUMN IF NOT EXISTS clash_defense INTEGER NOT NULL DEFAULT 5;
  `);

  await pool.query(`
    ALTER TABLE slug_templates ADD COLUMN IF NOT EXISTS breaks_walls BOOLEAN NOT NULL DEFAULT false;
  `);
  await pool.query(`
    ALTER TABLE slug_templates ADD COLUMN IF NOT EXISTS causes_knockback BOOLEAN NOT NULL DEFAULT false;
  `);
  await pool.query(`
    ALTER TABLE slugs ADD COLUMN IF NOT EXISTS breaks_walls BOOLEAN NOT NULL DEFAULT false;
  `);
  await pool.query(`
    ALTER TABLE slugs ADD COLUMN IF NOT EXISTS causes_knockback BOOLEAN NOT NULL DEFAULT false;
  `);

  // Terrain-shaping flags -- see docs/Slugs - OG Slugs.csv's "Wall Maker"/
  // "Bridge Maker" columns. Gate the Break Wall/Make Wall/Build Bridge Shoot
  // Slug actions (same DM-authored, per-slug metadata pattern as
  // breaks_walls/causes_knockback) -- see routes/combat.js.
  await pool.query(`
    ALTER TABLE slug_templates ADD COLUMN IF NOT EXISTS wall_maker BOOLEAN NOT NULL DEFAULT false;
  `);
  await pool.query(`
    ALTER TABLE slug_templates ADD COLUMN IF NOT EXISTS bridge_maker BOOLEAN NOT NULL DEFAULT false;
  `);
  await pool.query(`
    ALTER TABLE slugs ADD COLUMN IF NOT EXISTS wall_maker BOOLEAN NOT NULL DEFAULT false;
  `);
  await pool.query(`
    ALTER TABLE slugs ADD COLUMN IF NOT EXISTS bridge_maker BOOLEAN NOT NULL DEFAULT false;
  `);

  // On a hit, also splashes every other nearby combatant at full effect --
  // see AOE_RADIUS/findAoeTargets in routes/combat.js.
  await pool.query(`
    ALTER TABLE slug_templates ADD COLUMN IF NOT EXISTS aoe_blast BOOLEAN NOT NULL DEFAULT false;
  `);
  await pool.query(`
    ALTER TABLE slugs ADD COLUMN IF NOT EXISTS aoe_blast BOOLEAN NOT NULL DEFAULT false;
  `);

  // Leaves a damaging patch of terrain wherever an Attack shot lands -- see
  // HAZARD_RADIUS/applyHazardEffect in routes/combat.js.
  await pool.query(`
    ALTER TABLE slug_templates ADD COLUMN IF NOT EXISTS hazard_maker BOOLEAN NOT NULL DEFAULT false;
  `);
  await pool.query(`
    ALTER TABLE slugs ADD COLUMN IF NOT EXISTS hazard_maker BOOLEAN NOT NULL DEFAULT false;
  `);

  // "Opt a type without this trait by default into it" flags, same pattern
  // as causes_knockback -- see docs/Slugs - OG Slugs.csv's "Causes Blind"/
  // "Causes Snare"/"Causes Shock"/"Causes Jam" columns and dealHit/
  // resolveNormalHit/advanceTurn in routes/combat.js.
  await pool.query(`
    ALTER TABLE slug_templates ADD COLUMN IF NOT EXISTS causes_blind BOOLEAN NOT NULL DEFAULT false;
  `);
  await pool.query(`
    ALTER TABLE slugs ADD COLUMN IF NOT EXISTS causes_blind BOOLEAN NOT NULL DEFAULT false;
  `);
  await pool.query(`
    ALTER TABLE slug_templates ADD COLUMN IF NOT EXISTS causes_snare BOOLEAN NOT NULL DEFAULT false;
  `);
  await pool.query(`
    ALTER TABLE slugs ADD COLUMN IF NOT EXISTS causes_snare BOOLEAN NOT NULL DEFAULT false;
  `);
  // Shock is its own status (distinct from Psychic's "stunned" -1 AP) --
  // a shocked combatant's entire next turn is skipped, see advanceTurn.
  await pool.query(`
    ALTER TABLE slug_templates ADD COLUMN IF NOT EXISTS causes_shock BOOLEAN NOT NULL DEFAULT false;
  `);
  await pool.query(`
    ALTER TABLE slugs ADD COLUMN IF NOT EXISTS causes_shock BOOLEAN NOT NULL DEFAULT false;
  `);
  // Forces the target's *next* Shoot Slug attempt to misfire (reuses the
  // existing quality-tier jam outcome) -- triggers on a landed hit or an
  // ordinary miss, never on the attacker's own misfire (the shot never left
  // the barrel) and never on an out-of-range shot (it never reached them).
  await pool.query(`
    ALTER TABLE slug_templates ADD COLUMN IF NOT EXISTS causes_jam BOOLEAN NOT NULL DEFAULT false;
  `);
  await pool.query(`
    ALTER TABLE slugs ADD COLUMN IF NOT EXISTS causes_jam BOOLEAN NOT NULL DEFAULT false;
  `);
  // Blocks the Shoot Slug action entirely (see /actions/shoot) for the
  // target's next turn -- unlike causes_jam's single guaranteed misfire,
  // this is a turn-counted status (DISARM_DURATION_TURNS) that can also be
  // kept up indefinitely by Cynosure's disarm_zone field. Triggers on a
  // landed hit or an ordinary miss, same rule as causes_jam.
  await pool.query(`
    ALTER TABLE slug_templates ADD COLUMN IF NOT EXISTS causes_disarm BOOLEAN NOT NULL DEFAULT false;
  `);
  await pool.query(`
    ALTER TABLE slugs ADD COLUMN IF NOT EXISTS causes_disarm BOOLEAN NOT NULL DEFAULT false;
  `);

  // Bespoke one-off Velocity Abilities -- one dedicated flag each, same
  // per-slug-metadata convention as every column above. See
  // combatRules.js's "Bespoke unique-slug mechanics" section and
  // routes/combat.js for what each actually does.
  const bespokeFlags = [
    "pierces_walls", // Bladier -- Attack breaks through the first wall in its path instead of being blocked
    "causes_chain", // Speedstinger -- generalizes Electricity's chain arc to any type
    "ricochets", // Speedstinger -- once the shot connects it caroms 4 more times to the nearest other combatant, each an independent counter-clash
    "ultra_fast", // Zeus -- shrinks the counter window (and bolt flight time) way down
    "causes_invisible", // Thugglet -- self-targeted, hides the token from other players for 1 turn
    "causes_fear", // Frightgeist -- target's whole next turn is spent fleeing away from the shooter
    "causes_confusion", // Fandango -- target's own next shots have a flat chance of firing a full 180 off
    "trail_wall", // Emberblade / Flaringo -- leaves a wall of fire along the shot's own path
    "clash_tripled", // Emberblade -- triples this slug's own power/defense specifically while it's in a clash
    "cone_blast", // Thornlash -- travels to its target, then a cone of spikes fans out beyond the impact point at reduced power
    "spawns_pods", // Pressure Tick -- scatters 3 permanent, independently-timed steam pods that periodically fire a damaging line
    "mirage_decoy", // Mirage Coil -- self-targeted, spawns 2 decoys that mimic the owner until hit
    "star_wall", // Regulator -- forms a 5-point damaging wall burst on impact, then the segments persist as normal walls
    "anchor_zone", // Anchorage -- creates a zone that suppresses knockback and wall-breaking for anyone/anything inside it
    "voids_fire_clash", // Caligo -- any clash against a Fire-type slug, either side, cancels instantly with no damage to either slug
    "clears_fire_terrain", // Caligo -- on landing, snuffs out any Fire-origin wall/bridge/hazard within HAZARD_RADIUS; otherwise leaves its own steam hazard patch instead
    "disarm_zone", // Cynosure -- on landing, leaves a lingering electromagnetic field that keeps anyone standing in it (and for a turn after they leave) disarmed
    "mind_scramble", // Perplexus -- replaces Psychic's baseline stun with a chosen/rolled effect: 3 debuffs fired at someone else, 2 buffs fired at yourself
    "swaps_position", // Tesser -- on a landed hit, the shooter and the target slinger instantly trade map positions
    "friction_shift", // Psi -- on a landed hit, chosen/rolled between rooting the target in place (harsh friction) or a personal ice-slip risk on their next Moves (slippery)
    "crosswind_zone", // Lentus -- on landing, leaves a lingering hazard that randomly bends the course of any shot (anyone's) passing through it
    "skips_reload", // Lentus -- self-chambers immediately on returning from cooldown once its loyalty tier is Friendly or higher, no manual Reload needed
    "emotion_surge", // Eunoa -- self-shot stacks keenVision + enhancedReaction, other-shot stacks confused + blinded
    "uncounterable", // Meduslug -- never offers the target a counter at all, the shot always resolves as a plain accuracy roll
    "damage_tripled", // Meduslug -- unconditional x3 damage (unlike Emberblade's clash-only clash_tripled)
    "static_mark", // Arcling -- tags whoever it hits as `marked`, and splashes 25% of any hit this slug lands onto every other marked combatant, global
    "tempo_aura", // Fandango -- while loaded, all its owner's slugs cool down in 2 turns instead of 3 and carry 50% more max energy pips (cap 16)
    "power_surge", // Fandango -- once shot, every other shot its owner fires that turn has its power doubled, after all other modifiers
    "heal_over_time", // Healing-over-time: a hit leaves a `regen` status that heals the target at the start of each of their next few turns
    "grapple", // Arachnet -- Attack pulls the target slinger toward the shooter; the Grapple action pulls the shooter to a wall/bridge instead
    "causes_stun", // Bubbaleone, Jellyish, Gazzer, Flatulorhinkus, Neotox -- the hit target is stunned (Psychic's -1 AP next turn) regardless of element
    "stalls_slugs", // Pieper -- every slug the hit target owns goes on cooldown (or its cooldown grows by a turn if it already is)
    "amplifies_partner", // Enigmo -- in a dual shot, the OTHER slug's power is tripled
    "pulls_metal", // Slicksilver -- on landing, Metal-made walls/bridges nearby shift slightly toward the impact point
    "phases_walls", // Graspvine -- burrows under walls like Dark's phase trait, whatever the slug's own element
    "mirrors_clash", // Mimkey -- as a counter, transforms into the opposing slug so the two always cancel out (a guaranteed bounce)
    "surrounds_target", // Pentalux -- visual only: on a hit the bolt splits into five that circle the target and strike from five directions (like a style shot, but five bolts)
    "ambush_tripled", // Gloomstalk -- triples this slug's damage whenever its shooter is invisible when it hits
    "summons_plant", // Necrobloom -- the Summon a Plant action plants a 50-Grit carnivorous bloom that bites enemies who walk up to it
    "causes_burn", // Novaflare -- sets the target on fire (Fire's burn status) whatever the slug's own element
    "massive_aoe", // Novaflare -- with aoe_blast, the blast is twice the normal radius
    "summons_ghost", // Phantasmo -- on a hit, a ghost manifests next to the target (a 50-Grit stationary haunter, like a carnivorous bloom)
    "potent_poison", // Plaguebell -- every poisoning hit (and its hazard patch) adds twice the poison stacks, so the poison is twice as effective
    "causes_bleed", // Madicus -- a hit leaves a bleeding status: 10% of the target's max Grit per turn for 3 turns
    "life_drain", // Duskfang -- a vampiric hit heals its own shooter by this slug's flat clash_power, same moment the damage lands
    "adaptive_strain", // Helixel -- each hit on the same enemy makes this shooter's next hit on them land 25% harder (max 4 hits' worth); the bolt is drawn as a twisting DNA double helix
    "pounce_strike", // Trackjaw -- visual only: the bolt stalks along its path as a faint ghost, then lunges into view as a streak and claws the target on a hit
    "time_skip", // Chronix -- visual only: shortly after transforming the bolt vanishes for everyone, then reappears in a burst of light right in front of the target and finishes the flight (pair with Uncounterable)
    "lightning_strike", // Zeus -- visual only: the bolt flies as a jagged, crackling lightning bolt with forks and arcs out on impact
    "dagger_throw", // Bladier -- visual only: when a wall is in its path, the dagger is shown being thrown and slicing a gap through it (pair with Pierces Walls; barred from dual shots)
    "fracture", // Vitrel -- fired at yourself it adds a Fracture stack (+power for all your slugs, +damage taken); fired at an enemy it spends them all for a much stronger shot
    "simmer", // Simmer -- builds Heat while chambered, spends it all when fired or countering, boils over if held; its owner handles colder weather
    "random_statuses", // Panaceon -- a hit applies 3 random distinct status effects: harmful ones (burn, fear, jam, blind...) at an enemy, helpful ones (regeneration, invisibility...) at an ally (3) or yourself (2); it attacks instead of healing
  ];
  for (const col of bespokeFlags) {
    await pool.query(`ALTER TABLE slug_templates ADD COLUMN IF NOT EXISTS ${col} BOOLEAN NOT NULL DEFAULT false;`);
    await pool.query(`ALTER TABLE slugs ADD COLUMN IF NOT EXISTS ${col} BOOLEAN NOT NULL DEFAULT false;`);
  }

  // The Slug Lab (routes/slugLab.js). `mods` records what has been fitted onto
  // a slug -- the change itself is written to the slug's own columns, so this is
  // only for counting mod slots and showing where each came from. Components are
  // what a dismantled slug left behind, held by its owner until fitted.
  await pool.query(`
    ALTER TABLE slugs ADD COLUMN IF NOT EXISTS mods JSONB NOT NULL DEFAULT '[]'::jsonb;
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS slug_components (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      value TEXT NOT NULL,
      source_name TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS blaster_templates (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      base_type TEXT NOT NULL,
      image TEXT,
      accuracy INTEGER NOT NULL,
      reload_ap_cost INTEGER NOT NULL,
      range INTEGER NOT NULL,
      speed INTEGER NOT NULL DEFAULT 88,
      mod_slots INTEGER NOT NULL,
      magazine_size INTEGER NOT NULL,
      quality INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS blasters (
      id SERIAL PRIMARY KEY,
      template_id INTEGER REFERENCES blaster_templates(id) ON DELETE SET NULL,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      base_type TEXT NOT NULL,
      image TEXT,
      accuracy INTEGER NOT NULL,
      reload_ap_cost INTEGER NOT NULL,
      range INTEGER NOT NULL,
      speed INTEGER NOT NULL DEFAULT 88,
      mod_slots INTEGER NOT NULL,
      magazine_size INTEGER NOT NULL,
      quality INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);

  await pool.query(`
    ALTER TABLE blasters ADD COLUMN IF NOT EXISTS equipped BOOLEAN NOT NULL DEFAULT false;
  `);
  await pool.query(`
    ALTER TABLE blasters ADD COLUMN IF NOT EXISTS equip_slot SMALLINT;
  `);
  // Projectile speed (map units/second) used to be derived from a weapon's
  // own range (see combatRules.js's shotEffectiveSpeed) -- now it's its own
  // explicit, DM-editable stat. Added nullable first so this backfill (keyed
  // on base_type, matching BASE_TYPES in itemRules.js) can tell an
  // unmigrated row from a DM's later real edit -- it only ever touches NULL
  // rows, so it's a no-op after the first run and never clobbers a
  // since-changed value.
  await pool.query(`ALTER TABLE blaster_templates ADD COLUMN IF NOT EXISTS speed INTEGER;`);
  await pool.query(`ALTER TABLE blasters ADD COLUMN IF NOT EXISTS speed INTEGER;`);
  const BASE_TYPE_SPEED_BACKFILL = `
    CASE base_type
      WHEN 'Pistol' THEN 88
      WHEN 'Revolver' THEN 113
      WHEN 'Repeater' THEN 138
      WHEN 'Bow' THEN 163
      WHEN 'Gatling' THEN 88
      WHEN 'Cannon' THEN 63
      WHEN 'Twin Slinger' THEN 63
      WHEN 'Sniper Rig' THEN 225
      ELSE 88
    END
  `;
  await pool.query(`UPDATE blaster_templates SET speed = ${BASE_TYPE_SPEED_BACKFILL} WHERE speed IS NULL;`);
  await pool.query(`UPDATE blasters SET speed = ${BASE_TYPE_SPEED_BACKFILL} WHERE speed IS NULL;`);
  await pool.query(`ALTER TABLE blaster_templates ALTER COLUMN speed SET NOT NULL;`);
  await pool.query(`ALTER TABLE blaster_templates ALTER COLUMN speed SET DEFAULT 88;`);
  await pool.query(`ALTER TABLE blasters ALTER COLUMN speed SET NOT NULL;`);
  await pool.query(`ALTER TABLE blasters ALTER COLUMN speed SET DEFAULT 88;`);

  await pool.query(`
    ALTER TABLE slugs ADD COLUMN IF NOT EXISTS equipped_blaster_id INTEGER REFERENCES blasters(id) ON DELETE SET NULL;
  `);
  await pool.query(`
    ALTER TABLE slugs ADD COLUMN IF NOT EXISTS magazine_slot INTEGER;
  `);

  // A fired slug is away in flight/recovering -- it can't be fired again
  // (as a shot or a counter) until it's counted down through this many of
  // its owner's own turns. See combatRules.js's SLUG_RETURN_TURNS.
  await pool.query(`
    ALTER TABLE slugs ADD COLUMN IF NOT EXISTS cooldown_turns_left INTEGER NOT NULL DEFAULT 0;
  `);

  // Once a fired slug's return-to-hand cooldown (above) counts all the way
  // down it's back in the shooter's hand but NOT chambered -- it sits out of
  // the weapon until the owner spends a Reload action (AP cost = the active
  // blaster's reload_ap_cost) to load it back in. `loaded` false + cooldown 0
  // is the "returned, not loaded" state the combat UI marks in vertigo.
  await pool.query(`
    ALTER TABLE slugs ADD COLUMN IF NOT EXISTS loaded BOOLEAN NOT NULL DEFAULT true;
  `);

  // DM-granted per slug instance: this slug may fire a Mega Morph shot (see
  // MEGA_MORPH_* in combatRules.js). Not a template flag -- it's earned by
  // the individual slug, so it never rides along when a template is cloned.
  await pool.query(`
    ALTER TABLE slugs ADD COLUMN IF NOT EXISTS mega_morph_allowed BOOLEAN NOT NULL DEFAULT false;
  `);

  // DM-set per slug instance: an injured slug can't sit in a blaster magazine
  // until the DM marks it healed again (see PATCH /api/slugs/:id/injured).
  await pool.query(`
    ALTER TABLE slugs ADD COLUMN IF NOT EXISTS injured BOOLEAN NOT NULL DEFAULT false;
  `);
  // Counter-clashes this slug has lost in the current fight (wiped at combat
  // start and end, and when injured/healed) -- drives counterInjuryChance.
  await pool.query(`
    ALTER TABLE slugs ADD COLUMN IF NOT EXISTS counter_losses INTEGER NOT NULL DEFAULT 0;
  `);
  // A player's own name for a slug once it is Friendly or better (see PATCH
  // /api/slugs/:id/nickname). Shown to its owner and in combat; the species
  // name above stays what the Slugpedia records.
  await pool.query(`
    ALTER TABLE slugs ADD COLUMN IF NOT EXISTS nickname TEXT;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS mod_templates (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      image TEXT,
      effect TEXT,
      accuracy_bonus INTEGER NOT NULL DEFAULT 0,
      reload_ap_bonus INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS mods (
      id SERIAL PRIMARY KEY,
      template_id INTEGER REFERENCES mod_templates(id) ON DELETE SET NULL,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      image TEXT,
      effect TEXT,
      accuracy_bonus INTEGER NOT NULL DEFAULT 0,
      reload_ap_bonus INTEGER NOT NULL DEFAULT 0,
      equipped_blaster_id INTEGER REFERENCES blasters(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);

  // A mod with this set lets the blaster it's equipped on fire dual shots (two
  // slugs as one fused bolt) -- Twin Slingers can always, see blasterCanDualShot.
  await pool.query(`ALTER TABLE mod_templates ADD COLUMN IF NOT EXISTS grants_dual_shot BOOLEAN NOT NULL DEFAULT false;`);
  await pool.query(`ALTER TABLE mods ADD COLUMN IF NOT EXISTS grants_dual_shot BOOLEAN NOT NULL DEFAULT false;`);

  // A mod with this set shows the range ring (see CombatPage.jsx's rangeRing)
  // while aiming with the blaster it's equipped on -- otherwise a shooter
  // has no on-map indicator of how far their shot can actually reach.
  await pool.query(`ALTER TABLE mod_templates ADD COLUMN IF NOT EXISTS grants_range_finder BOOLEAN NOT NULL DEFAULT false;`);
  await pool.query(`ALTER TABLE mods ADD COLUMN IF NOT EXISTS grants_range_finder BOOLEAN NOT NULL DEFAULT false;`);

  // Adds straight onto the equipped blaster's own speed stat (see
  // blasterEffectiveSpeed in routes/combat.js) -- a real, applied bonus, not
  // just a cosmetic display number. Nullable first, same reasoning as
  // blasters.speed above: the backfill (keyed by name, matching the
  // DEFAULT_BLASTER_MOD_TEMPLATES entries that got a speedBonus) only ever
  // touches NULL rows, so a DM's own later edit is never clobbered.
  await pool.query(`ALTER TABLE mod_templates ADD COLUMN IF NOT EXISTS speed_bonus INTEGER;`);
  await pool.query(`ALTER TABLE mods ADD COLUMN IF NOT EXISTS speed_bonus INTEGER;`);
  const NAMED_SPEED_BONUS_BACKFILL = `
    CASE name
      WHEN 'Extended Barrel' THEN 12
      WHEN 'Snub Handling Package' THEN -8
      ELSE 0
    END
  `;
  await pool.query(`UPDATE mod_templates SET speed_bonus = ${NAMED_SPEED_BONUS_BACKFILL} WHERE speed_bonus IS NULL;`);
  await pool.query(`UPDATE mods SET speed_bonus = ${NAMED_SPEED_BONUS_BACKFILL} WHERE speed_bonus IS NULL;`);
  await pool.query(`ALTER TABLE mod_templates ALTER COLUMN speed_bonus SET NOT NULL;`);
  await pool.query(`ALTER TABLE mod_templates ALTER COLUMN speed_bonus SET DEFAULT 0;`);
  await pool.query(`ALTER TABLE mods ALTER COLUMN speed_bonus SET NOT NULL;`);
  await pool.query(`ALTER TABLE mods ALTER COLUMN speed_bonus SET DEFAULT 0;`);

  // Mod quality tier (0 Crude .. 4 Legendary, same labels as blasters) -- a
  // label/colour that sorts the catalog; the stats themselves carry the power.
  await pool.query(`ALTER TABLE mod_templates ADD COLUMN IF NOT EXISTS quality INTEGER NOT NULL DEFAULT 0;`);
  await pool.query(`ALTER TABLE mods ADD COLUMN IF NOT EXISTS quality INTEGER NOT NULL DEFAULT 0;`);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS mecha_templates (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      frame_type TEXT NOT NULL,
      image TEXT,
      speed INTEGER NOT NULL,
      handling INTEGER NOT NULL,
      armor INTEGER NOT NULL,
      ramming_power INTEGER NOT NULL,
      passenger_capacity INTEGER NOT NULL,
      mod_slots INTEGER NOT NULL,
      tier INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS mechas (
      id SERIAL PRIMARY KEY,
      template_id INTEGER REFERENCES mecha_templates(id) ON DELETE SET NULL,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      frame_type TEXT NOT NULL,
      image TEXT,
      speed INTEGER NOT NULL,
      handling INTEGER NOT NULL,
      armor INTEGER NOT NULL,
      ramming_power INTEGER NOT NULL,
      passenger_capacity INTEGER NOT NULL,
      mod_slots INTEGER NOT NULL,
      tier INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);

  // Terrain-traversal flags -- whether this mecha can currently glide, cross
  // open water, or tunnel. No mecha can do any of these by default; a flag
  // flips true while a mod granting that mode is equipped (kept in sync by
  // routes/mechaMods.js's syncMechaModeFlags) and false again once it is
  // removed. `bike` mode stays a badge-only affair with no persistent flag.
  await pool.query(`ALTER TABLE mechas ADD COLUMN IF NOT EXISTS can_glide BOOLEAN NOT NULL DEFAULT false;`);
  await pool.query(`ALTER TABLE mechas ADD COLUMN IF NOT EXISTS can_aquatic BOOLEAN NOT NULL DEFAULT false;`);
  await pool.query(`ALTER TABLE mechas ADD COLUMN IF NOT EXISTS can_burrow BOOLEAN NOT NULL DEFAULT false;`);
  // (The self-heal backfill for these flags runs further down, once mecha_mods
  // exists and the seeded mods have been (re)equipped -- see below.)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS mecha_mod_templates (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      effect TEXT,
      speed_bonus INTEGER NOT NULL DEFAULT 0,
      handling_bonus INTEGER NOT NULL DEFAULT 0,
      armor_bonus INTEGER NOT NULL DEFAULT 0,
      ramming_bonus INTEGER NOT NULL DEFAULT 0,
      unlocks_mode TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS mecha_mods (
      id SERIAL PRIMARY KEY,
      template_id INTEGER REFERENCES mecha_mod_templates(id) ON DELETE SET NULL,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      effect TEXT,
      speed_bonus INTEGER NOT NULL DEFAULT 0,
      handling_bonus INTEGER NOT NULL DEFAULT 0,
      armor_bonus INTEGER NOT NULL DEFAULT 0,
      ramming_bonus INTEGER NOT NULL DEFAULT 0,
      unlocks_mode TEXT,
      equipped_mecha_id INTEGER REFERENCES mechas(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);

  // A speed multiplier applied to the mecha's speed after every flat bonus is
  // summed (see effectiveStats in mechaData.js). Default 1 = no effect; the
  // Bike Conversion Kit is the only seeded mod that sets it (to 2).
  await pool.query(`ALTER TABLE mecha_mod_templates ADD COLUMN IF NOT EXISTS speed_multiplier REAL NOT NULL DEFAULT 1;`);
  await pool.query(`ALTER TABLE mecha_mods ADD COLUMN IF NOT EXISTS speed_multiplier REAL NOT NULL DEFAULT 1;`);

  // ---- Market, pods and trading ------------------------------------------
  // Per-character purse of Credits.
  await pool.query(`ALTER TABLE characters ADD COLUMN IF NOT EXISTS credits INTEGER NOT NULL DEFAULT 0;`);

  // Slug Pods: the spare pods a character carries (one pod holds one slug in
  // a blaster's magazine). Nullable first so the backfill below can tell an
  // unmigrated row from a real count -- existing characters start with enough
  // to fill their largest blaster, same as the default for a new one.
  await pool.query(`ALTER TABLE characters ADD COLUMN IF NOT EXISTS pods INTEGER;`);
  await pool.query(`
    UPDATE characters c SET pods = GREATEST(6, COALESCE((SELECT MAX(b.magazine_size) FROM blasters b WHERE b.user_id = c.user_id), 0))
    WHERE c.pods IS NULL;
  `);
  await pool.query(`ALTER TABLE characters ALTER COLUMN pods SET NOT NULL;`);
  await pool.query(`ALTER TABLE characters ALTER COLUMN pods SET DEFAULT 6;`);
  // A misfire destroys the pod the fired slug was sitting in; the slug stays
  // unloaded until a Reload spends a spare pod on it (routes/combat.js).
  await pool.query(`ALTER TABLE slugs ADD COLUMN IF NOT EXISTS pod_broken BOOLEAN NOT NULL DEFAULT false;`);

  // ---- Upkeep: slug food and blaster durability (careRules.js) -------------
  // Slug Kibble and Repair Kits are carried supplies, like pods.
  await pool.query(`ALTER TABLE characters ADD COLUMN IF NOT EXISTS kibble INTEGER NOT NULL DEFAULT 0;`);
  await pool.query(`ALTER TABLE characters ADD COLUMN IF NOT EXISTS repair_kits INTEGER NOT NULL DEFAULT 0;`);
  // Spare parts for repairing and upgrading blasters (see careRules.js, REPAIR_PARTS).
  await pool.query(`ALTER TABLE characters ADD COLUMN IF NOT EXISTS weapon_parts INTEGER NOT NULL DEFAULT 0;`);
  await pool.query(`ALTER TABLE characters ADD COLUMN IF NOT EXISTS energy_cells INTEGER NOT NULL DEFAULT 0;`);
  await pool.query(`ALTER TABLE characters ADD COLUMN IF NOT EXISTS medpacks INTEGER NOT NULL DEFAULT 0;`);
  await pool.query(`ALTER TABLE characters ADD COLUMN IF NOT EXISTS revival_tonics INTEGER NOT NULL DEFAULT 0;`);
  // 0-100. A long rest drains it; an empty meter at rest time costs loyalty.
  await pool.query(`ALTER TABLE slugs ADD COLUMN IF NOT EXISTS food INTEGER NOT NULL DEFAULT 100;`);
  // 0-1: how far a slug is through its current loyalty tier. Every shot it
  // fires adds a sliver (see loyaltyRules.js). Not on slug_templates, so a
  // market purchase starts at 0.
  await pool.query(`ALTER TABLE slugs ADD COLUMN IF NOT EXISTS loyalty_progress REAL NOT NULL DEFAULT 0;`);
  // Percentage, worn down by every shot. It lives on the weapon row, so it
  // travels with the blaster through trades.
  await pool.query(`ALTER TABLE blasters ADD COLUMN IF NOT EXISTS durability DOUBLE PRECISION NOT NULL DEFAULT 100;`);

  // ---- Equipment: what the Secondary slot can hold besides a blaster --------
  // A player's slot 1 holds EITHER a second blaster OR one piece of equipment
  // (equipmentRules.js): a melee weapon (STR-based swing in combat) or an ammo
  // belt (extra magazine slots for the primary blaster). `equip_slot` mirrors
  // blasters.equip_slot, so at most one thing per player sits in a given slot.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS equipment (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      name TEXT NOT NULL,
      image TEXT,
      damage INTEGER NOT NULL DEFAULT 0,
      accuracy INTEGER NOT NULL DEFAULT 0,
      ap_cost INTEGER NOT NULL DEFAULT 2,
      reach INTEGER NOT NULL DEFAULT 80,
      extra_slots INTEGER NOT NULL DEFAULT 0,
      equip_slot SMALLINT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
  // Catalog entries for the Market and the DM's "assign" shortcut; buying one
  // clones it into an `equipment` row. base_price null = derived default
  // (marketRules.js defaultEquipmentPrice).
  await pool.query(`
    CREATE TABLE IF NOT EXISTS equipment_templates (
      id SERIAL PRIMARY KEY,
      kind TEXT NOT NULL,
      name TEXT NOT NULL,
      image TEXT,
      damage INTEGER NOT NULL DEFAULT 0,
      accuracy INTEGER NOT NULL DEFAULT 0,
      ap_cost INTEGER NOT NULL DEFAULT 2,
      reach INTEGER NOT NULL DEFAULT 80,
      extra_slots INTEGER NOT NULL DEFAULT 0,
      base_price INTEGER,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
  await pool.query(`ALTER TABLE equipment ADD COLUMN IF NOT EXISTS template_id INTEGER REFERENCES equipment_templates(id) ON DELETE SET NULL;`);
  // Melee weapons pick an on-hit effect (bludgeon/slash/pierce), shields a damage pool, armor a flat max-Grit bonus.
  for (const table of ["equipment", "equipment_templates"]) {
    await pool.query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS melee_type TEXT NOT NULL DEFAULT 'slash';`);
    await pool.query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS absorb INTEGER NOT NULL DEFAULT 0;`);
    await pool.query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS grit_bonus INTEGER NOT NULL DEFAULT 0;`);
  }
  // Flat max Grit from worn armor, kept in step by syncAmmoBelt (ammoBelt.js).
  await pool.query(`ALTER TABLE characters ADD COLUMN IF NOT EXISTS grit_bonus INTEGER NOT NULL DEFAULT 0;`);
  // The primary blaster's extra magazine slots from an equipped ammo belt,
  // kept in step by syncAmmoBelt (equipment.js). The blaster's own
  // magazine_size stays the DM-edited base value.
  await pool.query(`ALTER TABLE blasters ADD COLUMN IF NOT EXISTS magazine_bonus INTEGER NOT NULL DEFAULT 0;`);

  // Optional DM-set price per template; null = derived default (marketRules.js).
  for (const table of ["blaster_templates", "mod_templates", "mecha_templates", "mecha_mod_templates", "slug_templates"]) {
    await pool.query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS base_price INTEGER;`);
  }

  // Per-planet price modifier (%) and the planet-wide markup a poor barter
  // roll leaves behind (0..20). planet_index is the same flat index as
  // campaign_settings.slug_hunt_area.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS planet_markets (
      planet_index INTEGER PRIMARY KEY,
      price_pct INTEGER NOT NULL DEFAULT 100,
      barter_pct INTEGER NOT NULL DEFAULT 0
    );
  `);
  // The DM opens a planet's market by hand (closed by default, and every
  // market closes again when the party moves) and sets the merchants' mood
  // (marketRules.js MARKET_MOODS).
  await pool.query(`ALTER TABLE planet_markets ADD COLUMN IF NOT EXISTS market_open BOOLEAN NOT NULL DEFAULT false;`);
  await pool.query(`ALTER TABLE planet_markets ADD COLUMN IF NOT EXISTS mood TEXT NOT NULL DEFAULT 'neutral';`);

  // One barter attempt per player per planet per rest (cleared on Heal All).
  // discount_pct is that player's own discount (0..20); the roll is kept so
  // the market can show what they rolled.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS market_barters (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      planet_index INTEGER NOT NULL,
      discount_pct INTEGER NOT NULL DEFAULT 0,
      roll JSONB,
      PRIMARY KEY (user_id, planet_index)
    );
  `);

  // DM-posted listings, sold only while the party is docked at planet_index.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS market_listings (
      id SERIAL PRIMARY KEY,
      kind TEXT NOT NULL,
      template_id INTEGER NOT NULL,
      planet_index INTEGER NOT NULL,
      base_price INTEGER NOT NULL,
      quantity INTEGER,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);

  // Standing stock the DM has pulled from a planet's shelves (item_key like
  // 'pods', 'mod:12', 'mecha_mod:3').
  await pool.query(`
    CREATE TABLE IF NOT EXISTS market_hidden (
      planet_index INTEGER NOT NULL,
      item_key TEXT NOT NULL,
      PRIMARY KEY (planet_index, item_key)
    );
  `);

  // Consumables (kibble, kits, cells, medpacks, tonics) ride along in a trade as
  // {characters column: count} maps -- pods keep their own columns below.
  // Player-to-player trades. `give`/`ask` are [{kind, id}] item refs;
  // counter_of links a counter-offer to the trade it answers.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS trades (
      id SERIAL PRIMARY KEY,
      from_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      to_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      give JSONB NOT NULL DEFAULT '[]',
      ask JSONB NOT NULL DEFAULT '[]',
      give_credits INTEGER NOT NULL DEFAULT 0,
      ask_credits INTEGER NOT NULL DEFAULT 0,
      give_pods INTEGER NOT NULL DEFAULT 0,
      ask_pods INTEGER NOT NULL DEFAULT 0,
      give_supplies JSONB NOT NULL DEFAULT '{}',
      ask_supplies JSONB NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'pending',
      counter_of INTEGER REFERENCES trades(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      resolved_at TIMESTAMPTZ
    );
  `);
  // The CREATE above only runs on a fresh database -- existing ones need these.
  await pool.query(`ALTER TABLE trades ADD COLUMN IF NOT EXISTS give_supplies JSONB NOT NULL DEFAULT '{}';`);
  await pool.query(`ALTER TABLE trades ADD COLUMN IF NOT EXISTS ask_supplies JSONB NOT NULL DEFAULT '{}';`);

  await seedDefaultMechaTemplates();
  await seedDefaultMechaModTemplates();
  await refreshSeededMechaMods();
  await seedDefaultBlasterTemplates();
  await seedDefaultBlasterModTemplates();
  await seedDefaultEquipmentTemplates();

  // Self-heal / backfill: derive the terrain-mode flags on `mechas` from
  // whatever mod is equipped right now. Runs here -- after `mecha_mods` exists
  // and the seeded mods have been (re)equipped -- so it's safe on a brand-new
  // database as well as one edited straight in SQL.
  await pool.query(`
    UPDATE mechas m SET
      can_glide   = EXISTS (SELECT 1 FROM mecha_mods x WHERE x.equipped_mecha_id = m.id AND x.unlocks_mode = 'glider'),
      can_aquatic = EXISTS (SELECT 1 FROM mecha_mods x WHERE x.equipped_mecha_id = m.id AND x.unlocks_mode = 'aquatic'),
      can_burrow  = EXISTS (SELECT 1 FROM mecha_mods x WHERE x.equipped_mecha_id = m.id AND x.unlocks_mode = 'burrow')
    WHERE
      m.can_glide   IS DISTINCT FROM EXISTS (SELECT 1 FROM mecha_mods x WHERE x.equipped_mecha_id = m.id AND x.unlocks_mode = 'glider')
      OR m.can_aquatic IS DISTINCT FROM EXISTS (SELECT 1 FROM mecha_mods x WHERE x.equipped_mecha_id = m.id AND x.unlocks_mode = 'aquatic')
      OR m.can_burrow  IS DISTINCT FROM EXISTS (SELECT 1 FROM mecha_mods x WHERE x.equipped_mecha_id = m.id AND x.unlocks_mode = 'burrow');
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS messages (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      username TEXT NOT NULL,
      role TEXT NOT NULL,
      body TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
  await pool.query(`
    ALTER TABLE messages ADD COLUMN IF NOT EXISTS meta JSONB;
  `);
  await pool.query(`
    ALTER TABLE messages ALTER COLUMN user_id DROP NOT NULL;
  `);
  // Pictures attached to a Party Chat message: a JSON array of re-encoded
  // webp data URLs (see routes/chat.js). Null for plain-text and system rows.
  await pool.query(`
    ALTER TABLE messages ADD COLUMN IF NOT EXISTS images JSONB;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS challenges (
      id SERIAL PRIMARY KEY,
      target INTEGER NOT NULL,
      reward TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      finished_at TIMESTAMPTZ
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS challenge_rolls (
      id SERIAL PRIMARY KEY,
      challenge_id INTEGER NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      username TEXT NOT NULL,
      value INTEGER NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (challenge_id, user_id)
    );
  `);

  // Combat: one active encounter at a time, run by the DM. See
  // docs/combat-system-design.md for the full rules these tables back.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS encounters (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'setup',
      map_width INTEGER NOT NULL DEFAULT 3200,
      map_height INTEGER NOT NULL DEFAULT 1800,
      walls JSONB NOT NULL DEFAULT '[]',
      next_wall_id INTEGER NOT NULL DEFAULT 1,
      turn_order JSONB NOT NULL DEFAULT '[]',
      active_turn_index INTEGER NOT NULL DEFAULT 0,
      round INTEGER NOT NULL DEFAULT 1,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS combatants (
      id SERIAL PRIMARY KEY,
      encounter_id INTEGER NOT NULL REFERENCES encounters(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      ref_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      ref_mecha_id INTEGER REFERENCES mechas(id) ON DELETE SET NULL,
      name TEXT NOT NULL,
      portrait TEXT,
      x DOUBLE PRECISION NOT NULL DEFAULT 0,
      y DOUBLE PRECISION NOT NULL DEFAULT 0,
      max_ap INTEGER NOT NULL DEFAULT 0,
      current_ap INTEGER NOT NULL DEFAULT 0,
      max_grit INTEGER,
      current_grit INTEGER,
      max_structure INTEGER,
      current_structure INTEGER,
      knockout_pips JSONB,
      unconscious BOOLEAN NOT NULL DEFAULT false,
      disabled BOOLEAN NOT NULL DEFAULT false,
      initiative INTEGER NOT NULL DEFAULT 0,
      mounted_on INTEGER REFERENCES combatants(id) ON DELETE SET NULL,
      hunkered_last_turn BOOLEAN NOT NULL DEFAULT false,
      damaged_this_turn BOOLEAN NOT NULL DEFAULT false,
      rammed_this_round BOOLEAN NOT NULL DEFAULT false,
      status_effects JSONB NOT NULL DEFAULT '{}',
      data JSONB NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);

  // Explicit team override (see combatSide in combatRules.js). NULL keeps the
  // legacy default: party for characters/mecha/friendly NPCs, foes otherwise.
  await pool.query(`ALTER TABLE combatants ADD COLUMN IF NOT EXISTS team TEXT`);

  // NPCs: a reusable DM roster (name, portrait, base stats, a loadout of
  // slug/blaster/mecha *templates*). Pulling one into an encounter clones
  // fresh, independently-tracked gear for that specific instance -- so
  // "Bandit 1" and "Bandit 2" from the same template don't share ammo.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS npc_templates (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      image TEXT,
      max_grit INTEGER NOT NULL DEFAULT 20,
      max_ap INTEGER NOT NULL DEFAULT 2,
      dex_modifier INTEGER NOT NULL DEFAULT 0,
      con_modifier INTEGER NOT NULL DEFAULT 0,
      slug_template_ids JSONB NOT NULL DEFAULT '[]',
      blaster_template_ids JSONB NOT NULL DEFAULT '[]',
      mecha_template_id INTEGER REFERENCES mecha_templates(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);

  // The DM's uploaded battle-map image, plus the pan/zoom transform applied
  // on top of a "cover" fit -- see CombatMap.jsx's mapImgSize/coverScale math
  // for how these two combine into the final placement.
  // Teammates adjacent in the turn order act together; this is who in the current phase still has a turn to take.
  await pool.query(`ALTER TABLE encounters ADD COLUMN IF NOT EXISTS active_group JSONB NOT NULL DEFAULT '[]';`);
  await pool.query(`ALTER TABLE encounters ADD COLUMN IF NOT EXISTS map_image TEXT;`);
  await pool.query(`ALTER TABLE encounters ADD COLUMN IF NOT EXISTS map_image_scale DOUBLE PRECISION NOT NULL DEFAULT 1;`);
  await pool.query(`ALTER TABLE encounters ADD COLUMN IF NOT EXISTS map_image_offset_x DOUBLE PRECISION NOT NULL DEFAULT 0;`);
  await pool.query(`ALTER TABLE encounters ADD COLUMN IF NOT EXISTS map_image_offset_y DOUBLE PRECISION NOT NULL DEFAULT 0;`);

  // Ground hazards (currently just Ice slugs' icy patches) -- see
  // addIceHazard/findHazardAt. Same {id, ...} + counter pattern as walls/next_wall_id.
  await pool.query(`ALTER TABLE encounters ADD COLUMN IF NOT EXISTS hazards JSONB NOT NULL DEFAULT '[]';`);
  await pool.query(`ALTER TABLE encounters ADD COLUMN IF NOT EXISTS next_hazard_id INTEGER NOT NULL DEFAULT 1;`);
  // Water terrain the DM paints in setup (cell ids, see waterCellId in combatRules.js).
  await pool.query(`ALTER TABLE encounters ADD COLUMN IF NOT EXISTS water JSONB NOT NULL DEFAULT '[]';`);
  // Aboard/offboard (atmosphereRules.js): `aboard` is the DM's setup toggle (a
  // fight inside the ship, in plain ship air); `atmosphere` is the finished
  // snapshot of the air the fight is fought in, refreshed in setup and frozen at /start.
  await pool.query(`ALTER TABLE encounters ADD COLUMN IF NOT EXISTS aboard BOOLEAN NOT NULL DEFAULT false;`);
  await pool.query(`ALTER TABLE encounters ADD COLUMN IF NOT EXISTS atmosphere JSONB;`);

  // Player-made bridges (Bridge Maker slugs) -- rectangles {id, x, y, angle,
  // width, length, slugType}, see pointInBridge()/BRIDGE_WIDTH/BRIDGE_LENGTH
  // in combatRules.js. Walls stay on the existing `walls` column -- a
  // player-made wall is just a normal wall entry with source: "slug".
  await pool.query(`ALTER TABLE encounters ADD COLUMN IF NOT EXISTS bridges JSONB NOT NULL DEFAULT '[]';`);
  await pool.query(`ALTER TABLE encounters ADD COLUMN IF NOT EXISTS next_bridge_id INTEGER NOT NULL DEFAULT 1;`);

  // Pressure Tick's steam pods -- {id, x, y, angle, counter, ownerCombatantId,
  // clashPower}, see spawnPods/tickPods in routes/combat.js and
  // POD_MIN_TIMER/POD_MAX_TIMER/POD_LINE_LENGTH in combatRules.js. Permanent
  // for the rest of the encounter -- a pod re-arms (new random counter)
  // after it fires instead of being removed.
  await pool.query(`ALTER TABLE encounters ADD COLUMN IF NOT EXISTS pods JSONB NOT NULL DEFAULT '[]';`);
  await pool.query(`ALTER TABLE encounters ADD COLUMN IF NOT EXISTS next_pod_id INTEGER NOT NULL DEFAULT 1;`);

  // Anchorage's protective zones -- {id, x, y, radius, turnsLeft}, see
  // isInsideAnyZone/ANCHOR_RADIUS/ANCHOR_DURATION_ROUNDS in combatRules.js.
  // Ticks down once per full round (round wrap in advanceTurn), not per
  // combatant turn -- it's a battlefield fixture, not a status on a person.
  await pool.query(`ALTER TABLE encounters ADD COLUMN IF NOT EXISTS zones JSONB NOT NULL DEFAULT '[]';`);
  await pool.query(`ALTER TABLE encounters ADD COLUMN IF NOT EXISTS next_zone_id INTEGER NOT NULL DEFAULT 1;`);

  // Whether players know about this NPC exists at all -- set on the NPCs
  // tab, not per-encounter or per-combatant. Combat itself never touches
  // this: revealing/hiding and slug-guessing are entirely an NPCs-tab
  // concern (see routes/npcTemplates.js), and pulling a template into a
  // fight doesn't change or care about it.
  await pool.query(`
    ALTER TABLE npc_templates ADD COLUMN IF NOT EXISTS revealed BOOLEAN NOT NULL DEFAULT false;
  `);

  // NPC AP and Grit are no longer hand-set fields -- they're derived from
  // the DEX/CON modifiers on the same curves players use (see npcActionPoints
  // / npcMaxGrit in characterRules.js). Recompute them for every existing
  // template so old rows stop showing stale, manually-entered values.
  await pool.query(`
    UPDATE npc_templates SET
      max_ap = GREATEST(8, 6 + 3 * dex_modifier),
      max_grit = GREATEST(1, 20 + con_modifier * 5 + dex_modifier);
  `);

  // The NPCs tab is now "The Chronicle" -- a codex of everyone the party has
  // met, not just a combat-prep list. `profile` holds the biographical lines
  // (age, faction, relationship, status, bio paragraphs, connections), each
  // with its own `shown` flag so the DM reveals a card one line at a time
  // (see routes/npcTemplates.js's toPlayerTemplate). `dm_notes` is a private
  // scratchpad that never reaches a player. `combat_ready` marks whether the
  // stat block applies at all -- a shopkeeper card has it off and never shows
  // up in Combat's NPC picker. Existing rows already carry stat blocks, so it
  // defaults true.
  await pool.query(`ALTER TABLE npc_templates ADD COLUMN IF NOT EXISTS profile JSONB NOT NULL DEFAULT '{}';`);
  await pool.query(`ALTER TABLE npc_templates ADD COLUMN IF NOT EXISTS dm_notes TEXT;`);
  await pool.query(`ALTER TABLE npc_templates ADD COLUMN IF NOT EXISTS combat_ready BOOLEAN NOT NULL DEFAULT true;`);

  await pool.query(`
    ALTER TABLE combatants ADD COLUMN IF NOT EXISTS ref_npc_template_id INTEGER REFERENCES npc_templates(id) ON DELETE SET NULL;
  `);

  // Grunts / minions -- DM-only, never shown to players anywhere. Unlike an
  // npc_templates card (one named, important character with a fixed loadout),
  // a grunt template carries *pools* of slug/blaster templates; each grunt
  // pulled into a fight rolls its own loadout from those pools, biased toward
  // commoner slugs / lower-quality blasters (see routes/combat.js's
  // /grunt-combatants). Repeated pulls auto-number ("Blakk Goon 1", "2", ...).
  await pool.query(`
    CREATE TABLE IF NOT EXISTS grunt_templates (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      image TEXT,
      dex_modifier INTEGER NOT NULL DEFAULT 0,
      con_modifier INTEGER NOT NULL DEFAULT 0,
      slug_template_ids JSONB NOT NULL DEFAULT '[]',
      blaster_template_ids JSONB NOT NULL DEFAULT '[]',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
  // Same Ally/Friend/Neutral/Rival/Enemy/Unknown set an npc_templates card
  // carries -- grunts default to Enemy since that's what a minion pack usually
  // is, but a squad of friendly guards is just as valid.
  await pool.query(`
    ALTER TABLE grunt_templates ADD COLUMN IF NOT EXISTS relationship TEXT NOT NULL DEFAULT 'Enemy';
  `);
  await pool.query(`
    ALTER TABLE combatants ADD COLUMN IF NOT EXISTS ref_grunt_template_id INTEGER REFERENCES grunt_templates(id) ON DELETE SET NULL;
  `);
  // Instead of rolling repeats from its pool, a grunt with this on carries each
  // pooled slug once and tops the rest of its magazine up with Floppers.
  await pool.query(`
    ALTER TABLE grunt_templates ADD COLUMN IF NOT EXISTS fill_with_floppers BOOLEAN NOT NULL DEFAULT false;
  `);
  // An earlier design redacted an NPC combatant's stats in combat until
  // revealed; that's gone (combat always shows everyone fully) so this
  // per-combatant flag is unused.
  await pool.query(`ALTER TABLE combatants DROP COLUMN IF EXISTS revealed;`);

  // A DM Assistant the DM handed this NPC combatant to. They play it like a
  // player plays their own character (turn rules, no override tools); NULL
  // means the DM runs it. Cleared when the user stops being an assistant.
  await pool.query(`
    ALTER TABLE combatants ADD COLUMN IF NOT EXISTS controller_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL;
  `);

  // users.role is one of three values (see roles.js). Existing rows are
  // already "Player" or "Dungeon Master", so the check can go straight on.
  await pool.query(`
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_role_check') THEN
        ALTER TABLE users ADD CONSTRAINT users_role_check
          CHECK (role IN ('Player', 'Dungeon Master', 'DM Assistant'));
      END IF;
    END $$;
  `);

  // NPC-owned gear isn't tied to a real user account -- it belongs to the
  // specific spawned combatant instance instead, and is cleaned up with it.
  await pool.query(`ALTER TABLE slugs ALTER COLUMN user_id DROP NOT NULL;`);
  await pool.query(`ALTER TABLE slugs ADD COLUMN IF NOT EXISTS owner_combatant_id INTEGER REFERENCES combatants(id) ON DELETE CASCADE;`);
  await pool.query(`ALTER TABLE blasters ALTER COLUMN user_id DROP NOT NULL;`);
  await pool.query(`ALTER TABLE blasters ADD COLUMN IF NOT EXISTS owner_combatant_id INTEGER REFERENCES combatants(id) ON DELETE CASCADE;`);

  // Collective "what slugs does this NPC have?" guesses -- shared by
  // everyone (any player or the DM can add/remove any entry), scoped to the
  // NPC template itself rather than a specific combat instance or a
  // specific guesser. Pure flavor/strategy bookkeeping; never consulted by
  // combat resolution. Replaces an earlier per-player, per-combatant design.
  await pool.query(`DROP TABLE IF EXISTS npc_slug_guesses;`);
  await pool.query(`
    CREATE TABLE npc_slug_guesses (
      id SERIAL PRIMARY KEY,
      npc_template_id INTEGER NOT NULL REFERENCES npc_templates(id) ON DELETE CASCADE,
      slug_template_id INTEGER NOT NULL REFERENCES slug_templates(id) ON DELETE CASCADE,
      added_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (npc_template_id, slug_template_id)
    );
  `);

  // The blow-by-blow battle log lives on its own, separate from Party Chat --
  // scoped per-encounter so it clears naturally when a fight ends.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS combat_log (
      id SERIAL PRIMARY KEY,
      encounter_id INTEGER NOT NULL REFERENCES encounters(id) ON DELETE CASCADE,
      body TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);

  // Raw stat events for the end-of-fight Battle Report (see combatStats.js).
  // Append-only so concurrent shots never race a read-modify-write; the report
  // is aggregated from these when the encounter ends, then frozen into
  // combat_reports (which outlives the encounter and its events).
  await pool.query(`
    CREATE TABLE IF NOT EXISTS combat_events (
      id SERIAL PRIMARY KEY,
      encounter_id INTEGER NOT NULL REFERENCES encounters(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      actor_id INTEGER,
      actor_name TEXT,
      target_id INTEGER,
      target_name TEXT,
      data JSONB NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
  await pool.query(`CREATE INDEX IF NOT EXISTS combat_events_encounter_idx ON combat_events (encounter_id, id);`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS combat_reports (
      id SERIAL PRIMARY KEY,
      encounter_id INTEGER UNIQUE REFERENCES encounters(id) ON DELETE SET NULL,
      encounter_name TEXT NOT NULL,
      recipients JSONB NOT NULL DEFAULT '[]',
      seen_by JSONB NOT NULL DEFAULT '[]',
      report JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);

  // The party's collective "slugpedia" -- every distinct slug *variant* (by
  // its full stat block, not just its template) that's ever been assigned to
  // a player or carried by an NPC that's joined combat. Entries are never
  // deleted when the underlying slug is later removed/edited/deleted -- once
  // seen, always known. `signature` is a hash of every stat-defining column
  // below (see slugpediaStore.js), used to dedupe an identical re-assignment
  // down to a single row while still keeping distinct variants (same name,
  // different AP cost, etc.) as separate rows grouped by name on the client.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS slugpedia_entries (
      id SERIAL PRIMARY KEY,
      signature TEXT NOT NULL UNIQUE,
      template_id INTEGER REFERENCES slug_templates(id) ON DELETE SET NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      protoform_image TEXT,
      velocity_image TEXT,
      clash_power INTEGER NOT NULL,
      clash_defense INTEGER NOT NULL,
      ap_cost INTEGER NOT NULL,
      max_energy_pips INTEGER NOT NULL,
      loyalty_tier INTEGER NOT NULL,
      velocity_ability TEXT,
      protoform_utility TEXT,
      breaks_walls BOOLEAN NOT NULL DEFAULT false,
      causes_knockback BOOLEAN NOT NULL DEFAULT false,
      wall_maker BOOLEAN NOT NULL DEFAULT false,
      bridge_maker BOOLEAN NOT NULL DEFAULT false,
      aoe_blast BOOLEAN NOT NULL DEFAULT false,
      hazard_maker BOOLEAN NOT NULL DEFAULT false,
      causes_blind BOOLEAN NOT NULL DEFAULT false,
      causes_snare BOOLEAN NOT NULL DEFAULT false,
      causes_shock BOOLEAN NOT NULL DEFAULT false,
      causes_jam BOOLEAN NOT NULL DEFAULT false,
      pierces_walls BOOLEAN NOT NULL DEFAULT false,
      causes_chain BOOLEAN NOT NULL DEFAULT false,
      ricochets BOOLEAN NOT NULL DEFAULT false,
      ultra_fast BOOLEAN NOT NULL DEFAULT false,
      causes_invisible BOOLEAN NOT NULL DEFAULT false,
      causes_fear BOOLEAN NOT NULL DEFAULT false,
      causes_confusion BOOLEAN NOT NULL DEFAULT false,
      trail_wall BOOLEAN NOT NULL DEFAULT false,
      clash_tripled BOOLEAN NOT NULL DEFAULT false,
      first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);

  // `discovered` = a player has actually owned this slug (assigned to them, or
  // tracked down on a hunt). false means it's only ever been *seen* -- carried
  // by an NPC/grunt that joined a fight -- so the slugpedia shows its name and
  // art but redacts the stat block and both form descriptions until a player
  // catches one (see slugpediaStore.js). Existing rows predate the distinction
  // and were all fully shown, so they default to discovered.
  await pool.query(`
    ALTER TABLE slugpedia_entries ADD COLUMN IF NOT EXISTS discovered BOOLEAN NOT NULL DEFAULT true;
  `);

  // The later ability flags (Cone Blast, Life Drain, ...) are recorded too, so
  // the book can list them as traits and tell variants apart by them (see
  // slugpediaTraits.js). Entries written before this have none of them, so
  // `traits_v2` marks which rows have been brought up to date: new rows are
  // born true, the column starts false on existing rows, and the one-time
  // backfill below copies the flags from the entry's own catalog template --
  // but only when the entry is still that template as-is (same stat block and
  // flags), so a per-slug edit isn't overwritten with the template's flags.
  for (const col of EXTRA_FLAG_COLUMNS) {
    await pool.query(`ALTER TABLE slugpedia_entries ADD COLUMN IF NOT EXISTS ${col} BOOLEAN NOT NULL DEFAULT false;`);
  }
  await pool.query(`ALTER TABLE slugpedia_entries ADD COLUMN IF NOT EXISTS traits_v2 BOOLEAN NOT NULL DEFAULT false;`);
  await pool.query(`ALTER TABLE slugpedia_entries ALTER COLUMN traits_v2 SET DEFAULT true;`);
  const sameAsTemplate = [
    ...["name", "type", "clash_power", "clash_defense", "ap_cost", "max_energy_pips", ...BASE_FLAG_COLUMNS].map(
      (col) => `e.${col} = t.${col}`
    ),
    "e.velocity_ability IS NOT DISTINCT FROM t.velocity_ability",
    "e.protoform_utility IS NOT DISTINCT FROM t.protoform_utility",
  ].join(" AND ");
  await pool.query(`
    UPDATE slugpedia_entries e
    SET ${EXTRA_FLAG_COLUMNS.map((col) => `${col} = t.${col}`).join(", ")}
    FROM slug_templates t
    WHERE e.traits_v2 = false AND e.template_id = t.id AND ${sameAsTemplate};
  `);
  await pool.query(`UPDATE slugpedia_entries SET traits_v2 = true WHERE traits_v2 = false;`);

  // Which entries each user has looked at, for the book's "New" tag. An entry
  // is new to a user with no row here, or whose row was written while the
  // entry was still sealed and it has since been caught. When the table is
  // first created, everything already in the book counts as read.
  const { rows: viewsTable } = await pool.query(`SELECT to_regclass('slugpedia_views') AS name;`);
  if (!viewsTable[0].name) {
    await pool.query(`
      CREATE TABLE slugpedia_views (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        entry_id INTEGER NOT NULL REFERENCES slugpedia_entries(id) ON DELETE CASCADE,
        seen_discovered BOOLEAN NOT NULL,
        PRIMARY KEY (user_id, entry_id)
      );
      INSERT INTO slugpedia_views (user_id, entry_id, seen_discovered)
        SELECT u.id, e.id, e.discovered FROM users u CROSS JOIN slugpedia_entries e;
    `);
  }

  // Skill list changes: Religion is gone and Investigation became Splicing.
  // Characters that already hold either are brought across (a Religion pick is
  // simply dropped, so that character is one proficiency short until the DM
  // edits them). Safe to re-run: it only touches rows that still hold an old key.
  await pool.query(`
    UPDATE characters
    SET proficiencies = COALESCE((
      SELECT jsonb_agg(CASE WHEN p = 'investigation' THEN 'splicing' ELSE p END ORDER BY ord)
      FROM jsonb_array_elements_text(proficiencies) WITH ORDINALITY AS t(p, ord)
      WHERE p <> 'religion'
    ), '[]'::jsonb)
    WHERE proficiencies ? 'religion' OR proficiencies ? 'investigation';
  `);

  // ---- Outfits and illness (outfitRules.js) ---------------------------------
  // A template is the catalog entry; an `outfits` row is a player's own copy of
  // it (so editing a template never changes what someone owns). Exactly one of a
  // player's outfits is worn. `outfit_template_planets` is the per-world market
  // stock: no row, not sold there.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS outfit_templates (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      comfort_min INTEGER NOT NULL,
      comfort_max INTEGER NOT NULL,
      grit_bonus INTEGER NOT NULL DEFAULT 0,
      move_pct INTEGER NOT NULL DEFAULT 0,
      ap_bonus INTEGER NOT NULL DEFAULT 0,
      accuracy_bonus INTEGER NOT NULL DEFAULT 0,
      base_price INTEGER NOT NULL DEFAULT 0,
      starter BOOLEAN NOT NULL DEFAULT false
    );
    CREATE TABLE IF NOT EXISTS outfit_template_planets (
      template_id INTEGER NOT NULL REFERENCES outfit_templates(id) ON DELETE CASCADE,
      planet_index INTEGER NOT NULL,
      PRIMARY KEY (template_id, planet_index)
    );
    CREATE TABLE IF NOT EXISTS outfits (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      template_id INTEGER REFERENCES outfit_templates(id) ON DELETE SET NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      comfort_min INTEGER NOT NULL,
      comfort_max INTEGER NOT NULL,
      grit_bonus INTEGER NOT NULL DEFAULT 0,
      move_pct INTEGER NOT NULL DEFAULT 0,
      ap_bonus INTEGER NOT NULL DEFAULT 0,
      accuracy_bonus INTEGER NOT NULL DEFAULT 0,
      equipped BOOLEAN NOT NULL DEFAULT false,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS outfits_one_worn ON outfits (user_id) WHERE equipped;
    CREATE UNIQUE INDEX IF NOT EXISTS outfits_one_per_template ON outfits (user_id, template_id) WHERE template_id IS NOT NULL;
  `);
  // Illness: `ill` stays until three consecutive daily doses of Meds clear it
  // (`meds_streak`); `meds_taken` marks that today's dose is spent and is cleared
  // by the next long rest.
  await pool.query(`
    ALTER TABLE characters ADD COLUMN IF NOT EXISTS ill BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE characters ADD COLUMN IF NOT EXISTS meds INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE characters ADD COLUMN IF NOT EXISTS meds_streak INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE characters ADD COLUMN IF NOT EXISTS meds_taken BOOLEAN NOT NULL DEFAULT false;
  `);
  // Expertise: skill keys the DM has raised past proficiency (always a subset
  // of `proficiencies`). An expert skill adds +4 instead of +2.
  await pool.query(`ALTER TABLE characters ADD COLUMN IF NOT EXISTS expertise JSONB NOT NULL DEFAULT '[]'::jsonb;`);

  // Player notes (routes/notes.js). Private to the author: `body` is markdown,
  // and references to owned things are ordinary links with a `ref:` scheme
  // ([Name](ref:blaster/12)) so a note keeps its text if the target goes away.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS notes (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS notes_user_updated ON notes (user_id, updated_at DESC);
  `);

  // Sound desk (routes/sounds.js). `sounds` is the DM's uploaded library: the
  // audio itself lives on disk under server/uploads/sounds (file_id is the
  // on-disk name), this row is its metadata. kind 'ambient' is a looping bed
  // everyone hears in sync, 'effect' a one-shot the DM fires from the
  // soundboard. `bank` is an optional DM-chosen label that groups sounds
  // ("Ship", "Combat"); `volume` is that sound's own level, so a loud sample
  // can be tamed once instead of on every play.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS sounds (
      id SERIAL PRIMARY KEY,
      kind TEXT NOT NULL CHECK (kind IN ('ambient', 'effect')),
      name TEXT NOT NULL,
      bank TEXT NOT NULL DEFAULT '',
      file_id TEXT NOT NULL UNIQUE,
      mime TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      duration_ms INTEGER,
      volume REAL NOT NULL DEFAULT 1,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS ambient_state (
      id INTEGER PRIMARY KEY DEFAULT 1,
      sound_id INTEGER REFERENCES sounds(id) ON DELETE SET NULL,
      playing BOOLEAN NOT NULL DEFAULT false,
      started_at_ms BIGINT NOT NULL DEFAULT 0,
      paused_at_ms BIGINT NOT NULL DEFAULT 0,
      volume REAL NOT NULL DEFAULT 0.8,
      version INTEGER NOT NULL DEFAULT 0,
      CONSTRAINT ambient_single_row CHECK (id = 1)
    );
    INSERT INTO ambient_state (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
  `);
  // Sounds listed from server/default-sounds (defaultSounds.js) rather than
  // uploaded: library_path is the file's path inside that folder, and sizes
  // can pass 2 GB for a multi-hour track, so size_bytes is a BIGINT.
  await pool.query(`
    ALTER TABLE sounds ADD COLUMN IF NOT EXISTS library_path TEXT;
    ALTER TABLE sounds ALTER COLUMN size_bytes TYPE BIGINT;
    CREATE UNIQUE INDEX IF NOT EXISTS sounds_library_path_key ON sounds (library_path);
  `);
  // How loud each person hears the ambient bed and the soundboard effects,
  // set in Settings.jsx. Per account like every other listening level.
  await pool.query(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS ambient_volume REAL NOT NULL DEFAULT 0.7;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS soundboard_volume REAL NOT NULL DEFAULT 0.8;
  `);
}
