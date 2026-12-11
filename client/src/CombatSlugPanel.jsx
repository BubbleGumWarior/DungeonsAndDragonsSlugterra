import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowsCounterClockwiseIcon, LightningIcon, LightningSlashIcon, PackageIcon, TargetIcon } from "@phosphor-icons/react";
import { typeColor, loyaltyClashModifier, slugLabel, FRACTURE_POWER_PER_STACK, FRACTURE_UNLOAD_PER_STACK, SIMMER_MAX_HEAT, SIMMER_POWER_PER_HEAT, SIMMER_BLAST_HEAT } from "./slugData.js";
import EnergyPips from "./EnergyPips.jsx";
import LoyaltyMeter from "./LoyaltyMeter.jsx";
import "./Panel.css";
import "./CombatSlugPanel.css";

// Mirrors server/src/combatRules.js's SLUG_RETURN_TURNS -- how many of the
// owner's own turns a fired slug spends away before it's back in hand.
const SLUG_RETURN_TURNS = 3;

// Mirrors server/src/itemRules.js's GATLING_AP_DISCOUNT -- a Gatling fires
// every slug for this much less AP, floored at 1.
const GATLING_AP_DISCOUNT = 2;
function shotApCost(baseApCost, blasterBaseType) {
  if (blasterBaseType !== "Gatling") return baseApCost;
  return Math.max(1, baseApCost - GATLING_AP_DISCOUNT);
}

const COOLDOWN_RING_RADIUS = 27;
const COOLDOWN_RING_CIRCUMFERENCE = 2 * Math.PI * COOLDOWN_RING_RADIUS;

// The number key a slug answers to: its magazine slot (slot 1 -> "1"), the
// same number the loadout screen and the counter-clash prompt show. Slots
// past 9 have no key.
function slugHotkey(slug) {
  return Number.isInteger(slug.magazineSlot) ? slug.magazineSlot + 1 : null;
}

const SLUG_TIP_WIDTH = 270;

// Hover tooltip for a slug in the combat panels: its Velocity Ability, so a
// slinger can see what the slug does without leaving the fight. Rendered in a
// portal at fixed coordinates so no panel's overflow can clip it. `note` is an
// optional extra line (why the slug can't be used right now).
function useSlugTip(slug, note) {
  const [pos, setPos] = useState(null);
  const bind = {
    onMouseEnter: (e) => {
      const r = e.currentTarget.getBoundingClientRect();
      const left = r.right + 10 + SLUG_TIP_WIDTH <= window.innerWidth ? r.right + 10 : Math.max(8, r.left - SLUG_TIP_WIDTH - 10);
      const top = Math.max(8, Math.min(r.top, window.innerHeight - 220));
      setPos({ left, top });
    },
    onMouseLeave: () => setPos(null),
  };
  const tip = pos
    ? createPortal(
        <div
          className="combat-slug-tip"
          style={{ left: pos.left, top: pos.top, width: SLUG_TIP_WIDTH, "--type-color": typeColor(slug.type) }}
          role="tooltip"
        >
          <div className="combat-slug-tip-head">
            <span className="combat-slug-tip-name">{slugLabel(slug)}</span>
            <span className="combat-slug-tip-type">{slug.type}</span>
          </div>
          <div className="combat-slug-tip-label">Velocity Ability</div>
          <p className="combat-slug-tip-text">{slug.velocityAbility || "No velocity ability recorded."}</p>
          {note && <p className="combat-slug-tip-note">{note}</p>}
        </div>,
        document.body
      )
    : null;
  return { bind, tip };
}

// The panel card, wrapped so the hover also works while the card is disabled.
function SlugCardHover({ slug, note, children }) {
  const { bind, tip } = useSlugTip(slug, note);
  return (
    <div className="combat-slug-panel-card-wrap" {...bind}>
      {children}
      {tip}
    </div>
  );
}

function HolsteredSlug({ slug: s }) {
  const cooldown = s.cooldownTurnsLeft || 0;
  const charged = Array.isArray(s.energyPips) && s.energyPips.some(Boolean);
  let state = { key: "ready", label: "Ready" };
  if (cooldown > 0) state = { key: "cooldown", label: `${cooldown} turn${cooldown === 1 ? "" : "s"}` };
  else if (s.loaded === false) state = { key: "unloaded", label: s.podBroken ? "Pod broken" : "Not loaded" };
  else if (!charged) state = { key: "exhausted", label: "Exhausted" };
  const { bind, tip } = useSlugTip(s);
  return (
    <li className="combat-holstered-slug" style={{ "--type-color": typeColor(s.type) }} {...bind}>
      <span className="combat-holstered-dot" aria-hidden="true" />
      <span className="combat-holstered-text">
        <span className="combat-holstered-name">{slugLabel(s)}</span>
        <span className="combat-holstered-type">{s.type}</span>
      </span>
      <span className={`combat-holstered-state combat-holstered-state--${state.key}`}>{state.label}</span>
      {tip}
    </li>
  );
}

export default function CombatSlugPanel({
  actingCombatant,
  slugs,
  activeBlasterBaseType = null,
  armedSlugId,
  onPickSlug,
  hotkeysActive = false,
  // Spare slug pods the player carries; null = infinite (NPCs/grunts), which
  // never shows pod UI.
  pods = null,
}) {
  // 1-9 arms the slug in that magazine slot, but only on your own turn (a
  // counter-clash on someone else's turn has its own prompt + handler) and
  // never while typing into a field.
  const pickRef = useRef(onPickSlug);
  pickRef.current = onPickSlug;
  const slugsRef = useRef(slugs);
  slugsRef.current = slugs;
  useEffect(() => {
    if (!hotkeysActive) return undefined;
    function onKeyDown(e) {
      const el = document.activeElement;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      const num = Number(e.key);
      if (!Number.isInteger(num) || num < 1 || num > 9) return;
      const slug = slugsRef.current.find((s) => slugHotkey(s) === num);
      if (!slug) return;
      const onCooldown = (slug.cooldownTurnsLeft || 0) > 0;
      const charged = Array.isArray(slug.energyPips) && slug.energyPips.some(Boolean);
      const notLoaded = slug.loaded === false;
      if (onCooldown || notLoaded || !charged) return;
      pickRef.current(armedSlugId === slug.id ? null : slug);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [hotkeysActive, armedSlugId]);

  if (!actingCombatant || (actingCombatant.kind !== "character" && actingCombatant.kind !== "npc")) {
    return null;
  }

  return (
    <div className="panel panel--quiet combat-slug-panel">
      <div className="panel-header">
        <span className="panel-header-icon">
          <TargetIcon weight="duotone" />
        </span>
        <div className="panel-header-text">
          <h2>{actingCombatant.name}'s Slugs</h2>
          <p>Pick one, then click a target</p>
        </div>
        {pods != null && (
          <span
            className={`combat-slug-panel-pods${pods === 0 ? " combat-slug-panel-pods--empty" : ""}`}
            title="Spare slug pods -- a reload spends one for each slug whose pod was shattered by a misfire"
          >
            <PackageIcon weight="fill" />
            {pods}
          </span>
        )}
      </div>
      <div className="panel-body combat-slug-panel-body">
        {slugs.length === 0 ? (
          <p className="combat-slug-panel-empty">No slugs loaded into this weapon.</p>
        ) : (
          slugs.map((s) => {
            // Slugs waiting on a spare pod are served in magazine order (as
            // the server does), so with N pods the first N need no more than
            // a reload and the rest are stuck.
            const waitingBroken =
              pods == null
                ? []
                : slugs.filter((x) => x.podBroken && x.loaded === false && (x.cooldownTurnsLeft || 0) === 0);
            const podRank = waitingBroken.findIndex((x) => x.id === s.id);
            const cooldown = s.cooldownTurnsLeft || 0;
            const onCooldown = cooldown > 0;
            const charged = Array.isArray(s.energyPips) && s.energyPips.some(Boolean);
            // Out of energy is its own thing, distinct from cooldown -- no
            // fixed number of turns to count down, it just needs a recharge
            // (the "recharge" trait, hunker down, or a DM heal) -- so it
            // gets a flat "exhausted" mark instead of a ticking ring.
            // A slug that's counted its cooldown all the way down is back in
            // hand but sitting out of the weapon until a Reload action
            // chambers it (see /actions/reload) -- its own state, marked in
            // vertigo, and it takes priority over "exhausted" since you
            // can't even reload without it being here first.
            const noPods = !onCooldown && s.loaded === false && podRank >= 0 && podRank >= pods;
            const notLoaded = !onCooldown && !noPods && s.loaded === false;
            const exhausted = !onCooldown && !notLoaded && !noPods && !charged;
            const unusable = onCooldown || exhausted || notLoaded || noPods;
            // How much of the wait is left, 1 (just fired) -> 0 (back in
            // hand) -- drives the ring's stroke-dashoffset below, so the
            // circle traces down to nothing as the turns tick off.
            const remaining = onCooldown ? cooldown / SLUG_RETURN_TURNS : 0;
            // Loyalty tier shifts this slug's *effective* power/defense in
            // combat (see loyaltyClashModifier in server/src/combatRules.js)
            // -- shown as a small +/- tag next to the base stat so the
            // number a hit actually deals doesn't look unexplained.
            const discountedAp = shotApCost(s.apCost, activeBlasterBaseType);
            const loyaltyMod = loyaltyClashModifier(s.loyaltyTier);
            const loyaltyModLabel = loyaltyMod > 0 ? `+${loyaltyMod}` : `${loyaltyMod}`;
            const loyaltyModClass = `combat-slug-panel-card-loyalty-mod combat-slug-panel-card-loyalty-mod--${loyaltyMod > 0 ? "positive" : "negative"}`;
            // Fracture stacks add to every slug's power; the fracture slug itself
            // gets the bigger bonus for spending them on an enemy.
            const fractureStacks = Number(actingCombatant.statusEffects?.fracture?.stacks) || 0;
            const fractureBonus = fractureStacks * (s.fracture ? FRACTURE_UNLOAD_PER_STACK : FRACTURE_POWER_PER_STACK);
            const heat = s.simmer ? Number(actingCombatant.statusEffects?.simmer?.[s.id]) || 0 : 0;
            const stateNote = onCooldown
              ? `Returns to hand in ${cooldown} more turn${cooldown === 1 ? "" : "s"}`
              : noPods
                ? "Its pod was shattered and there are no spare pods left to reload it"
                : notLoaded
                  ? s.podBroken
                    ? "Pod shattered -- a Reload will put it in a spare pod"
                    : "Back in hand but not loaded -- spend a Reload action to chamber it"
                  : exhausted
                    ? "Out of energy -- needs to recharge"
                    : null;
            return (
              <SlugCardHover key={s.id} slug={s} note={stateNote}>
              <button
                type="button"
                className={`combat-slug-panel-card ${armedSlugId === s.id ? "combat-slug-panel-card--armed" : ""} ${unusable ? "combat-slug-panel-card--unusable" : ""}`}
                style={{ "--type-color": typeColor(s.type) }}
                disabled={unusable}
                onClick={() => onPickSlug(armedSlugId === s.id ? null : s)}
              >
                <div className="combat-slug-panel-card-head">
                  {slugHotkey(s) != null && slugHotkey(s) <= 9 && (
                    <span className="combat-slug-panel-card-key">{slugHotkey(s)}</span>
                  )}
                  <span className="combat-slug-panel-card-name">{slugLabel(s)}</span>
                  <span
                    className="combat-slug-panel-card-ap"
                    title={
                      discountedAp !== s.apCost
                        ? `${activeBlasterBaseType} fires this for ${discountedAp} AP (normally ${s.apCost})`
                        : undefined
                    }
                  >
                    <LightningIcon weight="fill" />
                    {discountedAp}
                  </span>
                </div>
                <span className="combat-slug-panel-card-type">{s.type}</span>
                <div className="combat-slug-panel-card-stats">
                  <span>
                    PWR {s.clashPower}
                    {loyaltyMod !== 0 && <span className={loyaltyModClass}>{loyaltyModLabel}</span>}
                    {fractureBonus > 0 && (
                      <span
                        className="combat-slug-panel-card-fracture-mod"
                        title={s.fracture ? `Spends ${fractureStacks} Fracture stacks when fired at an enemy` : `${fractureStacks} Fracture stacks`}
                      >
                        +{fractureBonus}
                      </span>
                    )}
                    {heat > 0 && (
                      <span className="combat-slug-panel-card-heat-mod" title={`${heat} Heat`}>
                        +{heat * SIMMER_POWER_PER_HEAT}
                      </span>
                    )}
                  </span>
                  <span>
                    DEF {s.clashDefense}
                    {loyaltyMod !== 0 && <span className={loyaltyModClass}>{loyaltyModLabel}</span>}
                  </span>
                </div>
                <EnergyPips pips={s.energyPips} size="sm" />
                {s.simmer && (
                  <div className={`combat-slug-panel-card-heat ${heat >= SIMMER_MAX_HEAT ? "combat-slug-panel-card-heat--boiling" : ""}`}>
                    <span className="combat-slug-panel-card-heat-pips" aria-hidden="true">
                      {Array.from({ length: SIMMER_MAX_HEAT }, (_, n) => (
                        <i key={n} className={n < heat ? "is-lit" : ""} />
                      ))}
                    </span>
                    <span>
                      {heat >= SIMMER_MAX_HEAT ? "Fire now or it boils over" : `Heat ${heat}/${SIMMER_MAX_HEAT}${heat >= SIMMER_BLAST_HEAT ? " · bursts" : ""}`}
                    </span>
                  </div>
                )}
                {typeof s.loyaltyFill === "number" && s.userId != null && (
                  <div className="combat-slug-panel-card-loyalty">
                    <LoyaltyMeter fill={s.loyaltyFill} tier={s.loyaltyTier} compact />
                  </div>
                )}
                {onCooldown && (
                  <div className="combat-slug-cooldown-glass">
                    <svg className="combat-slug-cooldown-ring" viewBox="0 0 64 64">
                      <circle className="combat-slug-cooldown-ring-track" cx="32" cy="32" r={COOLDOWN_RING_RADIUS} />
                      <circle
                        className="combat-slug-cooldown-ring-progress"
                        cx="32"
                        cy="32"
                        r={COOLDOWN_RING_RADIUS}
                        style={{
                          strokeDasharray: COOLDOWN_RING_CIRCUMFERENCE,
                          strokeDashoffset: COOLDOWN_RING_CIRCUMFERENCE * (1 - remaining),
                        }}
                      />
                    </svg>
                    <span className="combat-slug-cooldown-number">{cooldown}</span>
                  </div>
                )}
                {notLoaded && (
                  <div className="combat-slug-cooldown-glass combat-slug-cooldown-glass--not-loaded">
                    <ArrowsCounterClockwiseIcon weight="bold" className="combat-slug-not-loaded-icon" />
                    <span className="combat-slug-not-loaded-label">Not Loaded</span>
                  </div>
                )}
                {noPods && (
                  <div className="combat-slug-cooldown-glass combat-slug-cooldown-glass--no-pods">
                    <PackageIcon weight="bold" className="combat-slug-no-pods-icon" />
                    <span className="combat-slug-no-pods-label">No Pods</span>
                  </div>
                )}
                {exhausted && (
                  <div className="combat-slug-cooldown-glass combat-slug-cooldown-glass--exhausted">
                    <LightningSlashIcon weight="bold" className="combat-slug-exhausted-icon" />
                    <span className="combat-slug-exhausted-label">Exhausted</span>
                  </div>
                )}
              </button>
              </SlugCardHover>
            );
          })
        )}
        {armedSlugId && <p className="combat-slug-panel-hint">Click anywhere on the map to fire.</p>}
      </div>
    </div>
  );
}

// Read-only look at the weapon in the other slot: which slugs are chambered in
// it and whether each is ready, cooling down, unloaded or out of energy. No
// firing from here -- Switch Weapon first.
export function HolsteredSlugs({ blaster, slugs }) {
  return (
    <div className="panel panel--quiet combat-holstered">
      <div className="combat-holstered-head">
        <span className="combat-holstered-label">Holstered</span>
        <span className="combat-holstered-weapon" title={blaster.name}>
          {blaster.name}
        </span>
      </div>
      {slugs.length === 0 ? (
        <p className="combat-slug-panel-empty">No slugs loaded.</p>
      ) : (
        <ul className="combat-holstered-list">
          {slugs.map((s) => (
            <HolsteredSlug key={s.id} slug={s} />
          ))}
        </ul>
      )}
    </div>
  );
}
