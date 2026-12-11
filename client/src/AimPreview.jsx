import { useEffect, useRef, useState } from "react";
import { drawnOffset, drawnRadius, resolveAim, wallCrossing } from "./aimRules.js";
import "./AimPreview.css";

// What an armed Attack would do if you clicked here: who it clips, the blast or
// patch it leaves, and which way a knockback would throw each token. Like
// PlacementGhost it tracks the pointer itself, so only this layer re-renders.
export default function AimPreview({ svgRef, getPoint, aim, combatants, walls, markerS = 1 }) {
  const [cursor, setCursor] = useState(null);
  const getPointRef = useRef(getPoint);
  getPointRef.current = getPoint;

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return undefined;
    const move = (e) => setCursor(getPointRef.current(e));
    const leave = () => setCursor(null);
    el.addEventListener("mousemove", move);
    el.addEventListener("mouseleave", leave);
    return () => {
      el.removeEventListener("mousemove", move);
      el.removeEventListener("mouseleave", leave);
    };
  }, [svgRef]);

  const shooter = combatants.find((c) => c.id === aim.shooterId);
  if (!cursor || !shooter) return null;

  const { profile, color } = aim;
  const { target, point, centred } = resolveAim(cursor, { combatants, shooterId: shooter.id, profile, walls, scale: markerS });
  const self = target?.id === shooter.id;

  // Where the bolt gets to: a wall or the weapon's reach (when known) cuts it short.
  const dist = Math.hypot(point.x - shooter.x, point.y - shooter.y);
  const wallT = profile.phases || profile.pierces ? null : wallCrossing(shooter, point, walls);
  const rangeT = aim.range != null && dist > aim.range ? aim.range / dist : null;
  const stopT = Math.min(wallT ?? 1, rangeT ?? 1);
  const short = !self && stopT < 1;
  const end = short ? { x: shooter.x + (point.x - shooter.x) * stopT, y: shooter.y + (point.y - shooter.y) * stopT } : point;

  // Everyone a knockback would move, and what each is pushed away from.
  const shoved = [];
  if (profile.shoves && !short && !self) {
    const centre = target && centred ? { x: target.x, y: target.y } : point;
    if (target) shoved.push({ c: target, from: centred ? shooter : point });
    if (profile.blastRadius > 0) {
      for (const c of combatants) {
        if (c.id === shooter.id || c.id === target?.id || c.unconscious || c.disabled) continue;
        const d = Math.hypot(c.x - centre.x, c.y - centre.y);
        // Someone standing on the blast's centre is thrown away from the shooter.
        if (d <= profile.blastRadius) shoved.push({ c, from: d > 8 * markerS ? centre : shooter });
      }
    }
  }

  const label = short ? (wallT !== null && wallT <= (rangeT ?? 1) ? "Wall in the way" : "Out of range") : self ? "Yourself" : target ? "Direct hit" : "Ground shot";
  const cross = 7 * markerS;

  return (
    <g className="aim-preview" style={{ "--aim-color": color }} pointerEvents="none">
      {!self && <line className="aim-preview-line" x1={shooter.x} y1={shooter.y} x2={end.x} y2={end.y} />}

      {!short && profile.patchRadius > 0 && <circle className="aim-preview-patch" cx={point.x} cy={point.y} r={profile.patchRadius} />}
      {!short && profile.blastRadius > 0 && !self && (
        <circle className="aim-preview-blast" cx={point.x} cy={point.y} r={profile.blastRadius} />
      )}

      {target && !short && (
        <circle
          className="aim-preview-hit"
          cx={target.x + drawnOffset(target, markerS).x}
          cy={target.y + drawnOffset(target, markerS).y}
          r={drawnRadius(target, markerS) + 6 * markerS}
        />
      )}

      {shoved.map(({ c, from }) => {
        const off = drawnOffset(c, markerS);
        const angle = (Math.atan2(c.y - from.y, c.x - from.x) * 180) / Math.PI;
        const start = drawnRadius(c, markerS) + 4 * markerS;
        const tip = start + 30 * markerS;
        const head = 10 * markerS;
        return (
          <g key={c.id} className="aim-preview-shove" transform={`translate(${c.x + off.x} ${c.y + off.y}) rotate(${angle})`}>
            <line x1={start} y1={0} x2={tip} y2={0} />
            <polygon points={`${tip + head},0 ${tip},${-head * 0.65} ${tip},${head * 0.65}`} />
          </g>
        );
      })}

      {short ? (
        <path className="aim-preview-cross" d={`M ${end.x - cross} ${end.y - cross} l ${cross * 2} ${cross * 2} M ${end.x + cross} ${end.y - cross} l ${-cross * 2} ${cross * 2}`} />
      ) : (
        <circle className="aim-preview-point" cx={point.x} cy={point.y} r={3.5 * markerS} />
      )}

      <text className="aim-preview-label" x={cursor.x} y={cursor.y + 30 * markerS} style={{ fontSize: 13 * markerS, strokeWidth: 4 * markerS }}>
        {label}
      </text>
    </g>
  );
}
