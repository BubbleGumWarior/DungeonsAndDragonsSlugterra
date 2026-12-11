import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { PencilSimpleIcon, XIcon } from "@phosphor-icons/react";
import { useAuth } from "./AuthContext.jsx";
import { NICKNAME_MAX_LENGTH } from "./slugData.js";
import "./Panel.css";
import "./BarterModal.css";
import "./SlugNicknameModal.css";

// Names a slug that has warmed to Friendly or better. The nickname shows on the
// owner's Slugs tab and in combat; the Slugpedia keeps the species name.
// Saving an empty name clears it.
export default function SlugNicknameModal({ slug, onClose }) {
  const { token } = useAuth();
  const [value, setValue] = useState(slug.nickname || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const inputRef = useRef(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  async function save(next) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/slugs/${slug.id}/nickname`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ nickname: next }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not save that nickname.");
      onClose();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  const trimmed = value.replace(/\s+/g, " ").trim();
  const unchanged = trimmed === (slug.nickname || "");

  return createPortal(
    <div className="barter-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <form
        className="barter-card slug-nickname"
        role="dialog"
        aria-modal="true"
        aria-labelledby="slug-nickname-title"
        onSubmit={(e) => {
          e.preventDefault();
          if (!unchanged) save(trimmed);
        }}
      >
        <button type="button" className="barter-close" onClick={onClose} aria-label="Close" disabled={busy}>
          <XIcon weight="bold" />
        </button>
        <div className="barter-head">
          <span className="barter-head-icon">
            <PencilSimpleIcon weight="duotone" />
          </span>
          <div>
            <p className="barter-kicker">{slug.name}</p>
            <h3 id="slug-nickname-title" className="barter-title">
              Give it a nickname
            </h3>
            <p className="slug-nickname-sub">Only you and your fights see it — the Slugpedia keeps its real name.</p>
          </div>
        </div>

        {error && <p className="panel-error">{error}</p>}

        <input
          ref={inputRef}
          className="slug-nickname-input"
          type="text"
          value={value}
          maxLength={NICKNAME_MAX_LENGTH}
          placeholder={slug.name}
          onChange={(e) => setValue(e.target.value)}
          aria-label="Nickname"
          disabled={busy}
        />
        <div className="slug-nickname-actions">
          {slug.nickname && (
            <button type="button" className="slug-nickname-clear" onClick={() => save("")} disabled={busy}>
              Remove nickname
            </button>
          )}
          <button type="submit" className="slug-nickname-save" disabled={busy || unchanged}>
            {trimmed ? "Save" : "Clear"}
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
}
