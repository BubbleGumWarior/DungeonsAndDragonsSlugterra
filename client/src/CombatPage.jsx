import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ScrollIcon, SwordIcon } from "@phosphor-icons/react";
import { useAuth } from "./AuthContext.jsx";
import { canEditAsDm, canViewAsDm, isAssistant } from "./roles.js";
import { useLiveState } from "./AccessSocket.jsx";
import NavBar from "./NavBar.jsx";
import CombatMap from "./CombatMap.jsx";
import CombatSetup from "./CombatSetup.jsx";
import CombatHotbar from "./CombatHotbar.jsx";
import CombatSlugPanel, { HolsteredSlugs } from "./CombatSlugPanel.jsx";
import CombatRoster from "./CombatRoster.jsx";
import CombatLog from "./CombatLog.jsx";
import SlugActionModal, { MEGA_MORPH_MIN_SPEED, MEGA_MORPH_PIP_COST } from "./SlugActionModal.jsx";
import { DUAL_SHOT_BASE_TYPE, canJoinDualShot } from "./dualShot.js";
import MindScrambleModal from "./MindScrambleModal.jsx";
import TurnBanner from "./TurnBanner.jsx";
import FrictionModal from "./FrictionModal.jsx";
import HunkerConfirmModal from "./HunkerConfirmModal.jsx";
import {
  combatantSkillMod,
  areAllies,
  moveSpeedPerAp,
  gearMoveMult,
  gearReloadAp,
  reloadApCostFor,
  wallVaultApCost,
  wallRunDistance,
  WALL_RUN_AP_COST,
  firstAidApCost,
  HIDE_AP_COST,
  HIDE_RANGE,
  INTIMIDATE_AP_COST,
  makeWaterSet,
  isWaterAt,
  pathApCost,
  modeBlasterSpeedFactor,
  modeMechaSpeedFactor,
  modeIgnoresWater,
  effectiveMode,
  WATER_FOOT_COST_MULT,
  hunkerGritCap,
} from "./combatSkills.js";
import { atmosphereTypeRange, fireBlocked, walkMultOf } from "./atmosphereData.js";
import AtmosphereNote from "./AtmosphereNote.jsx";
import { effectiveReloadApCost, meleeDamageFor } from "./itemData.js";
import { combatantNameColor } from "./combatDisplay.js";
import { typeColor, slugLabel } from "./slugData.js";
import { aimProfile } from "./aimRules.js";
import { PLACEMENT_KINDS, ROTATE_STEP, ROTATE_FINE_STEP, ROTATE_QUARTER, facingFor, normalizeAngle } from "./buildPlacement.js";
import "./Panel.css";
import "./CombatPage.css";

function authHeaders(token, extra) {
  return { Authorization: `Bearer ${token}`, ...extra };
}

async function postJson(token, url, body) {
  const res = await fetch(url, {
    method: "POST",
    headers: authHeaders(token, { "Content-Type": "application/json" }),
    body: JSON.stringify(body || {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Something went wrong.");
  return data;
}

async function patchJson(token, url, body) {
  const res = await fetch(url, {
    method: "PATCH",
    headers: authHeaders(token, { "Content-Type": "application/json" }),
    body: JSON.stringify(body || {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Something went wrong.");
  return data;
}

async function del(token, url) {
  const res = await fetch(url, { method: "DELETE", headers: authHeaders(token) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Something went wrong.");
  return data;
}

// Mirrors server/src/combatRules.js -- client-side estimate only, shown as a
// live preview while dragging. The server is always the authority on the
// real AP cost when the move is actually submitted.
const MOVE_SPEED_PER_AP = 80; // mirrors server combatRules.js -- walking distance only; a given walk costs 2.5x the AP vs. the old 200
const WALL_VAULT_RANGE = 40; // mirrors server -- how close to a wall you must be to vault or run it
const MOUNT_RANGE = MOVE_SPEED_PER_AP; // mirrors server -- 1 AP of walking, to mount / dismount / ram

function TopBar({ title, subtitle, children }) {
  return (
    <div className="combat-topbar">
      {title && (
        <div className="combat-topbar-title">
          <span className="combat-topbar-title-main">{title}</span>
          {subtitle && <span className="combat-topbar-title-sub">{subtitle}</span>}
        </div>
      )}
      {children && <div className="combat-topbar-actions">{children}</div>}
    </div>
  );
}

function NewEncounterForm({ onCreate }) {
  const [name, setName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!name.trim() || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await onCreate(name.trim());
      setName("");
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className="panel combat-new-form" onSubmit={handleSubmit}>
      <div className="panel-header">
        <span className="panel-header-icon">
          <SwordIcon weight="duotone" />
        </span>
        <div className="panel-header-text">
          <h2>Start an Encounter</h2>
          <p>Name the scene, then add combatants.</p>
        </div>
      </div>
      <div className="panel-body">
        <div className="panel-field">
          <label htmlFor="encounter-name">Encounter Name</label>
          <input
            id="encounter-name"
            type="text"
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ambush at the Slag Pits"
          />
        </div>
        {error && <p className="panel-error">{error}</p>}
        <button type="submit" className="panel-btn" disabled={submitting || !name.trim()}>
          {submitting ? "Creating..." : "Create Encounter"}
        </button>
      </div>
    </form>
  );
}


export default function CombatPage() {
  const { token, user } = useAuth();
  const { encounter: liveEncounter, slugUpdate, blasterUpdate, modUpdate, shotFx, shotResolved, damageFlash, gruntTemplatesUpdate, gearChanged, partyHealed, podsUpdate, marketChanged, tradeCompleted, equipmentChanged } = useLiveState();
  const [flashActive, setFlashActive] = useState(false);
  const [encounter, setEncounter] = useState(undefined);
  const [players, setPlayers] = useState([]);
  const [mechas, setMechas] = useState([]);
  const [npcTemplates, setNpcTemplates] = useState([]);
  const [gruntTemplates, setGruntTemplates] = useState([]);
  const [mode, setMode] = useState(null);
  const [actingId, setActingId] = useState(null);
  const [drawMode, setDrawMode] = useState(false);
  const [waterMode, setWaterMode] = useState(null); // setup-only: "paint" | "erase" | null
  const [error, setError] = useState(null);
  const [allSlugs, setAllSlugs] = useState([]);
  const [allBlasters, setAllBlasters] = useState([]);
  // Melee weapons / ammo belts (the Secondary slot's non-blaster occupants) -- drives the Melee button.
  const [allEquipment, setAllEquipment] = useState([]);
  // Only read to learn which blasters carry a dual-shot mod (see dualInfoFor).
  const [allMods, setAllMods] = useState([]);
  const [actionPicker, setActionPicker] = useState(null); // slug awaiting an Attack/Break Wall/Make Wall/Build Bridge choice
  const [mindScramblePicker, setMindScramblePicker] = useState(null); // Perplexus awaiting an effect choice
  const [frictionPicker, setFrictionPicker] = useState(null); // Psi awaiting a friction choice
  const [wallRunId, setWallRunId] = useState(null); // combatant mid Wall Vault / Wall Run -- gives its token the slow slide
  const [hunkerConfirm, setHunkerConfirm] = useState(null); // { ap, conMod } while awaiting Patch Up's "spend all AP?" confirmation

  // isDM: the Dungeon Master, with every override (drive anyone, drag freely,
  // build the fight). seesAll: the DM or a DM Assistant -- sees every
  // combatant and all the gear. An assistant otherwise plays exactly like a
  // player, only with the NPCs the DM handed them instead of a character.
  const isDM = canEditAsDm(user);
  const seesAll = canViewAsDm(user);
  const assistantMode = isAssistant(user);
  const [assistants, setAssistants] = useState([]); // [{ id, name }]

  // Space is the Dodge hotkey (CounterClashPrompt) and nothing else on this page
  // wants it -- the browser's own Space would scroll the page to the bottom (or
  // "click" whatever button has focus). Swallow it for the whole fight, not just
  // while a counter window is open, so a hurried press a moment early or late
  // can't scroll either. Text fields keep their spaces.
  useEffect(() => {
    function swallowSpace(e) {
      if (e.key !== " " && e.code !== "Space") return;
      const el = e.target;
      if (el instanceof HTMLElement && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName))) return;
      e.preventDefault();
    }
    window.addEventListener("keydown", swallowSpace, true);
    window.addEventListener("keypress", swallowSpace, true);
    window.addEventListener("keyup", swallowSpace, true);
    return () => {
      window.removeEventListener("keydown", swallowSpace, true);
      window.removeEventListener("keypress", swallowSpace, true);
      window.removeEventListener("keyup", swallowSpace, true);
    };
  }, []);

  useEffect(() => {
    fetch("/api/combat/active", { headers: authHeaders(token) })
      .then((res) => res.json())
      .then((data) => setEncounter(data.encounter))
      .catch(() => setEncounter(null));
  }, [token]);

  useEffect(() => {
    if (liveEncounter === null || liveEncounter === undefined) return;
    setEncounter(liveEncounter.status === "finished" ? null : liveEncounter);
  }, [liveEncounter]);

  // A red flash across this player's own screen when their combatant takes
  // a Pressure Tick pod hit (see combat-damage-flash in AccessSocket.jsx) --
  // deliberately not tied to whether the map is even scrolled to that spot.
  useEffect(() => {
    if (!damageFlash) return;
    setFlashActive(true);
    const timer = setTimeout(() => setFlashActive(false), 1000);
    return () => clearTimeout(timer);
  }, [damageFlash]);

  useEffect(() => {
    if (!isDM) return;
    fetch("/api/admin/users", { headers: authHeaders(token) })
      .then((res) => res.json())
      .then((data) => setPlayers((data.users || []).filter((u) => u.role === "Player")))
      .catch(() => {});
    fetch("/api/mechas", { headers: authHeaders(token) })
      .then((res) => res.json())
      .then((data) => setMechas(data.mechas || []))
      .catch(() => {});
    fetch("/api/npc-templates", { headers: authHeaders(token) })
      .then((res) => res.json())
      .then((data) => setNpcTemplates((data.templates || []).filter((t) => t.combatReady !== false)))
      .catch(() => {});
  }, [isDM, token]);

  // DM Assistants, for "who plays this NPC" (the DM's picker, everyone's label).
  useEffect(() => {
    if (!seesAll) return;
    fetch("/api/admin/users", { headers: authHeaders(token) })
      .then((res) => res.json())
      .then((data) =>
        setAssistants((data.users || []).filter((u) => u.role === "DM Assistant").map((u) => ({ id: u.id, name: u.username })))
      )
      .catch(() => {});
  }, [seesAll, token]);

  useEffect(() => {
    if (!isDM) return;
    fetch("/api/grunt-templates", { headers: authHeaders(token) })
      .then((res) => res.json())
      .then((data) => setGruntTemplates(data.templates || []))
      .catch(() => {});
  }, [isDM, token, gruntTemplatesUpdate]);

  useEffect(() => {
    const slugUrl = seesAll ? "/api/slugs" : "/api/slugs/me";
    const blasterUrl = seesAll ? "/api/blasters" : "/api/blasters/me";
    fetch(slugUrl, { headers: authHeaders(token) })
      .then((res) => res.json())
      .then((data) => setAllSlugs(data.slugs || []))
      .catch(() => {});
    fetch(blasterUrl, { headers: authHeaders(token) })
      .then((res) => res.json())
      .then((data) => setAllBlasters(data.blasters || []))
      .catch(() => {});
    fetch(seesAll ? "/api/mods" : "/api/mods/me", { headers: authHeaders(token) })
      .then((res) => res.json())
      .then((data) => setAllMods(data.mods || []))
      .catch(() => {});
    fetch(seesAll ? "/api/equipment" : "/api/equipment/me", { headers: authHeaders(token) })
      .then((res) => res.json())
      .then((data) => setAllEquipment(data.equipment || []))
      .catch(() => {});
    // gearChanged: an NPC was just kitted out. Its per-row slug/blaster
    // broadcasts arrive as a burst the live state can't hold (only the last
    // survives), so refetch everything instead of trusting them.
    // partyHealed: Heal All refills every slug's pips in one burst, same story.
    // equipmentChanged: an ammo belt resized a magazine (and may have unloaded slugs).
  }, [seesAll, token, gearChanged, partyHealed, equipmentChanged]);

  // A fired slug earned loyalty: refetch the slugs (slug-updated is a single
  // slot, so a dual shot's pair could drop one) so the fill and, for the DM,
  // the shot counts are current.
  const { slugLoyaltyChanged } = useLiveState();
  const loyaltyChangeAt = slugLoyaltyChanged && (seesAll || slugLoyaltyChanged.userId === user?.id) ? slugLoyaltyChanged.at : null;
  useEffect(() => {
    if (!loyaltyChangeAt || !token) return;
    fetch(seesAll ? "/api/slugs" : "/api/slugs/me", { headers: authHeaders(token) })
      .then((res) => res.json())
      .then((data) => setAllSlugs(data.slugs || []))
      .catch(() => {});
  }, [loyaltyChangeAt, seesAll, token]);

  useEffect(() => {
    if (!slugUpdate) return;
    if (!seesAll && slugUpdate.userId !== user?.id) return;
    setAllSlugs((prev) => {
      if (!slugUpdate.slug) return prev.filter((s) => s.id !== slugUpdate.slugId);
      const exists = prev.some((s) => s.id === slugUpdate.slug.id);
      return exists ? prev.map((s) => (s.id === slugUpdate.slug.id ? slugUpdate.slug : s)) : [...prev, slugUpdate.slug];
    });
  }, [slugUpdate, seesAll, user]);

  useEffect(() => {
    if (!blasterUpdate) return;
    if (!seesAll && blasterUpdate.userId !== user?.id) return;
    setAllBlasters((prev) => {
      if (!blasterUpdate.blaster) return prev.filter((b) => b.id !== blasterUpdate.blasterId);
      const exists = prev.some((b) => b.id === blasterUpdate.blaster.id);
      return exists ? prev.map((b) => (b.id === blasterUpdate.blaster.id ? blasterUpdate.blaster : b)) : [...prev, blasterUpdate.blaster];
    });
  }, [blasterUpdate, seesAll, user]);

  // Keeps the Range Finder / dual-shot / speed-bonus mod checks live when a
  // mod is equipped or removed mid-battle, instead of only on page load.
  useEffect(() => {
    if (!modUpdate) return;
    if (!seesAll && modUpdate.userId !== user?.id) return;
    setAllMods((prev) => {
      if (!modUpdate.mod) return prev.filter((m) => m.id !== modUpdate.modId);
      const exists = prev.some((m) => m.id === modUpdate.mod.id);
      return exists ? prev.map((m) => (m.id === modUpdate.mod.id ? modUpdate.mod : m)) : [...prev, modUpdate.mod];
    });
  }, [modUpdate, seesAll, user]);

  // Everyone in the current phase who still has a turn to take. Teammates next
  // to each other in the initiative order act at the same time.
  const activeIds = useMemo(
    () => encounter?.activeCombatantIds ?? (encounter?.activeCombatantId != null ? [encounter.activeCombatantId] : []),
    [encounter?.activeCombatantIds, encounter?.activeCombatantId]
  );
  const activeIdsKey = activeIds.join(",");

  const myCombatant = useMemo(
    () => encounter?.combatants.find((c) => c.kind === "character" && c.refUserId === user?.id) || null,
    [encounter, user]
  );

  useEffect(() => {
    if (!encounter) return;
    if (!isDM && assistantMode) {
      // A DM Assistant drives the NPCs handed to them: whichever of theirs is
      // up now, or the one they last picked (roster click) while none is.
      const mine = encounter.combatants.filter((c) => c.kind === "npc" && c.controllerUserId === user?.id);
      const current = mine.find((c) => c.id === actingId);
      const up = mine.filter((c) => activeIds.includes(c.id));
      if (current && (up.length === 0 || up.includes(current))) return;
      setActingId((up[0] ?? mine[0])?.id ?? null);
      return;
    }
    if (!isDM) {
      // When it's this player's own unmounted mecha's turn, hand them the
      // mecha's controls (move + End Turn); otherwise they drive their
      // character. A ridden mecha never gets its own turn (server skips it).
      // Teammates in a row act together, so their mecha can be up alongside
      // them -- the character keeps the controls while they still have a turn.
      const active =
        myCombatant && activeIds.includes(myCombatant.id)
          ? null
          : encounter.combatants.find(
              (c) =>
                activeIds.includes(c.id) &&
                c.kind === "mecha" &&
                c.data?.ownerUserId === user?.id &&
                !encounter.combatants.some((r) => r.mountedOn === c.id)
            );
      setActingId(active ? active.id : myCombatant?.id ?? null);
      return;
    }
    if (actingId && encounter.combatants.some((c) => c.id === actingId)) return;
    setActingId(encounter.activeCombatantId ?? encounter.combatants[0]?.id ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [encounter, isDM, myCombatant, user]);

  const actingCombatant = encounter?.combatants.find((c) => c.id === actingId) || null;
  const actingIdRef = useRef(actingId);
  actingIdRef.current = actingId;

  // The DM follows the turn: when it moves on (End Turn, or a player ending
  // theirs) and the DM was controlling whoever just finished, switch them to
  // whoever is up now. If they'd deliberately picked someone else, leave it.
  const prevActiveRef = useRef([]);
  useEffect(() => {
    const prev = prevActiveRef.current;
    prevActiveRef.current = activeIds;
    if (!isDM || activeIds.length === 0 || prev.length === 0) return;
    const cur = actingIdRef.current;
    // Only move the DM along if the combatant they were driving just finished
    // (or the phase changed under them) -- a teammate wrapping up mid-phase
    // shouldn't yank them off whoever they're still playing.
    if (cur != null && prev.includes(cur) && !activeIds.includes(cur)) {
      setActingId(activeIds[0]);
      setMode(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIdsKey, isDM]);

  // Spare slug pods for the character being played (null for NPCs/grunts --
  // they have infinite pods and never see the pod UI). A reload that finds a
  // slug whose pod was shattered by a misfire spends one of these.
  const podUserId = actingCombatant?.kind === "character" ? actingCombatant.refUserId : null;
  const [pods, setPods] = useState(null);
  useEffect(() => {
    if (podUserId == null) {
      setPods(null);
      return undefined;
    }
    let cancelled = false;
    const url = isDM ? `/api/characters/${podUserId}` : "/api/characters/me";
    fetch(url, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.json())
      .then((b) => {
        if (!cancelled && Number.isInteger(b.character?.pods)) setPods(b.character.pods);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [podUserId, isDM, token, marketChanged, tradeCompleted]);
  useEffect(() => {
    if (podsUpdate && podsUpdate.userId === podUserId) setPods(podsUpdate.pods);
  }, [podsUpdate, podUserId]);

  // Every slug loaded into the active weapon, regardless of whether it's
  // actually ready to fire right now -- one still counting down its
  // return-to-hand cooldown, or one that's simply out of charge, is still
  // shown (CombatSlugPanel dims it and marks why) rather than disappearing.
  const eligibleSlugs = useMemo(() => {
    if (!actingCombatant || (actingCombatant.kind !== "character" && actingCombatant.kind !== "npc")) return [];
    const activeSlot = actingCombatant.data?.activeWeaponSlot ?? 0;
    return allSlugs
      .filter((s) => {
        const owned =
          actingCombatant.kind === "character"
            ? s.userId === actingCombatant.refUserId
            : s.ownerCombatantId === actingCombatant.id;
        if (!owned) return false;
        if (!s.equippedBlasterId) return false;
        const blaster = allBlasters.find((b) => b.id === s.equippedBlasterId);
        if (!blaster || blaster.equipSlot == null) return false;
        // Only characters carry two weapon slots -- an NPC's single loadout
        // has no "other" slot to be holstered in.
        if (actingCombatant.kind === "character" && blaster.equipSlot !== activeSlot) return false;
        return true;
      })
      // Magazine-slot order, so the panel (and its 1-9 hotkeys) matches the
      // loadout screen and the counter-clash prompt.
      .sort((a, b) => (a.magazineSlot ?? 99) - (b.magazineSlot ?? 99) || a.id - b.id);
  }, [actingCombatant, allSlugs, allBlasters]);

  // The weapon in the *other* slot (characters only): its blaster and the slugs
  // loaded in it, shown read-only in a small side panel so a Switch Weapon
  // decision can see what's waiting there and how long its cooldowns have left.
  const holstered = useMemo(() => {
    if (!actingCombatant || actingCombatant.kind !== "character") return null;
    const activeSlot = actingCombatant.data?.activeWeaponSlot ?? 0;
    const blaster = allBlasters.find(
      (b) => b.userId === actingCombatant.refUserId && b.equipSlot != null && b.equipSlot !== activeSlot
    );
    if (!blaster) return null;
    const slugs = allSlugs
      .filter((s) => s.userId === actingCombatant.refUserId && s.equippedBlasterId === blaster.id)
      .sort((a, b) => (a.magazineSlot ?? 99) - (b.magazineSlot ?? 99) || a.id - b.id);
    return { blaster, slugs };
  }, [actingCombatant, allSlugs, allBlasters]);

  // The active weapon's base type -- lets the slug panel show a Gatling's
  // reduced shot AP cost (see BASE_TYPE_EFFECT_NOTES / server itemRules.js).
  const activeBlasterBaseType = useMemo(() => {
    if (!actingCombatant || (actingCombatant.kind !== "character" && actingCombatant.kind !== "npc")) return null;
    const activeSlot = actingCombatant.data?.activeWeaponSlot ?? 0;
    const blaster = allBlasters.find((b) => {
      const owned =
        actingCombatant.kind === "character"
          ? b.userId === actingCombatant.refUserId
          : b.ownerCombatantId === actingCombatant.id;
      if (!owned || b.equipSlot == null) return false;
      return actingCombatant.kind === "character" ? b.equipSlot === activeSlot : true;
    });
    return blaster?.baseType ?? null;
  }, [actingCombatant, allBlasters]);

  // Drives the hotbar's Switch Weapon button: which slot is active now, and
  // whether the character actually has a blaster equipped in the *other*
  // slot to switch to (nothing to do if their secondary is empty).
  const weaponSwitch = useMemo(() => {
    if (!actingCombatant || actingCombatant.kind !== "character") return null;
    const activeSlot = actingCombatant.data?.activeWeaponSlot ?? 0;
    const otherSlot = activeSlot === 0 ? 1 : 0;
    const hasOther = allBlasters.some((b) => b.userId === actingCombatant.refUserId && b.equipSlot === otherSlot);
    return { activeSlot, otherSlot, hasOther };
  }, [actingCombatant, allBlasters]);

  // Drives the hotbar's Melee button: the melee weapon in the acting character's
  // Secondary slot (see server/src/equipmentRules.js). Hit roll is d20 + STR
  // (+ the weapon's accuracy), damage is the weapon's damage x STR when STR is positive, + STR otherwise, min 1.
  const meleeInfo = useMemo(() => {
    if (!actingCombatant || actingCombatant.kind !== "character") return null;
    const weapon = allEquipment.find(
      (e) => e.userId === actingCombatant.refUserId && e.kind === "melee" && e.equipSlot === 1
    );
    if (!weapon) return null;
    const strMod = actingCombatant.data?.strMod ?? null;
    return {
      weapon,
      apCost: weapon.apCost,
      reach: weapon.reach,
      strMod,
      damage: strMod == null ? null : meleeDamageFor(weapon.damage, strMod),
    };
  }, [actingCombatant, allEquipment]);

  // Drives the hotbar's Reload button: the active weapon's reload AP cost and
  // how many of this combatant's slugs have returned to hand but aren't
  // chambered (loaded === false, cooldown done). Mirrors the server's
  // /actions/reload targeting.
  const reloadInfo = useMemo(() => {
    if (!actingCombatant || (actingCombatant.kind !== "character" && actingCombatant.kind !== "npc")) return null;
    const activeSlot = actingCombatant.data?.activeWeaponSlot ?? 0;
    const activeBlaster = allBlasters.find((b) => {
      const owned =
        actingCombatant.kind === "character"
          ? b.userId === actingCombatant.refUserId
          : b.ownerCombatantId === actingCombatant.id;
      if (!owned || b.equipSlot == null) return false;
      return actingCombatant.kind === "character" ? b.equipSlot === activeSlot : true;
    });
    if (!activeBlaster) return null;
    const waiting = allSlugs.filter(
      (s) => s.equippedBlasterId === activeBlaster.id && s.loaded === false && (s.cooldownTurnsLeft || 0) === 0
    );
    // A slug whose pod was destroyed needs a spare pod to go back in (players
    // only); how many can be covered is capped by the pods on hand.
    const needsPod = pods == null ? 0 : waiting.filter((s) => s.podBroken).length;
    const podless = Math.max(0, needsPod - (pods ?? 0));
    const equippedMods = allMods.filter((m) => m.equippedBlasterId === activeBlaster.id);
    return { apCost: reloadApCostFor(effectiveReloadApCost(activeBlaster, equippedMods), combatantSkillMod(actingCombatant, "sleightOfHand")) + gearReloadAp(actingCombatant), pending: waiting.length - podless, noPods: podless };
  }, [actingCombatant, allBlasters, allSlugs, allMods, pods]);

  // Wall Vault (6 AP minus Acrobatics, NPCs use DEX) and Wall Run (flat 2 AP,
  // slides further with Acrobatics) -- both only offered right next to a wall.
  // Mirrors server planWallVault / planWallRun -- preview only.
  const wallInfo = useMemo(() => {
    if (!actingCombatant || (actingCombatant.kind !== "character" && actingCombatant.kind !== "npc")) return null;
    const mod = combatantSkillMod(actingCombatant, "acrobatics");
    const nearWall = (encounter?.walls || []).some((w) => {
      const dx = w.x2 - w.x1;
      const dy = w.y2 - w.y1;
      const lenSq = dx * dx + dy * dy;
      if (lenSq < 1e-9) return false;
      const t = Math.max(0, Math.min(1, ((actingCombatant.x - w.x1) * dx + (actingCombatant.y - w.y1) * dy) / lenSq));
      return Math.hypot(actingCombatant.x - (w.x1 + t * dx), actingCombatant.y - (w.y1 + t * dy)) <= WALL_VAULT_RANGE;
    });
    return {
      vaultApCost: wallVaultApCost(mod),
      runApCost: WALL_RUN_AP_COST,
      runDistance: wallRunDistance(mod),
      nearWall,
      skilled: mod > 0,
    };
  }, [actingCombatant, encounter]);

  // Skill actions beyond Wall Vault / Wall Run: Hide (Stealth), Intimidate, First Aid
  // (Medicine). Stealth / Intimidation need a positive modifier; Hide also
  // needs nobody hostile within HIDE_RANGE. Mirrors the server's checks.
  const skillActionInfo = useMemo(() => {
    if (!actingCombatant || (actingCombatant.kind !== "character" && actingCombatant.kind !== "npc")) return null;
    const foesNearby = (encounter?.combatants || []).some(
      (c) =>
        c.id !== actingCombatant.id &&
        c.kind !== "decoy" &&
        !c.unconscious &&
        !c.disabled &&
        !areAllies(actingCombatant, c) &&
        Math.hypot(c.x - actingCombatant.x, c.y - actingCombatant.y) <= HIDE_RANGE
    );
    return {
      hide: { apCost: HIDE_AP_COST, skilled: combatantSkillMod(actingCombatant, "stealth") > 0, foesNearby, tried: !!actingCombatant.statusEffects?.hideTried },
      intimidate: { apCost: INTIMIDATE_AP_COST, skilled: combatantSkillMod(actingCombatant, "intimidation") > 0 },
      firstAid: { apCost: firstAidApCost(combatantSkillMod(actingCombatant, "medicine")) },
    };
  }, [actingCombatant, encounter]);

  const rangeRing = useMemo(() => {
    // An armed melee swing shows its reach, for everyone -- there's no Range Finder to own.
    if (actingCombatant && mode?.type === "melee" && meleeInfo) {
      return { x: actingCombatant.x, y: actingCombatant.y, r: meleeInfo.reach };
    }
    if (!actingCombatant || mode?.type !== "shoot") return null;
    const slug = allSlugs.find((s) => s.id === mode.slugId);
    if (!slug) return null;
    const blaster = allBlasters.find((b) => b.id === slug.equippedBlasterId);
    if (!blaster) return null;
    // Players only see it if the firing weapon has a Range Finder mod
    // equipped (same check dualInfoFor uses for grantsDualShot). The DM
    // always sees it, for characters and NPCs alike.
    const hasRangeFinder = allMods.some((m) => m.equippedBlasterId === blaster.id && m.grantsRangeFinder);
    if (!isDM && !hasRangeFinder) return null;
    // Mirrors the server's combinedRange = blaster.range + type's range --
    // the two stack. The air can trim the type's part (vacuum Air, thin air).
    return { x: actingCombatant.x, y: actingCombatant.y, r: blaster.range + atmosphereTypeRange(slug.type, encounter?.atmosphere) };
  }, [actingCombatant, mode, meleeInfo, allSlugs, allBlasters, allMods, isDM, encounter?.atmosphere]);

  // An armed Attack can be fired anywhere: this is what the map needs to preview
  // where it would land (see AimPreview).
  const aim = useMemo(() => {
    if (!actingCombatant || mode?.type !== "shoot" || (mode.actionType && mode.actionType !== "attack")) return null;
    const slug = allSlugs.find((s) => s.id === mode.slugId);
    const partner = mode.partnerSlugId ? allSlugs.find((s) => s.id === mode.partnerSlugId) : null;
    return {
      shooterId: actingCombatant.id,
      profile: aimProfile(slug, partner, actingCombatant),
      color: typeColor(slug?.type),
      // Only when this viewer is allowed to see it (the DM, or a Range Finder).
      range: rangeRing?.r ?? null,
    };
  }, [mode, actingCombatant, allSlugs, rangeRing]);

  // Clicking open ground fires now, so cancelling is Escape, right-click or the
  // hotbar's Cancel button.
  const aimActive = Boolean(aim);
  useEffect(() => {
    if (!aimActive) return undefined;
    function onKey(e) {
      // A counter prompt owns Escape while it's up.
      if (e.key !== "Escape" || document.body.dataset.counterPromptOpen) return;
      setMode(null);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [aimActive]);

  // While "Mount" is armed, show how close you have to be -- a ring at
  // MOUNT_RANGE around the character, with every in-range mecha highlighted
  // (CombatMap does the per-token highlight from this).
  const mountRing = useMemo(() => {
    if (!actingCombatant || mode?.type !== "mount") return null;
    return { x: actingCombatant.x, y: actingCombatant.y, r: MOUNT_RANGE };
  }, [actingCombatant, mode]);

  // Make Wall / Build Bridge are placed, not just aimed: while one is armed the map shows a
  // ghost of the structure at the cursor, which can be turned (Q / E / R, the hotbar buttons,
  // Shift + wheel) before the shot is fired. `mode.rotation` is the turn in degrees on top of
  // the way the shot travels -- see buildPlacement.js.
  const placement = useMemo(() => {
    const kind = mode?.type === "shoot" ? PLACEMENT_KINDS[mode.actionType] : null;
    if (!kind || !actingCombatant) return null;
    const slug = allSlugs.find((s) => s.id === mode.slugId);
    return {
      kind,
      shooter: { x: actingCombatant.x, y: actingCombatant.y },
      tier: slug?.loyaltyTier ?? 1,
      color: typeColor(slug?.type),
      // Only clamp to the weapon's reach when this viewer is allowed to see it (the DM, or a Range Finder).
      range: rangeRing?.r ?? null,
      rotation: mode.rotation || 0,
    };
  }, [mode, actingCombatant, allSlugs, rangeRing]);

  const rotatePlacement = useCallback((deltaDeg) => {
    setMode((m) => {
      if (m?.type !== "shoot" || !PLACEMENT_KINDS[m.actionType]) return m;
      return { ...m, rotation: deltaDeg === null ? 0 : normalizeAngle((m.rotation || 0) + deltaDeg) };
    });
  }, []);

  const placementActive = Boolean(placement);
  useEffect(() => {
    if (!placementActive) return undefined;
    function onKey(e) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target;
      if (t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      const step = e.shiftKey ? ROTATE_FINE_STEP : ROTATE_STEP;
      const key = e.key.toLowerCase();
      if (key === "q") rotatePlacement(-step);
      else if (key === "e") rotatePlacement(step);
      else if (key === "r") rotatePlacement(ROTATE_QUARTER);
      else if (key === "0") rotatePlacement(null);
      else return;
      e.preventDefault();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [placementActive, rotatePlacement]);

  // The mecha the acting character is riding, if any -- drives the hotbar's
  // dual AP display and the Ram button's enable state.
  const mountedMecha = useMemo(() => {
    if (!encounter || actingCombatant?.mountedOn == null) return null;
    return encounter.combatants.find((c) => c.id === actingCombatant.mountedOn) || null;
  }, [encounter, actingCombatant]);

  // Players don't have to click End Turn once there's nothing left to do: when
  // their combatant is out of AP (a rider also needs the mecha's AP spent, since
  // moving drives it on that) or has been knocked down mid-turn, the turn ends
  // by itself after a beat so the last action's result can land first. The DM
  // keeps manual control of whoever they're running.
  const autoEndedRef = useRef(null);
  useEffect(() => {
    if (!encounter || isDM || !actingCombatant || !activeIds.includes(actingCombatant.id)) return undefined;
    const down = actingCombatant.unconscious || actingCombatant.disabled;
    const spent =
      (actingCombatant.currentAp ?? 0) <= 0 && (!mountedMecha || (mountedMecha.currentAp ?? 0) <= 0);
    if (!down && !spent) return undefined;
    const turnKey = `${actingCombatant.id}:${encounter.round}:${encounter.activeTurnIndex}`;
    if (autoEndedRef.current === turnKey) return undefined;
    const timer = setTimeout(async () => {
      autoEndedRef.current = turnKey;
      setMode(null);
      try {
        applyEncounter(await postJson(token, "/api/combat/actions/end-turn", { combatantId: actingCombatant.id }));
      } catch (err) {
        setError(err.message);
      }
    }, 700);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [encounter, isDM, actingCombatant, activeIdsKey, mountedMecha]);

  // Which mod-granted modes the ridden mecha has, and the one it's in now.
  const modeInfo = useMemo(() => {
    if (!mountedMecha) return null;
    return { modes: mountedMecha.data?.modes || [], current: mountedMecha.data?.mode ?? null };
  }, [mountedMecha]);

  // Whether there's any mecha this combatant could actually mount -- a live
  // (non-disabled) one they own is in the fight. Nothing to mount => the
  // Mount button stays disabled. NPCs (no refUserId) keep the old behaviour;
  // the DM can put them on any mecha.
  const hasMountableMecha = useMemo(() => {
    if (!encounter || !actingCombatant) return false;
    return encounter.combatants.some(
      (c) =>
        c.kind === "mecha" &&
        !c.disabled &&
        (actingCombatant.refUserId == null || c.data?.ownerUserId === actingCombatant.refUserId)
    );
  }, [encounter, actingCombatant]);

  // A mounted rider moves at their mecha's speed and spends the mecha's AP; a
  // lone mecha covers a character's walk times its own speed. Mirrors the
  // server's /actions/move math -- preview only.
  const estimateApCost = useCallback(
    (combatant, dist, from, to) => {
      const water = makeWaterSet(encounter?.water);
      let vehicle = null;
      if (combatant.kind === "mecha") vehicle = combatant;
      else if (combatant.mountedOn != null) vehicle = encounter?.combatants.find((c) => c.id === combatant.mountedOn) || null;
      let speedPerAp;
      let mode = null;
      if (vehicle) {
        mode = vehicle.data?.mode ?? null;
        const inWater = isWaterAt(water, { x: vehicle.x, y: vehicle.y }, encounter?.bridges);
        speedPerAp = MOVE_SPEED_PER_AP * Math.max(1, vehicle.data?.speed || 1) * modeMechaSpeedFactor(mode, inWater);
      } else {
        speedPerAp = moveSpeedPerAp(combatantSkillMod(combatant, "athletics")) * gearMoveMult(combatant) * walkMultOf(encounter?.atmosphere);
      }
      if (from && to) return pathApCost(from, to, water, speedPerAp, modeIgnoresWater(mode), vehicle ? undefined : WATER_FOOT_COST_MULT, encounter?.bridges);
      return Math.max(1, Math.ceil(dist / speedPerAp));
    },
    [encounter]
  );

  // Every mutating call below applies its own response's `encounter` to
  // local state directly, rather than waiting on the websocket echo to come
  // back around. The broadcast still updates everyone *else* watching the
  // encounter; this just guarantees the acting client's own view updates
  // immediately, every time, with no dependency on ws delivery timing.
  function applyEncounter(data) {
    if (data?.encounter) setEncounter(data.encounter);
  }

  async function handleCreate(name) {
    const data = await postJson(token, "/api/combat/encounters", { name });
    setEncounter(data.encounter);
  }

  async function handleAddCombatant(payload) {
    setError(null);
    try {
      applyEncounter(await postJson(token, `/api/combat/encounters/${encounter.id}/combatants`, payload));
    } catch (err) {
      setError(err.message);
      throw err;
    }
  }

  async function handleStart() {
    setError(null);
    try {
      applyEncounter(await postJson(token, `/api/combat/encounters/${encounter.id}/start`));
    } catch (err) {
      setError(err.message);
    }
  }

  // Scraps a still-staging encounter (no battle report -- nothing was fought).
  async function handleCancelEncounter() {
    if (!window.confirm("Cancel this encounter? Everything placed on the map will be discarded.")) return;
    setError(null);
    try {
      await del(token, `/api/combat/encounters/${encounter.id}`);
      setEncounter(null);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleEndEncounter() {
    setError(null);
    try {
      await postJson(token, `/api/combat/encounters/${encounter.id}/end`);
      setEncounter(null);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleAddWall(w) {
    setError(null);
    try {
      applyEncounter(await postJson(token, `/api/combat/encounters/${encounter.id}/walls`, w));
    } catch (err) {
      setError(err.message);
    }
  }

  async function handlePaintWater(cells, paint) {
    setError(null);
    try {
      applyEncounter(await patchJson(token, `/api/combat/encounters/${encounter.id}/water`, { cells, paint }));
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleMapUpdate(patch) {
    setError(null);
    try {
      applyEncounter(await patchJson(token, `/api/combat/encounters/${encounter.id}/map`, patch));
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleSetAboard(aboard) {
    setError(null);
    try {
      applyEncounter(await patchJson(token, `/api/combat/encounters/${encounter.id}/aboard`, { aboard }));
    } catch (err) {
      setError(err.message);
      throw err;
    }
  }

  async function handleResizeMap(meters) {
    setError(null);
    try {
      applyEncounter(await patchJson(token, `/api/combat/encounters/${encounter.id}/size`, { meters }));
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleRemoveWall(wallId) {
    setError(null);
    try {
      applyEncounter(await del(token, `/api/combat/encounters/${encounter.id}/walls/${wallId}`));
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleSetTeam(id, team) {
    setError(null);
    try {
      applyEncounter(await patchJson(token, `/api/combat/encounters/${encounter.id}/combatants/${id}/team`, { team }));
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleRemoveCombatant(id) {
    setError(null);
    try {
      applyEncounter(await del(token, `/api/combat/encounters/${encounter.id}/combatants/${id}`));
    } catch (err) {
      setError(err.message);
    }
  }

  // DM rescue: someone got shoved somewhere they can't walk back from.
  async function handleResetPosition(id) {
    setError(null);
    try {
      applyEncounter(await postJson(token, `/api/combat/encounters/${encounter.id}/combatants/${id}/reset-position`, {}));
    } catch (err) {
      setError(err.message);
    }
  }

  // DM: hand an NPC/grunt's counter windows to the server (see server/src/autoCounter.js).
  async function handleToggleAutoCounter(id, enabled) {
    setError(null);
    try {
      applyEncounter(await patchJson(token, `/api/combat/encounters/${encounter.id}/combatants/${id}/auto-counter`, { enabled }));
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleBulkAutoCounter(scope, enabled) {
    setError(null);
    try {
      applyEncounter(await patchJson(token, `/api/combat/encounters/${encounter.id}/auto-counter`, { scope, enabled }));
    } catch (err) {
      setError(err.message);
    }
  }

  async function handlePullNpc(payload) {
    setError(null);
    try {
      applyEncounter(await postJson(token, `/api/combat/encounters/${encounter.id}/npc-combatants`, payload));
    } catch (err) {
      setError(err.message);
      throw err;
    }
  }

  async function handlePullGrunt(payload) {
    setError(null);
    try {
      applyEncounter(await postJson(token, `/api/combat/encounters/${encounter.id}/grunt-combatants`, payload));
    } catch (err) {
      setError(err.message);
      throw err;
    }
  }

  function handleRosterRowClick(combatant) {
    const mine = combatant.kind === "npc" && combatant.controllerUserId === user?.id;
    if (!isDM && !mine) return;
    setActingId(combatant.id);
    setMode(null);
  }

  async function handleAssignController(combatantId, userId) {
    setError(null);
    try {
      applyEncounter(
        await patchJson(token, `/api/combat/encounters/${encounter.id}/combatants/${combatantId}/controller`, { userId })
      );
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleRevive(id) {
    setError(null);
    try {
      applyEncounter(await postJson(token, "/api/combat/actions/revive", { combatantId: id }));
    } catch (err) {
      setError(err.message);
    }
  }

  function cancelMode() {
    setMode(null);
  }

  async function runAction(name) {
    if (!actingCombatant) return;
    setError(null);
    try {
      if (name === "hunker-down") {
        // Patch Up burns *all* remaining AP -- confirm first if there's more
        // than one to lose, so a stray click doesn't end the turn.
        if ((actingCombatant.currentGrit ?? 0) >= hunkerGritCap(actingCombatant.maxGrit)) {
          setError("Patch Up can't heal you above 50% Grit.");
          return;
        }
        if ((actingCombatant.currentAp ?? 0) > 1) {
          setHunkerConfirm({
            ap: actingCombatant.currentAp,
            conMod: actingCombatant.data?.conMod ?? 0,
            currentGrit: actingCombatant.currentGrit ?? 0,
            maxGrit: actingCombatant.maxGrit ?? 0,
          });
          return;
        }
        applyEncounter(await postJson(token, "/api/combat/actions/hunker-down", { combatantId: actingCombatant.id }));
      } else if (name === "end-turn") {
        const data = await postJson(token, "/api/combat/actions/end-turn", { combatantId: actingCombatant.id });
        applyEncounter(data);
        // Clicking End Turn always hands the DM the next combatant, even if
        // they'd been controlling someone out of turn.
        if (isDM && data?.encounter?.activeCombatantId != null) {
          setActingId(data.encounter.activeCombatantId);
          setMode(null);
        }
      } else if (name === "dismount") {
        applyEncounter(await postJson(token, "/api/combat/actions/dismount", { combatantId: actingCombatant.id }));
      } else if (name === "switch-weapon") {
        applyEncounter(await postJson(token, "/api/combat/actions/switch-weapon", { combatantId: actingCombatant.id }));
      } else if (name === "mode-off" || name.startsWith("mode-")) {
        applyEncounter(
          await postJson(token, "/api/combat/actions/mecha-mode", {
            combatantId: actingCombatant.id,
            mode: name === "mode-off" ? null : name.slice(5),
          })
        );
      } else if (name === "hide") {
        applyEncounter(await postJson(token, "/api/combat/actions/hide", { combatantId: actingCombatant.id }));
      } else if (name === "wall-vault") {
        await slideAlongWall("wall-vault", actingCombatant.id);
      } else if (name === "reload") {
        applyEncounter(await postJson(token, "/api/combat/actions/reload", { combatantId: actingCombatant.id }));
      }
    } catch (err) {
      setError(err.message);
    }
  }

  // Wall Vault / Wall Run: POST it, then give the runner's token the slow slide
  // while it travels. `body` carries Wall Run's chosen direction.
  async function slideAlongWall(action, runnerId, body = {}) {
    applyEncounter(await postJson(token, `/api/combat/actions/${action}`, { combatantId: runnerId, ...body }));
    setWallRunId(runnerId);
    setTimeout(() => setWallRunId((cur) => (cur === runnerId ? null : cur)), 1100);
  }

  async function confirmHunker() {
    setHunkerConfirm(null);
    if (!actingCombatant) return;
    setError(null);
    try {
      applyEncounter(await postJson(token, "/api/combat/actions/hunker-down", { combatantId: actingCombatant.id }));
    } catch (err) {
      setError(err.message);
    }
  }

  // Fires the armed slug. Disarms first, so a second click while the request is
  // still in flight can't fire it twice.
  async function fireArmedSlug(extra) {
    const armed = mode;
    setError(null);
    setMode(null);
    try {
      applyEncounter(
        await postJson(token, "/api/combat/actions/shoot", {
          attackerId: actingCombatant.id,
          slugId: armed.slugId,
          actionType: armed.actionType || "attack",
          ...extra,
          ...(armed.effectChoice ? { effectChoice: armed.effectChoice } : {}),
          ...(armed.megaMorph ? { megaMorph: true } : {}),
          ...(armed.partnerSlugId ? { partnerSlugId: armed.partnerSlugId } : {}),
        })
      );
    } catch (err) {
      setError(err.message);
    }
  }

  // Break Wall / Make Wall / Build Bridge / Grapple / Summon always aim at a map point.
  const isPointAction = () => Boolean(mode?.actionType) && mode.actionType !== "attack";
  const shootAtSpot = (point) =>
    fireArmedSlug({ targetPoint: point, ...(placement ? { buildAngle: facingFor(placement.shooter, point, placement.rotation) } : {}) });
  // An Attack: at a combatant (dead on, or clipping them from one side) or at open ground.
  const attackAt = (shot) => fireArmedSlug({ aimPoint: shot.point, ...(shot.target ? { targetId: shot.target.id } : {}) });

  async function handleBackgroundClick(point, shot) {
    // Wall Run is aimed by clicking along the wall: the end nearest the click
    // is the way the runner slides.
    if (mode?.type === "wall-run" && actingCombatant) {
      setError(null);
      try {
        await slideAlongWall("wall-run", actingCombatant.id, { targetPoint: point });
      } catch (err) {
        setError(err.message);
      }
      setMode(null);
      return;
    }
    if (mode?.type === "shoot" && actingCombatant) {
      if (isPointAction()) await shootAtSpot(point);
      else if (shot) await attackAt(shot);
      return;
    }
    if (mode) setMode(null);
  }

  function isDraggable(combatant) {
    if (!encounter) return false;
    if (isDM) return true;
    if (encounter.status !== "active") return false;
    if (combatant.id !== actingCombatant?.id) return false;
    if (combatant.kind === "character" && combatant.refUserId === user?.id) return true;
    // An NPC the DM handed to this DM Assistant.
    if (combatant.kind === "npc" && combatant.controllerUserId === user?.id) return true;
    // Your own mecha, on its own turn, only while nobody's riding it.
    if (
      combatant.kind === "mecha" &&
      combatant.data?.ownerUserId === user?.id &&
      !encounter.combatants.some((c) => c.mountedOn === combatant.id)
    ) {
      return true;
    }
    return false;
  }

  // The DM moves NPCs like anyone else mid-fight: through /actions/move, so AP,
  // hazards, ghosts and blooms all apply. Holding Shift on the drop (or any drag
  // outside an active fight, i.e. setup) is a free reposition instead -- no AP,
  // no hazards, no bites.
  async function handleTokenDragEnd(combatant, point, shiftKey = false) {
    setError(null);
    try {
      if (isDM && (shiftKey || encounter.status !== "active")) {
        applyEncounter(
          await patchJson(token, `/api/combat/encounters/${encounter.id}/combatants/${combatant.id}/position`, point)
        );
      } else {
        applyEncounter(await postJson(token, "/api/combat/actions/move", { combatantId: combatant.id, x: point.x, y: point.y }));
      }
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleTokenClick(target, shot) {
    if (mode?.type === "shoot" && actingCombatant) {
      // Clicking a token with a point action armed just aims at that token's spot.
      if (isPointAction()) await shootAtSpot({ x: target.x, y: target.y });
      else if (shot) await attackAt(shot);
      return;
    }
    if (mode?.type === "melee" && actingCombatant) {
      setError(null);
      try {
        applyEncounter(
          await postJson(token, "/api/combat/actions/melee", { attackerId: actingCombatant.id, targetId: target.id })
        );
      } catch (err) {
        setError(err.message);
      }
      setMode(null);
      return;
    }
    if (mode?.type === "mount" && actingCombatant) {
      setError(null);
      try {
        applyEncounter(
          await postJson(token, "/api/combat/actions/mount", { combatantId: actingCombatant.id, mechaCombatantId: target.id })
        );
      } catch (err) {
        setError(err.message);
      }
      setMode(null);
      return;
    }
    if ((mode?.type === "intimidate" || mode?.type === "first-aid") && actingCombatant) {
      setError(null);
      try {
        applyEncounter(
          await postJson(token, `/api/combat/actions/${mode.type}`, { combatantId: actingCombatant.id, targetId: target.id })
        );
      } catch (err) {
        setError(err.message);
      }
      setMode(null);
      return;
    }
    if (mode?.type === "ram") {
      setError(null);
      try {
        applyEncounter(
          await postJson(token, "/api/combat/actions/ram", { mechaCombatantId: mode.mechaId, targetCombatantId: target.id })
        );
      } catch (err) {
        setError(err.message);
      }
      setMode(null);
      return;
    }
    handleRosterRowClick(target);
  }

  // Heads-up to every client that this slug is about to be fired, so they can
  // fetch its art now and have it ready for a counter window (see
  // slugImageCache.js). Fire-and-forget: it changes nothing in combat.
  function announceArmedSlug(slug) {
    if (!actingCombatant || !Number.isInteger(slug?.id)) return;
    postJson(token, "/api/combat/actions/arm-slug", { attackerId: actingCombatant.id, slugId: slug.id }).catch(() => {});
  }

  function handlePickSlug(slug) {
    if (!slug) {
      setMode(null);
      return;
    }
    // Vacuum: nothing to burn in. The server refuses it too; this just says so first.
    if (fireBlocked(encounter?.atmosphere, slug)) {
      setError("Fire slugs can't be fired in a vacuum -- there is nothing to burn.");
      setMode(null);
      return;
    }
    announceArmedSlug(slug);
    // A slug that can also break/make a wall or build a bridge gets a
    // picker for which of those (plus the always-available Attack) it's
    // firing for this shot -- a plain slug skips straight to Attack, same
    // as before.
    // A DM-approved Mega Morph slug gets the same picker, for its extra
    // "Shoot Mega Morph" choice.
    if (slug.breaksWalls || slug.wallMaker || slug.bridgeMaker || slug.grapple || slug.summonsPlant || slug.megaMorphAllowed || dualInfoFor(slug)) {
      setActionPicker(slug);
      return;
    }
    // Perplexus: state your intended effect before you know the target --
    // the server re-validates against whichever pool (enemy debuffs vs self
    // buffs) the eventual target actually calls for, see
    // MindScrambleModal's own comment.
    if (slug.mindScramble) {
      setMindScramblePicker(slug);
      return;
    }
    // Psi: same "state your intent before you know the target" pattern as
    // Perplexus, just a single un-grouped pool (friction_shift is always a
    // debuff, no self-target buff reading).
    if (slug.frictionShift) {
      setFrictionPicker(slug);
      return;
    }
    setMode({ type: "shoot", slugId: slug.id, slugName: slugLabel(slug), actionType: "attack" });
  }

  function handlePickSlugAction(slug, actionType, extra) {
    setActionPicker(null);
    // Dual Shot: an Attack carrying a partner slug (and maybe Mega Morph) --
    // the partner's art is announced too so every client can prefetch it.
    if (actionType === "dual-shot") {
      announceArmedSlug(extra.partnerSlug);
      setMode({
        type: "shoot",
        slugId: slug.id,
        slugName: `${slugLabel(slug)} + ${slugLabel(extra.partnerSlug)}`,
        actionType: "attack",
        partnerSlugId: extra.partnerSlug.id,
        ...(extra.megaMorph ? { megaMorph: true } : {}),
      });
      return;
    }
    // A Mega Morph is an Attack on a slinger with a flag on it -- see the
    // server's /actions/shoot.
    if (actionType === "mega-morph") {
      setMode({ type: "shoot", slugId: slug.id, slugName: slugLabel(slug), actionType: "attack", megaMorph: true });
      return;
    }
    setMode({ type: "shoot", slugId: slug.id, slugName: slugLabel(slug), actionType });
  }

  // Base speed plus any equipped mods' speedBonus -- mirrors the server's
  // blasterEffectiveSpeed (routes/combat.js), so a Mega Morph eligibility
  // preview here never disagrees with what the server will actually enforce.
  function effectiveSpeed(blaster) {
    if (!blaster) return 0;
    const bonus = allMods
      .filter((m) => m.equippedBlasterId === blaster.id)
      .reduce((sum, m) => sum + (m.speedBonus || 0), 0);
    const base = Math.max(1, blaster.speed + bonus);
    const mode = effectiveMode(actingCombatant);
    if (!mode) return base;
    const inWater = isWaterAt(makeWaterSet(encounter?.water), { x: actingCombatant.x, y: actingCombatant.y }, encounter?.bridges);
    return Math.max(1, Math.round(base * modeBlasterSpeedFactor(mode, inWater)));
  }

  // Dual-shot options for a slug, or null if it can't offer any: its weapon
  // must be a Twin Slinger or carry a dual-shot mod, the slug itself must be
  // bonded enough, and at least one other slug must share the weapon.
  // Mirrors the server's blasterCanDualShot/dualShotPairError -- which
  // re-validate everything.
  function dualInfoFor(slug) {
    if (!slug || !canJoinDualShot(slug)) return null;
    const blaster = allBlasters.find((b) => b.id === slug.equippedBlasterId);
    if (!blaster) return null;
    const capable =
      blaster.baseType === DUAL_SHOT_BASE_TYPE || allMods.some((m) => m.equippedBlasterId === blaster.id && m.grantsDualShot);
    if (!capable) return null;
    const partners = eligibleSlugs.filter((s) => s.id !== slug.id && s.equippedBlasterId === slug.equippedBlasterId);
    if (partners.length === 0) return null;
    const speed = effectiveSpeed(blaster);
    const rangeReason = speed < MEGA_MORPH_MIN_SPEED ? `Needs a weapon with a speed of ${MEGA_MORPH_MIN_SPEED}+ (this one has ${speed}).` : null;
    return { partners, rangeReason };
  }

  // Why the picked slug can't Mega Morph right now, or null if it can. Mirrors
  // the server's checks (speed of the weapon it's loaded in, pips remaining).
  function megaBlockedReasonFor(slug) {
    if (!slug?.megaMorphAllowed) return null;
    const blaster = allBlasters.find((b) => b.id === slug.equippedBlasterId);
    const speed = effectiveSpeed(blaster);
    if (speed < MEGA_MORPH_MIN_SPEED) {
      return `Needs a weapon with a speed of ${MEGA_MORPH_MIN_SPEED}+ (this one has ${speed}).`;
    }
    const pips = Array.isArray(slug.energyPips) ? slug.energyPips.filter(Boolean).length : 0;
    if (pips < MEGA_MORPH_PIP_COST) {
      return `Needs ${MEGA_MORPH_PIP_COST} energy pips (this slug has ${pips}).`;
    }
    return null;
  }

  function handlePickMindScrambleEffect(slug, effectChoice) {
    setMindScramblePicker(null);
    setMode({ type: "shoot", slugId: slug.id, slugName: slugLabel(slug), actionType: "attack", effectChoice });
  }

  function handlePickFrictionEffect(slug, effectChoice) {
    setFrictionPicker(null);
    setMode({ type: "shoot", slugId: slug.id, slugName: slugLabel(slug), actionType: "attack", effectChoice });
  }

  if (encounter === undefined) return null;

  if (!encounter) {
    return (
      <>
        <NavBar />
        <div className="combat-page combat-page--empty">
          <Link className="panel-btn panel-btn--ghost combat-reports-link" to="/combat/reports">
            <ScrollIcon weight="bold" /> Battle reports
          </Link>
          {isDM ? (
            <NewEncounterForm onCreate={handleCreate} />
          ) : (
            <div className="panel panel--quiet combat-empty-card">
              <div className="panel-body">
                <p>No encounter in progress. Your Dungeon Master hasn't started combat yet.</p>
              </div>
            </div>
          )}
        </div>
      </>
    );
  }

  if (encounter.status === "setup") {
    const setupTool = drawMode ? "walls" : waterMode || "move";
    function handleToolChange(tool) {
      setDrawMode(tool === "walls");
      setWaterMode(tool === "paint" || tool === "erase" ? tool : null);
    }
    return (
      <>
        <NavBar />
        <div className="combat-page combat-page--setup">
          <CombatSetup
            encounter={encounter}
            isDM={isDM}
            players={players}
            mechas={mechas}
            npcTemplates={npcTemplates}
            gruntTemplates={gruntTemplates}
            error={error}
            tool={setupTool}
            onToolChange={handleToolChange}
            onResizeMap={handleResizeMap}
            onSetAboard={handleSetAboard}
            onAddCombatant={handleAddCombatant}
            onPullNpc={handlePullNpc}
            onPullGrunt={handlePullGrunt}
            onSetTeam={handleSetTeam}
            onRemove={handleRemoveCombatant}
            assistants={assistants}
            onAssignController={handleAssignController}
            onStart={handleStart}
            onCancel={handleCancelEncounter}
          >
            <CombatMap
              encounter={encounter}
              isDM={isDM}
              seesAll={seesAll}
              viewerUserId={user?.id}
              drawMode={drawMode}
              waterMode={waterMode}
              onPaintWater={handlePaintWater}
              onAddWall={handleAddWall}
              onRemoveWall={handleRemoveWall}
              onBackgroundClick={handleBackgroundClick}
              onTokenClick={() => {}}
              isDraggable={isDraggable}
              onTokenDragEnd={handleTokenDragEnd}
              onMapUpdate={handleMapUpdate}
            />
          </CombatSetup>
        </div>
      </>
    );
  }

  return (
    <>
      <NavBar />
      {flashActive && <div className="combat-damage-flash" />}
      <div className="combat-page combat-page--active">
      <TopBar title={encounter.name} subtitle={`Round ${encounter.round}`}>
        <Link className="panel-btn panel-btn--ghost" to="/combat/reports">
          <ScrollIcon weight="bold" /> Battle reports
        </Link>
        {isDM && (
          <>
            <button
              type="button"
              className={`panel-btn panel-btn--ghost ${drawMode ? "combat-toggle--on" : ""}`}
              onClick={() => setDrawMode((v) => !v)}
            >
              Draw Walls
            </button>
            <button type="button" className="panel-btn panel-btn--ghost" onClick={handleEndEncounter}>
              End Encounter
            </button>
          </>
        )}
      </TopBar>

      {encounter.status === "active" && (
        <TurnBanner
          activeCombatants={encounter.combatants.filter((c) => activeIds.includes(c.id))}
          actingCombatant={actingCombatant}
          isDM={isDM}
          onSelectActive={(id) => {
            setActingId(id);
            setMode(null);
          }}
          round={encounter.round}
        />
      )}

      {encounter.status === "active" && encounter.atmosphere?.effects?.length > 0 && (
        <div className="combat-page-atmosphere">
          <AtmosphereNote atmosphere={encounter.atmosphere} title={encounter.atmosphere.aboard ? "Aboard the ship" : "The air here"} />
        </div>
      )}

      <div className="combat-page-columns">
        <div className="combat-page-left">
          <CombatSlugPanel
            actingCombatant={actingCombatant}
            slugs={eligibleSlugs}
            pods={pods}
            activeBlasterBaseType={activeBlasterBaseType}
            armedSlugId={mode?.type === "shoot" ? mode.slugId : null}
            onPickSlug={handlePickSlug}
            hotkeysActive={activeIds.includes(actingCombatant?.id)}
          />
          {holstered && <HolsteredSlugs blaster={holstered.blaster} slugs={holstered.slugs} />}
        </div>

        <div className="combat-page-center">
          <CombatMap
            encounter={encounter}
            isDM={isDM}
            seesAll={seesAll}
            viewerUserId={user?.id}
            drawMode={drawMode}
            onAddWall={handleAddWall}
            onRemoveWall={handleRemoveWall}
            onBackgroundClick={handleBackgroundClick}
            onTokenClick={handleTokenClick}
            activeCombatantIds={activeIds}
            actingCombatantId={actingCombatant?.id}
            rangeRing={rangeRing}
            placement={placement}
            onRotatePlacement={rotatePlacement}
            aim={aim}
            onCancelAim={cancelMode}
            mountRing={mountRing}
            wallRunId={wallRunId}
            isDraggable={isDraggable}
            showDragApCost
            estimateApCost={estimateApCost}
            onTokenDragEnd={handleTokenDragEnd}
            onMapUpdate={handleMapUpdate}
            shotFx={shotFx}
            shotResolved={shotResolved}
          />
          <CombatHotbar
            actingCombatant={actingCombatant}
            isActiveTurn={activeIds.includes(actingCombatant?.id)}
            isDM={isDM}
            mode={mode}
            weaponSwitch={weaponSwitch}
            meleeInfo={meleeInfo}
            reloadInfo={reloadInfo}
            wallInfo={wallInfo}
            skillActionInfo={skillActionInfo}
            modeInfo={modeInfo}
            mountedMecha={mountedMecha}
            hasMountableMecha={hasMountableMecha}
            onArmMode={setMode}
            placement={placement}
            onRotatePlacement={rotatePlacement}
            onCancelMode={cancelMode}
            onAction={runAction}
          />
          {error && <p className="panel-error combat-page-error">{error}</p>}
        </div>

        <div className="combat-page-right">
          <CombatRoster
            encounter={encounter}
            isDM={isDM}
            seesAll={seesAll}
            assistants={assistants}
            onAssign={handleAssignController}
            viewerUserId={user?.id}
            actingCombatantId={actingCombatant?.id}
            onSelect={handleRosterRowClick}
            onRevive={handleRevive}
            onRemove={handleRemoveCombatant}
            onReset={handleResetPosition}
            onToggleAutoCounter={handleToggleAutoCounter}
            onBulkAutoCounter={handleBulkAutoCounter}
          />
          <CombatLog encounterId={encounter.id} />
        </div>
      </div>

      {actionPicker && (
        <SlugActionModal
          slug={actionPicker}
          megaBlockedReason={megaBlockedReasonFor(actionPicker)}
          dual={dualInfoFor(actionPicker)}
          onPick={handlePickSlugAction}
          onClose={() => setActionPicker(null)}
        />
      )}
      {mindScramblePicker && (
        <MindScrambleModal
          slug={mindScramblePicker}
          onPick={handlePickMindScrambleEffect}
          onClose={() => setMindScramblePicker(null)}
        />
      )}
      {frictionPicker && (
        <FrictionModal slug={frictionPicker} onPick={handlePickFrictionEffect} onClose={() => setFrictionPicker(null)} />
      )}
      {hunkerConfirm && (
        <HunkerConfirmModal
          ap={hunkerConfirm.ap}
          conMod={hunkerConfirm.conMod}
          currentGrit={hunkerConfirm.currentGrit}
          maxGrit={hunkerConfirm.maxGrit}
          onConfirm={confirmHunker}
          onClose={() => setHunkerConfirm(null)}
        />
      )}
      </div>
    </>
  );
}
