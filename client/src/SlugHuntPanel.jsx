import { useEffect, useMemo, useState } from "react";
import { CompassIcon, QuestionIcon, XIcon, BinocularsIcon, HandHeartIcon } from "@phosphor-icons/react";
import { useAuth } from "./AuthContext.jsx";
import { useLiveState } from "./AccessSocket.jsx";
import { formatModifier } from "./characterData.js";
import { oddsByArea } from "./slugHuntOdds.json";
import { PLANETS } from "./planetData.js";
import { LOYALTY_TIER_LABELS, LOYALTY_TIER_MAX, slugLabel } from "./slugData.js";
import useTravel from "./useTravel.js";
import "./Panel.css";
import "./SlugHuntPanel.css";

// The party hunts on one of the charted worlds across the Three Clusters --
// shared with the Galaxy Map (see planetData.js). The index is
// campaign_settings.slug_hunt_area, kept in sync with slugHuntOdds.json's
// `areas`.
const AREAS = PLANETS;

// isDungeonMaster: the DM's full odds table, no hunting. readOnly: a DM
// Assistant -- same table, but the party planet can't be changed here.
export default function SlugHuntPanel({ isDungeonMaster = false, readOnly = false }) {
  const { token, user } = useAuth();
  const { slugpediaUpdate, slugHuntArea, slugHuntResolved, slugHuntLock, slugUpdate, slugLoyaltyChanged } = useLiveState();
  const [infoOpen, setInfoOpen] = useState(false);
  const areaIndex = Math.min(Math.max(slugHuntArea ?? 0, 0), AREAS.length - 1);
  const area = AREAS[areaIndex];

  // "Try Hunt" (players only): d20 + Slug Handling, rolled server-side. A rest
  // allows as many actions as the hunter's Nature earns, each spent on a hunt or
  // on bonding with one slug. Every find raises what the next hunt has to beat.
  // `status` is the server's tally, refreshed on the next Long Rest. On a success
  // the DM is prompted to approve the slug it turns up.
  const [hunt, setHunt] = useState(null); // { state: 'rolling'|'fail'|'pending'|'found'|'dismissed'|'error', ... }
  const [status, setStatus] = useState(null); // { locked, finds, attemptsLeft, maxAttempts, threshold, bondShots }
  const [mySlugs, setMySlugs] = useState([]);
  const [bondId, setBondId] = useState("");
  const [bond, setBond] = useState(null); // { state: 'busy'|'done'|'error', ... }
  const locked = Boolean(status?.locked);
  // Hunting needs solid ground: no tries while the ship is under way.
  const { travel } = useTravel();
  const inTransit = Boolean(travel?.traveling);
  // ...and a world with something living on it (The Threshold has nothing).
  const noWildlife = Boolean(area?.noWildlife);
  const cantHunt = inTransit || noWildlife;

  useEffect(() => {
    if (isDungeonMaster || !token) return;
    let cancelled = false;
    fetch("/api/slug-hunt/status", { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => res.json())
      .then((data) => {
        if (!cancelled && typeof data.attemptsLeft === "number") setStatus(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isDungeonMaster, token]);

  useEffect(() => {
    if (!slugHuntLock) return;
    if (slugHuntLock.all) {
      // A Long Rest: the tally resets, so refetch what this character now gets.
      setHunt(null);
      setBond(null);
      fetch("/api/slug-hunt/status", { headers: { Authorization: `Bearer ${token}` } })
        .then((res) => res.json())
        .then((data) => typeof data.attemptsLeft === "number" && setStatus(data))
        .catch(() => {});
    } else if (slugHuntLock.userId === user?.id && slugHuntLock.status) {
      setStatus(slugHuntLock.status);
    }
  }, [slugHuntLock, user?.id, token]);

  // The slugs a bonding session can be spent on.
  useEffect(() => {
    if (isDungeonMaster || !token) return;
    let cancelled = false;
    fetch("/api/slugs/me", { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => res.json())
      .then((data) => {
        if (!cancelled && Array.isArray(data.slugs)) setMySlugs(data.slugs);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isDungeonMaster, token, slugUpdate, slugLoyaltyChanged]);

  const bondable = mySlugs.filter((s) => s.loyaltyTier < LOYALTY_TIER_MAX);
  const bondChoice = bondable.find((s) => String(s.id) === bondId) ?? null;

  async function doBond() {
    if (!bondChoice || bond?.state === "busy") return;
    setBond({ state: "busy" });
    try {
      const res = await fetch("/api/slug-hunt/bond", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ slugId: bondChoice.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not bond with that slug.");
      setStatus(data.status);
      setMySlugs((list) => list.map((s) => (s.id === data.slug.id ? data.slug : s)));
      setBond({ state: "done", name: slugLabel(data.slug), shots: data.shots, rose: data.rose, tierLabel: data.tierLabel });
    } catch (err) {
      setBond({ state: "error", message: err.message });
    }
  }

  useEffect(() => {
    if (!slugHuntResolved || !hunt || hunt.state !== "pending") return;
    if (slugHuntResolved.outcome === "found") {
      setHunt({ state: "found", slugName: slugHuntResolved.slugName, slugType: slugHuntResolved.slugType });
    } else if (slugHuntResolved.outcome === "dismissed") {
      setHunt({ state: "dismissed" });
    }
  }, [slugHuntResolved]); // eslint-disable-line react-hooks/exhaustive-deps

  async function setArea(nextIndex) {
    try {
      await fetch("/api/settings/slug-hunt-area", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ area: nextIndex }),
      });
    } catch {
      /* the broadcast is the source of truth; a failed write just no-ops */
    }
  }

  async function tryHunt() {
    if (inTransit || hunt?.state === "rolling" || hunt?.state === "pending") return;
    setHunt({ state: "rolling" });
    try {
      const res = await fetch("/api/slug-hunt/attempt", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not attempt the hunt.");
      if (data.status) setStatus(data.status);
      if (data.success) {
        setHunt({
          state: "pending",
          roll: data.roll,
          modifier: data.modifier,
          total: data.total,
          pityBreak: data.pityBreak,
        });
      } else {
        setHunt({ state: "fail", roll: data.roll, modifier: data.modifier, total: data.total, threshold: data.threshold });
      }
    } catch (err) {
      setHunt({ state: "error", message: err.message });
    }
  }

  // Players only see odds for slugs the party has recorded in the Slugpedia;
  // the DM sees the full table. `null` = not loaded yet.
  const [knownNames, setKnownNames] = useState(null);

  useEffect(() => {
    if (isDungeonMaster || !token) return;
    let cancelled = false;
    fetch("/api/slugpedia", { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        setKnownNames(new Set((data.entries || []).map((e) => e.name)));
      })
      .catch(() => {
        if (!cancelled) setKnownNames(new Set());
      });
    return () => {
      cancelled = true;
    };
  }, [isDungeonMaster, token, slugpediaUpdate]);

  // Draft odds from docs/slug-hunt-odds.md — each area is a distribution summing to 100%.
  const allOdds = noWildlife ? [] : oddsByArea[area.name] ?? [];
  const odds = useMemo(() => {
    if (isDungeonMaster) return allOdds;
    if (!knownNames) return [];
    return allOdds.filter((slug) => knownNames.has(slug.name));
  }, [isDungeonMaster, allOdds, knownNames]);
  const topChance = odds.length ? Math.max(...odds.map((s) => s.chance)) : 1;
  const loadingKnown = !isDungeonMaster && knownNames === null;

  return (
    <div className="panel panel--quiet slughunt-panel">
      <div className="panel-header">
        <span className="panel-header-icon">
          <CompassIcon weight="duotone" />
        </span>
        <div className="panel-header-text">
          <h2>Slug Hunt</h2>
          <p>Odds of finding slugs on the party's current planet</p>
        </div>
      </div>

      <div className="panel-body">
        {isDungeonMaster && !readOnly ? (
          <div className="panel-field">
            <label>Party Planet</label>
            <div className="slughunt-area-picker">
              <select
                value={areaIndex}
                onChange={(e) => setArea(Number(e.target.value))}
              >
                {Object.entries(
                  AREAS.reduce((groups, a, i) => {
                    (groups[a.clusterName] ??= []).push({ ...a, index: i });
                    return groups;
                  }, {})
                ).map(([clusterName, worlds]) => (
                  <optgroup key={clusterName} label={clusterName}>
                    {worlds.map((a) => (
                      <option key={a.name} value={a.index}>
                        {a.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
              <button
                type="button"
                className="slughunt-info-btn"
                aria-label={`About ${area.name}`}
                title={`About ${area.name}`}
                onClick={() => setInfoOpen(true)}
              >
                <QuestionIcon weight="bold" />
              </button>
            </div>
          </div>
        ) : (
          <div className="slughunt-location">
            <span>Current Planet</span>
            <span className="slughunt-location-name">
              <strong>{area.name}</strong>
              <button
                type="button"
                className="slughunt-info-btn"
                aria-label={`About ${area.name}`}
                title={`About ${area.name}`}
                onClick={() => setInfoOpen(true)}
              >
                <QuestionIcon weight="bold" />
              </button>
            </span>
          </div>
        )}

        {loadingKnown ? (
          <p className="panel-empty">Loading your Slugpedia…</p>
        ) : odds.length === 0 ? (
          <p className="panel-empty">
            {noWildlife
              ? `No slugs live on ${area.name}.`
              : isDungeonMaster
              ? "No slugs are listed for this planet."
              : "None of the slugs in your Slugpedia turn up here — discover more to see their odds."}
          </p>
        ) : (
          <div className="slughunt-list">
            {odds.map((slug) => (
              <div key={slug.name} className="slughunt-row">
                <span className="slughunt-name" title={`${slug.name} · ${slug.type}`}>
                  {slug.name}
                </span>
                <div className="slughunt-bar-track">
                  <div
                    className="slughunt-bar-fill"
                    style={{ "--fill": Math.max(slug.chance / topChance, 0.02) }}
                  />
                </div>
                <span className="slughunt-chance">{slug.chance}%</span>
              </div>
            ))}
          </div>
        )}

        {!isDungeonMaster && (
          <div className="slughunt-hunt">
            {status && (
              <p className="slughunt-hunt-tally">
                {locked
                  ? "You're out of actions — they refresh when the party rests."
                  : `${status.attemptsLeft} of ${status.maxAttempts} ${status.maxAttempts === 1 ? "action" : "actions"} left this rest, each a hunt or a bonding session. Nature earns more.`}
              </p>
            )}

            <button
              type="button"
              className="panel-btn slughunt-hunt-btn"
              onClick={tryHunt}
              disabled={cantHunt || locked || hunt?.state === "rolling" || hunt?.state === "pending"}
            >
              <BinocularsIcon weight="bold" />
              {hunt?.state === "rolling"
                ? "Rolling…"
                : hunt?.state === "pending"
                ? "Waiting for the DM…"
                : inTransit
                ? "Ship in transit"
                : noWildlife
                ? "Nothing lives here"
                : locked
                ? "Out of actions this rest"
                : "Try Hunt"}
            </button>

            {inTransit && (
              <p className="slughunt-hunt-tally">
                There's nothing to hunt in deep space — you can hunt once the ship lands.
              </p>
            )}

            {!inTransit && noWildlife && (
              <p className="slughunt-hunt-tally">
                {area.name} is dead hulls in open vacuum — no slugs live here. Hunt again once the party lands somewhere alive.
              </p>
            )}

            {status && !cantHunt && !locked && (
              <p className="slughunt-hunt-tally">
                {status.floppersOnly
                  ? "Your Nature is too weak to find anything but Floppers. "
                  : "Arcana favours rarer finds. "}
                The next hunt needs a total above {status.threshold}
                {status.finds > 0 ? `, after ${status.finds} ${status.finds === 1 ? "find" : "finds"} this rest.` : "."}
              </p>
            )}

            {hunt?.state === "fail" && (
              <p className="slughunt-hunt-result">
                Rolled <strong>{hunt.total}</strong> ({hunt.roll} {formatModifier(hunt.modifier)} Slug Handling), needing
                over {hunt.threshold} — nothing turned up this time.
              </p>
            )}
            {hunt?.state === "pending" && (
              <p className="slughunt-hunt-result">
                {hunt.pityBreak ? (
                  <>Your instincts finally catch a break — </>
                ) : (
                  <>
                    Rolled <strong>{hunt.total}</strong> ({hunt.roll} {formatModifier(hunt.modifier)} Slug Handling) —{" "}
                  </>
                )}
                something's out there. The DM is confirming what you found.
              </p>
            )}
            {hunt?.state === "found" && (
              <p className="slughunt-hunt-result slughunt-hunt-result--good">
                You found a wild <strong>{hunt.slugName}</strong> ({hunt.slugType})! It's joined your slugs and been logged in the Slugpedia.
              </p>
            )}
            {hunt?.state === "dismissed" && (
              <p className="slughunt-hunt-result">The trail went cold — you found nothing this time.</p>
            )}
            {hunt?.state === "error" && <p className="panel-error">{hunt.message}</p>}

            {mySlugs.length > 0 && (
              <div className="slughunt-bond">
                <label htmlFor="slughunt-bond-slug">Bond with a slug</label>
                {bondable.length === 0 ? (
                  <p className="slughunt-hunt-tally">Every one of your slugs is already Bonded.</p>
                ) : (
                  <>
                    <div className="slughunt-bond-row">
                      <select id="slughunt-bond-slug" value={bondId} onChange={(e) => setBondId(e.target.value)}>
                        <option value="">Choose a slug…</option>
                        {bondable.map((s) => (
                          <option key={s.id} value={s.id}>
                            {slugLabel(s)} · {LOYALTY_TIER_LABELS[s.loyaltyTier]} {Math.round((s.loyaltyFill ?? 0) * 100)}%
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="panel-btn"
                        onClick={doBond}
                        disabled={!bondChoice || locked || bond?.state === "busy"}
                      >
                        <HandHeartIcon weight="bold" />
                        Bond
                      </button>
                    </div>
                    {status && (
                      <p className="slughunt-hunt-tally">
                        One action adds {status.bondShots} {status.bondShots === 1 ? "shot" : "shots"} of loyalty (your Slug
                        Handling).
                      </p>
                    )}
                  </>
                )}
                {bond?.state === "done" && (
                  <p className="slughunt-hunt-result slughunt-hunt-result--good" role="status">
                    {bond.rose ? (
                      <>
                        <strong>{bond.name}</strong> is now {bond.tierLabel}!
                      </>
                    ) : (
                      <>
                        <strong>{bond.name}</strong> warmed to you (+{bond.shots} {bond.shots === 1 ? "shot" : "shots"}).
                      </>
                    )}
                  </p>
                )}
                {bond?.state === "error" && <p className="panel-error">{bond.message}</p>}
              </div>
            )}
          </div>
        )}
      </div>

      {infoOpen && (
        <div className="slughunt-modal-backdrop" onClick={() => setInfoOpen(false)}>
          <div
            className="slughunt-area-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="slughunt-area-modal-close"
              aria-label="Close"
              onClick={() => setInfoOpen(false)}
            >
              <XIcon weight="bold" />
            </button>
            <p className="slughunt-area-modal-kicker">{area.clusterName}</p>
            <h2>{area.name}</h2>
            <p className="slughunt-area-modal-body">{area.blurb}</p>
          </div>
        </div>
      )}
    </div>
  );
}
