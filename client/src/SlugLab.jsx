import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  XIcon,
  SwordIcon,
  ShieldIcon,
  TimerIcon,
  AtomIcon,
  FlaskIcon,
  ArrowRightIcon,
  LockSimpleIcon,
  PlusIcon,
} from "@phosphor-icons/react";
import { useAuth } from "./AuthContext.jsx";
import { useLiveState } from "./AccessSocket.jsx";
import { slugLabel, typeColor } from "./slugData.js";
import { SLUG_TRAIT_LIST } from "./slugTraits.jsx";
import "./SlugLab.css";

// The room's picture (client/public/ship/). SlugLab.css pins the hologram to the
// table in it, so a replacement picture needs the table in the same place.
const LAB_IMAGE = "/ship/slug-lab.webp";
const TRAITS = Object.fromEntries(SLUG_TRAIT_LIST.map((t) => [t.key, t]));
const ROMAN_BY_SLOTS = { 2: "I", 3: "II", 4: "III" };

// The stat a component overwrites, as it reads on a slug. "Speed" is AP cost.
const STATS = {
  attack: { label: "Attack", key: "clashPower", Icon: SwordIcon },
  defense: { label: "Defense", key: "clashDefense", Icon: ShieldIcon },
  speed: { label: "Speed (AP cost)", key: "apCost", Icon: TimerIcon },
  element: { label: "Element", key: "type", Icon: AtomIcon },
};

const STAT_LINE = [
  { key: "type", text: (v) => v },
  { key: "clashPower", text: (v) => `Atk ${v}` },
  { key: "clashDefense", text: (v) => `Def ${v}` },
  { key: "apCost", text: (v) => `${v} AP` },
];

const camel = (column) => column.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
const prefersStill = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function componentInfo(c) {
  if (c.kind === "flag") {
    const trait = TRAITS[c.flag];
    return { Icon: trait?.icon ?? FlaskIcon, name: trait?.label ?? c.flag, detail: trait?.description ?? "" };
  }
  const stat = STATS[c.kind];
  if (c.kind === "element") return { Icon: stat.Icon, name: `${c.value} element`, detail: `Turns a slug ${c.value}-type.` };
  if (c.kind === "speed") return { Icon: stat.Icon, name: `Speed: ${c.value} AP`, detail: `The slug costs ${c.value} AP to fire.` };
  return { Icon: stat.Icon, name: `${stat.label} ${c.value}`, detail: `Sets a slug's ${stat.label} to ${c.value}.` };
}

// A slug's stored mod record, in the shape componentInfo reads.
const modAsPart = (mod) => ({ kind: mod.kind, value: mod.value, flag: mod.kind === "flag" ? camel(mod.value) : null });

// What fitting a component would change on a slug, or why it can't be done.
// Mirrors planFit in server/src/labRules.js -- the server is the referee.
function fitPreview(slug, component, slots) {
  const mods = slug.mods ?? [];
  const full = `Carrying ${mods.length} of ${slots} mods`;
  if (component.kind === "flag") {
    if (slug[component.flag]) return { blocked: "Already has it" };
    if (mods.length >= slots) return { blocked: full };
    return { text: `Gains ${componentInfo(component).name}` };
  }
  const stat = STATS[component.kind];
  const now = slug[stat.key];
  if (now === component.value) return { blocked: `Already ${now}` };
  // A fitted component is permanent, so its stat can't be fitted over.
  if (mods.some((m) => m.kind === component.kind)) return { blocked: "Permanent mod" };
  if (mods.length >= slots) return { blocked: full };
  // A higher AP cost is a slower slug; for the other numbers higher is better.
  const better = component.kind === "element" ? null : component.kind === "speed" ? component.value < now : component.value > now;
  return { key: stat.key, from: now, to: component.value, stat: stat.label, better };
}

function Part({ part }) {
  const { Icon, name, detail } = componentInfo(part);
  return (
    <span className="lab-node" title={detail}>
      <Icon weight="bold" />
      <span>{name}</span>
    </span>
  );
}

// The projected things around the slug, dealt alternately to its two sides.
function Orbit({ items, label }) {
  return ["left", "right"].map((side, s) => {
    const column = items.filter((_, i) => i % 2 === s);
    const mid = (column.length - 1) / 2;
    return (
      <ul key={side} className={`lab-orbit lab-orbit--${side}`} aria-label={`${label}, ${side}`}>
        {column.map((item, row) => {
          // The middle rows bow outward, so each column curves around the slug.
          const t = mid ? (row - mid) / mid : 0;
          const bow = Math.round((1 - t * t) * 16) * (s ? 1 : -1);
          return (
            <li key={item.key} style={{ "--i": row * 2 + s, translate: `${bow}px 0` }}>
              {item.node}
            </li>
          );
        })}
      </ul>
    );
  });
}

// The first-person view at the lab table, opened from the Deck Plan the same way
// the Nav Computer's console is. The chosen slug stands on the table as a
// hologram: its parts around it when taking it apart, its mod sockets when
// fitting components.
export default function SlugLab({ isDungeonMaster = false, assistant = false, onClose, chamberName = "Slug Lab" }) {
  const { token } = useAuth();
  const { slugUpdate, shipUpdate } = useLiveState();
  const [lab, setLab] = useState(null); // GET /api/slug-lab
  const [ownerId, setOwnerId] = useState(null); // DM / assistant: whose slugs
  const [tab, setTab] = useState("dismantle");
  const [slugId, setSlugId] = useState(null); // the slug on the table
  const [confirmingId, setConfirmingId] = useState(null); // slug awaiting "yes, dismantle"
  const [breaking, setBreaking] = useState(null); // the slug while it comes apart
  const [recovered, setRecovered] = useState(null); // { name, components }
  const [partId, setPartId] = useState(null); // the component in hand on the Mods tab
  const [armed, setArmed] = useState(null); // "slug:component" awaiting a second click: a fit can't be undone
  const [seated, setSeated] = useState(null); // the socket that has just been filled
  const [pulse, setPulse] = useState(0); // the table flares after each change
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [fitted, setFitted] = useState(null);
  const [live, setLive] = useState(false); // the room has finished arriving
  const rootRef = useRef(null);
  const closeRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    const onKey = (e) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    const arrived = setTimeout(() => setLive(true), 1900);
    return () => {
      clearTimeout(arrived);
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/slug-lab${ownerId ? `?userId=${ownerId}` : ""}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not open the lab.");
      setLab(data);
    } catch (err) {
      setError(err.message);
    }
  }, [token, ownerId]);

  useEffect(() => {
    load();
  }, [load, slugUpdate, shipUpdate]);

  async function post(path, body) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/slug-lab/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "That didn't work.");
      await load();
      return data;
    } catch (err) {
      setError(err.message);
      return null;
    } finally {
      setBusy(false);
    }
  }

  const slots = lab?.slots ?? 0;
  const slugs = lab?.slugs ?? [];
  const components = lab?.components ?? [];
  const specimen = breaking ?? (recovered ? null : slugs.find((s) => s.id === slugId) ?? slugs[0] ?? null);
  const held = tab === "mods" ? components.find((c) => c.id === partId) ?? null : null;
  const preview = held && specimen ? fitPreview(specimen, held, slots) : null;
  const armKey = specimen && held ? `${specimen.id}:${held.id}` : null;
  const isArmed = armKey !== null && armed === armKey;
  const readOnly = assistant;
  const yields = specimen ? Math.min(slots, specimen.parts.length) : slots;
  const confirming = tab === "dismantle" && specimen && confirmingId === specimen.id;

  function clearIntent() {
    setArmed(null);
    setConfirmingId(null);
    setFitted(null);
    setError(null);
    setSeated(null);
  }

  function switchTab(next) {
    clearIntent();
    setRecovered(null);
    setTab(next);
  }

  function switchOwner(id) {
    clearIntent();
    setOwnerId(id);
    setSlugId(null);
    setPartId(null);
    setRecovered(null);
  }

  function chooseSlug(id) {
    clearIntent();
    setRecovered(null);
    setSlugId(id);
  }

  async function dismantle() {
    const victim = specimen;
    setSlugId(victim.id);
    setBreaking(victim);
    const comingApart = new Promise((done) => setTimeout(done, prefersStill() ? 150 : 650));
    const [data] = await Promise.all([post("dismantle", { slugId: victim.id }), comingApart]);
    setConfirmingId(null);
    if (data) {
      setRecovered({ name: slugLabel(victim), components: data.components });
      setSlugId(null);
      setPulse((n) => n + 1);
    }
    setBreaking(null);
  }

  // Carries the component's icon from the shelf into the waiting socket.
  async function flyToSocket(componentId) {
    const root = rootRef.current;
    const icon = root?.querySelector(`[data-part="${componentId}"] svg`);
    const socket = root?.querySelector('[data-socket="next"] svg');
    if (!icon || !socket || prefersStill()) return null;
    const from = icon.getBoundingClientRect();
    const to = socket.getBoundingClientRect();
    const flyer = icon.cloneNode(true);
    flyer.setAttribute("class", "lab-flyer");
    Object.assign(flyer.style, {
      left: `${from.left}px`,
      top: `${from.top}px`,
      width: `${from.width}px`,
      height: `${from.height}px`,
    });
    root.appendChild(flyer);
    const dx = to.left + to.width / 2 - (from.left + from.width / 2);
    const dy = to.top + to.height / 2 - (from.top + from.height / 2);
    await flyer.animate(
      [
        { transform: "translate(0, 0) scale(1)" },
        { transform: `translate(${dx * 0.5}px, ${dy * 0.5 - 48}px) scale(1.5)`, offset: 0.5 },
        { transform: `translate(${dx}px, ${dy}px) scale(${to.width / from.width})` },
      ],
      { duration: 480, easing: "cubic-bezier(0.77, 0, 0.175, 1)", fill: "forwards" }
    ).finished;
    return flyer;
  }

  async function fit() {
    if (!isArmed) {
      setArmed(armKey);
      return;
    }
    setArmed(null);
    setBusy(true);
    const target = specimen;
    const name = componentInfo(held).name;
    const socketIndex = (target.mods ?? []).length;
    const flyer = await flyToSocket(held.id);
    setSlugId(target.id);
    const data = await post("fit", { slugId: target.id, componentId: held.id });
    flyer?.remove();
    if (data) {
      setFitted(`${name} fitted to ${slugLabel(target)}.`);
      setSeated(socketIndex);
      setPartId(null);
      setPulse((n) => n + 1);
    }
  }

  const mods = specimen?.mods ?? [];
  const open = Math.max(0, slots - mods.length);
  const canPlace = Boolean(held && preview && !preview.blocked && slots && !readOnly);

  const orbitItems = !specimen
    ? []
    : tab === "dismantle"
      ? specimen.parts.map((p) => ({ key: `${p.kind}-${p.flag ?? p.value}`, node: <Part part={p} /> }))
      : [
          ...mods.map((mod, i) => {
            const { Icon, name, detail } = componentInfo(modAsPart(mod));
            return {
              key: `mod-${i}`,
              node: (
                <span
                  className={`lab-node lab-node--fitted ${seated === i ? "lab-node--seated" : ""}`}
                  title={`${detail} Permanent, from a ${mod.from}.`}
                >
                  <Icon weight="bold" />
                  <span>{name}</span>
                  <LockSimpleIcon weight="fill" className="lab-lock" aria-label="permanent" />
                </span>
              ),
            };
          }),
          ...Array.from({ length: open }, (_, i) => {
            if (i === 0 && canPlace) {
              const { Icon, name } = componentInfo(held);
              return {
                key: `ghost-${held.id}`,
                node: (
                  <button
                    type="button"
                    data-socket="next"
                    className={`lab-node lab-node--ghost ${isArmed ? "lab-node--armed" : ""}`}
                    disabled={busy}
                    onClick={fit}
                  >
                    <Icon weight="bold" />
                    <span>{isArmed ? "Click again to fit" : `Place ${name}`}</span>
                  </button>
                ),
              };
            }
            return {
              key: `open-${i}`,
              node: (
                <span className="lab-node lab-node--open">
                  <PlusIcon weight="bold" />
                  <span>Open socket</span>
                </span>
              ),
            };
          }),
        ];

  return createPortal(
    <div ref={rootRef} className={`slug-lab ${live ? "is-live" : ""}`} role="dialog" aria-modal="true" aria-label={chamberName}>
      <div className={`lab-stage ${breaking ? "is-breaking" : ""}`}>
        <img className="lab-picture" src={LAB_IMAGE} alt="" draggable={false} />
        <span className="lab-scrim" aria-hidden="true" />
        <span className="lab-cone" aria-hidden="true" />
        <span className="lab-emitter" aria-hidden="true" />
        {pulse > 0 && <span key={pulse} className="lab-flare" aria-hidden="true" />}

        <div className="lab-plate" aria-live="polite">
          {specimen ? (
            <>
              <h2>{slugLabel(specimen)}</h2>
              <p className="lab-statline">
                {STAT_LINE.map(({ key, text }) =>
                  preview && preview.key === key ? (
                    <span key={key} className={preview.better === false ? "is-worse" : "is-better"}>
                      {text(preview.from)} → {preview.to}
                      {preview.better === false ? " (worse)" : ""}
                    </span>
                  ) : (
                    <span key={key}>{text(specimen[key])}</span>
                  )
                )}
              </p>
            </>
          ) : recovered ? (
            <h2>Recovered from {recovered.name}</h2>
          ) : (
            <h2>{!lab ? "Warming the projector…" : "No slugs to work on"}</h2>
          )}
        </div>

        {specimen && (
          <>
            {/* The slug itself. The wrapper carries the screen blend, which drops
                the artwork's dark backdrop and leaves a figure made of light. */}
            <div className="lab-specimen" style={{ "--type": typeColor(specimen.type) }}>
              <div key={specimen.id} className={`lab-figure ${breaking ? "is-breaking" : ""}`}>
                {specimen.protoformImage ? (
                  breaking ? (
                    [0, 1, 2, 3].map((band) => (
                      <img key={band} className="lab-shard" style={{ "--band": band }} src={specimen.protoformImage} alt="" />
                    ))
                  ) : (
                    <img src={specimen.protoformImage} alt="" draggable={false} />
                  )
                ) : (
                  <FlaskIcon weight="duotone" />
                )}
                {!breaking && <span className="lab-scan" />}
              </div>
            </div>
            <Orbit key={`${specimen.id}-${tab}`} items={orbitItems} label={tab === "dismantle" ? "Parts" : "Mod sockets"} />
          </>
        )}

        {recovered && !specimen && (
          <ul className="lab-yield">
            {recovered.components.map((c, i) => (
              <li key={c.id} style={{ "--i": i }}>
                <Part part={c} />
              </li>
            ))}
          </ul>
        )}

        {slugs.length > 0 && (
          <ul className="lab-tokens" aria-label="Slugs">
            {slugs.map((s, i) => {
              const mid = (slugs.length - 1) / 2;
              const t = mid ? (i - mid) / mid : 0;
              const blocked = held ? fitPreview(s, held, slots).blocked : null;
              return (
                // The row follows the front of the round table: ends ride higher.
                <li key={s.id} style={{ translate: `0 ${Math.round(-t * t * 16)}px` }}>
                  <button
                    type="button"
                    className={`lab-token ${blocked ? "lab-token--blocked" : ""}`}
                    style={{ "--type": typeColor(s.type) }}
                    aria-pressed={specimen?.id === s.id}
                    title={blocked ? `${slugLabel(s)}: ${blocked}` : slugLabel(s)}
                    onClick={() => chooseSlug(s.id)}
                  >
                    <span className="lab-token-art">
                      {s.protoformImage ? <img src={s.protoformImage} alt="" /> : <FlaskIcon weight="duotone" />}
                    </span>
                    <span className="lab-token-name">{slugLabel(s)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        <div className="lab-console">
          {error && (
            <p className="lab-error" role="alert">
              {error}
            </p>
          )}
          {!lab ? null : breaking ? (
            <p className="lab-note" role="status">
              Taking {slugLabel(breaking)} apart…
            </p>
          ) : !slots ? (
            <p className="lab-note">The lab is offline: nothing can be taken apart or fitted.</p>
          ) : recovered && !specimen ? (
            <button type="button" className="lab-btn" onClick={() => switchTab("mods")}>
              Fit them <ArrowRightIcon weight="bold" />
            </button>
          ) : !specimen ? null : tab === "dismantle" ? (
            confirming ? (
              <>
                <p className="lab-note lab-note--strong">Take {slugLabel(specimen)} apart? It is gone for good.</p>
                <div className="lab-actions">
                  <button type="button" className="lab-btn lab-btn--danger" onClick={dismantle} disabled={busy}>
                    Dismantle {slugLabel(specimen)}
                  </button>
                  <button type="button" className="lab-btn" onClick={() => setConfirmingId(null)} disabled={busy}>
                    Keep it
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="lab-note">
                  {yields} of these {specimen.parts.length} come out, chosen at random. The slug does not survive.
                </p>
                {!readOnly && (
                  <button type="button" className="lab-btn lab-btn--danger" onClick={() => setConfirmingId(specimen.id)}>
                    Dismantle…
                  </button>
                )}
              </>
            )
          ) : (
            <>
              <p className="lab-note" role="status">
                {fitted ??
                  (!held
                    ? `${mods.length} of ${slots} sockets filled. Choose a component to fit.`
                    : preview.blocked
                      ? `${slugLabel(specimen)} can't take it: ${preview.blocked.toLowerCase()}.`
                      : `${preview.text ?? `${preview.stat}: ${preview.from} → ${preview.to}${preview.better === false ? " (worse)" : ""}`}. It is permanent and can never be removed.`)}
              </p>
              {canPlace && (
                <button type="button" className={`lab-btn ${isArmed ? "lab-btn--danger" : "lab-btn--gold"}`} onClick={fit} disabled={busy}>
                  {isArmed ? "Fit for good?" : "Fit"}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      <header className="lab-bar">
        <div>
          <h1 className="lab-title">{chamberName}</h1>
          {lab && (
            <p className="lab-rating">
              {slots
                ? `Tier ${ROMAN_BY_SLOTS[slots] ?? ""}: ${slots} components per dismantle, ${slots} mods per slug`
                : "Offline"}
            </p>
          )}
        </div>
        <div className="lab-bar-right">
          {(isDungeonMaster || assistant) && lab?.crew && (
            <label className="lab-owner">
              Player
              <select value={lab.userId ?? ""} onChange={(e) => switchOwner(Number(e.target.value))}>
                {lab.crew.map((c) => (
                  <option key={c.userId} value={c.userId}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button ref={closeRef} type="button" className="lab-leave" onClick={onClose}>
            <XIcon weight="bold" /> Leave the lab
          </button>
        </div>
      </header>

      <div className="lab-tabs" role="tablist">
        {[
          ["dismantle", "Dismantle"],
          ["mods", `Mods (${components.length})`],
        ].map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} className="lab-tab" onClick={() => switchTab(key)}>
            {label}
          </button>
        ))}
      </div>

      <aside className="lab-side" aria-label="Stored components">
        <h3>Stored components</h3>
        {components.length === 0 ? (
          <p className="lab-note">None yet. Dismantle a slug to get some.</p>
        ) : (
          <ul className="lab-shelf">
            {components.map((c) => {
              const { Icon, name, detail } = componentInfo(c);
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    data-part={c.id}
                    className="lab-component"
                    aria-pressed={held?.id === c.id}
                    onClick={() => {
                      if (tab !== "mods") switchTab("mods");
                      clearIntent();
                      setPartId(c.id);
                      // Stacked on a phone, the hologram is above the shelf: go and show it.
                      rootRef.current.scrollTo({ top: 0, behavior: prefersStill() ? "auto" : "smooth" });
                    }}
                  >
                    <Icon weight="duotone" />
                    <span>
                      <strong>{name}</strong>
                      <small>from a {c.sourceName}</small>
                      <small className="lab-component-detail">{detail}</small>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </aside>
    </div>,
    document.body
  );
}
