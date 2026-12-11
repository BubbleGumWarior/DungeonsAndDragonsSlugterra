import { useEffect, useState } from "react";

// Which voice links aren't direct, for the DM's voice panel. The server works
// it out from everyone's flight-recorder reports (voiceHealth.js), so it
// covers pairs between two other players too. Returns null until the first
// answer, or when not enabled.
const POLL_MS = 5000;

export function useVoiceLinks(enabled, token) {
  const [links, setLinks] = useState(null);

  useEffect(() => {
    if (!enabled || !token) return undefined;
    let cancelled = false;
    async function poll() {
      try {
        const res = await fetch("/api/voice/links", { headers: { Authorization: `Bearer ${token}` } });
        const data = res.ok ? await res.json() : null;
        if (!cancelled) setLinks(data);
      } catch {
        // Show nothing rather than something stale.
        if (!cancelled) setLinks(null);
      }
    }
    poll();
    const timer = setInterval(poll, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
      setLinks(null);
    };
  }, [enabled, token]);

  return links;
}

const LABELS = { down: "No connection to", connecting: "Still connecting to", relay: "Relayed with" };

// The lines to show under one player's name: [{ kind, text }]. Empty means
// all of their links are direct.
export function linkNotes(links, userId, selfId, nameOf) {
  if (!links) return [];
  if (!links.reporting.includes(userId)) return [{ kind: "unknown", text: "No connection report yet" }];
  return Object.entries(LABELS).flatMap(([kind, label]) => {
    const others = links.links
      .filter((l) => l.status === kind && (l.a === userId || l.b === userId))
      .map((l) => (l.a === userId ? l.b : l.a))
      .map((id) => (id === selfId ? "you" : nameOf(id)))
      .filter(Boolean);
    return others.length ? [{ kind, text: `${label} ${others.join(", ")}` }] : [];
  });
}
