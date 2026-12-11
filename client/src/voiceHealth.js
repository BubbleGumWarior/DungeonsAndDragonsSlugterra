// Voice chat flight recorder. Audio is browser-to-browser, so the server
// can't see who is hearing whom; every few seconds each client in the call
// reports what it is receiving and playing, and the server appends it to
// server/voice-health.log (read it with scripts/voice-report.mjs). Nothing
// here changes the call, and no audio is recorded -- only counters and levels.

const SAMPLE_MS = 200;
const REPORT_MS = 5000;

async function peerStats(pc) {
  const out = { inBytes: 0, inPackets: 0, lost: 0, outBytes: 0, videoFrames: 0, path: null };
  const stats = await pc.getStats();
  let selected = null;
  stats.forEach((r) => {
    if (r.type === "transport" && r.selectedCandidatePairId) selected = stats.get(r.selectedCandidatePairId);
    if (r.type === "inbound-rtp" && r.kind === "audio") {
      out.inBytes = r.bytesReceived || 0;
      out.inPackets = r.packetsReceived || 0;
      out.lost = r.packetsLost || 0;
    }
    if (r.type === "inbound-rtp" && r.kind === "video") out.videoFrames = r.framesDecoded || 0;
    if (r.type === "outbound-rtp" && r.kind === "audio") out.outBytes = r.bytesSent || 0;
    // Firefox has no transport entry; it marks the pair in use instead.
    if (r.type === "candidate-pair" && !selected && (r.selected || (r.nominated && r.state === "succeeded"))) selected = r;
  });
  if (selected) {
    out.path = `${stats.get(selected.localCandidateId)?.candidateType}/${stats.get(selected.remoteCandidateId)?.candidateType}`;
  }
  return out;
}

// `read` returns the call's current internals (VoiceChatContext.jsx). Returns
// a stop function.
export function startVoiceHealthReports(token, read) {
  const peaks = new Map(); // "self" | peerId -> loudest level since the last report
  const previous = new Map(); // RTCPeerConnection -> its last counters

  const sampleTimer = setInterval(() => {
    for (const [key, sampler] of read().samplers.entries()) {
      peaks.set(key, Math.max(peaks.get(key) || 0, sampler.getLevel()));
    }
  }, SAMPLE_MS);

  const round = (n) => Math.round((n || 0) * 1000) / 1000;

  async function report() {
    const call = read();
    const peers = [];
    for (const [peerId, pc] of call.peers.entries()) {
      if (pc.signalingState === "closed") continue;
      const now = await peerStats(pc);
      const last = previous.get(pc) || {};
      previous.set(pc, now);
      const track = pc.getReceivers().find((r) => r.track?.kind === "audio")?.track;
      const sending = pc.getSenders().find((s) => s.track?.kind === "audio")?.track;
      const el = call.audioEls.get(peerId);
      peers.push({
        id: peerId,
        conn: pc.connectionState,
        ice: pc.iceConnectionState,
        sig: pc.signalingState,
        path: now.path,
        inBytes: now.inBytes - (last.inBytes || 0),
        inPackets: now.inPackets - (last.inPackets || 0),
        lost: now.lost - (last.lost || 0),
        outBytes: now.outBytes - (last.outBytes || 0),
        videoFrames: now.videoFrames - (last.videoFrames || 0),
        heard: round(peaks.get(peerId)),
        track: track ? `${track.readyState}${track.muted ? ",no-data" : ""}` : "none",
        sending: sending ? `${sending.readyState}${sending.enabled ? "" : ",off"}` : "none",
        playback: call.playbacks.has(peerId),
        element: el ? `${el.paused ? "paused" : "playing"}${el.muted ? ",muted" : ""}${el.srcObject ? "" : ",empty"}` : "none",
        volume: call.volumes[peerId] ?? 1,
      });
    }
    const micTrack = call.localStream?.getAudioTracks()[0];
    const body = {
      agent: navigator.userAgent,
      hidden: document.hidden,
      context: call.graph?.ctx.state ?? "no-web-audio",
      outputPicked: Boolean(call.outputDeviceId),
      mic: micTrack
        ? {
            label: micTrack.label,
            state: micTrack.readyState,
            enabled: micTrack.enabled,
            systemMuted: micTrack.muted,
            level: round(peaks.get("self")),
            noiseCancel: Boolean(call.mic?.noiseCancel),
          }
        : null,
      selfMuted: call.selfMuted,
      inputMode: call.inputMode,
      peers,
    };
    peaks.clear();
    await fetch("/api/voice/report", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
  }

  // A report that fails must never disturb the call; the next one tries again.
  const reportTimer = setInterval(() => report().catch(() => {}), REPORT_MS);

  return () => {
    clearInterval(sampleTimer);
    clearInterval(reportTimer);
  };
}
