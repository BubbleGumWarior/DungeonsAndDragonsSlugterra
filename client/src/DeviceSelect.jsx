import { useLayoutEffect, useRef } from "react";
import { CaretUpDownIcon, MicrophoneIcon, SpeakerHighIcon, VideoCameraIcon } from "@phosphor-icons/react";

// Shared mic / speaker / camera dropdown, used by the Voice panel's device
// list and Settings' Voice & Video section. Styles live in VoicePanel.css.

const KINDS = {
  mic: { icon: MicrophoneIcon, fallbackName: "Microphone" },
  speakers: { icon: SpeakerHighIcon, fallbackName: "Speakers" },
  camera: { icon: VideoCameraIcon, fallbackName: "Camera" },
};

// Chrome lists a "default" and a "communications" alias for the same devices
// it already lists individually; "System default" covers the first and the
// second is just noise in a short list.
const isAlias = (device) => device.deviceId === "default" || device.deviceId === "communications";

const supportsCustomSelect = () => typeof CSS !== "undefined" && CSS.supports?.("appearance", "base-select");

export default function DeviceSelect({ label, kind, devices, value, onChange, disabled = false }) {
  const { icon: KindIcon, fallbackName } = KINDS[kind];
  const selectRef = useRef(null);
  const options = devices.filter((d) => !isAlias(d));
  const index = options.findIndex((d) => d.deviceId === value);
  const current = index >= 0 ? options[index].label || `${fallbackName} ${index + 1}` : "System default";

  // Customizable select (Chromium): give it a closed face of
  // <button><selectedcontent>, which the browser keeps mirroring the chosen
  // option, so a long device name can ellipsize before the caret. Added here
  // rather than in JSX because React flags a <button> inside a <select>;
  // React never touches it, since it only reconciles the <option>s.
  useLayoutEffect(() => {
    const select = selectRef.current;
    if (!select || !supportsCustomSelect() || select.querySelector(":scope > button")) return;
    const face = document.createElement("button");
    face.type = "button";
    face.className = "device-select-face";
    face.append(document.createElement("selectedcontent"));
    select.prepend(face);
  }, []);

  return (
    <label className="voice-device-field">
      <span className="voice-device-label">{label}</span>
      <span className="device-select">
        <KindIcon weight="bold" className="device-select-icon" aria-hidden="true" />
        <select
          ref={selectRef}
          className="device-select-input"
          value={index >= 0 ? value : ""}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          title={current}
        >
          <option value="">System default</option>
          {options.map((d, i) => (
            <option key={d.deviceId || i} value={d.deviceId}>
              {d.label || `${fallbackName} ${i + 1}`}
            </option>
          ))}
        </select>
        <CaretUpDownIcon weight="bold" className="device-select-caret" aria-hidden="true" />
      </span>
    </label>
  );
}
