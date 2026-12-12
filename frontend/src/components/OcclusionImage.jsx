import { useRef, useState } from "react";
import { Trash2 } from "lucide-react";

/**
 * Displays a card image with optional interactive occlusion masks.
 * Each occlusion rect has normalized [0..1] coords: { id, x, y, w, h, label? }
 */
export function OcclusionImage({ src, occlusions = [], flipped = false, onZoom, alt = "Slika kartice" }) {
  const [revealedIds, setRevealedIds] = useState(() => new Set());

  const toggleMask = (e, id) => {
    e.stopPropagation();
    setRevealedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  if (!occlusions || !occlusions.length) {
    return (
      <img
        src={src}
        alt={alt}
        className="card-image"
        loading="lazy"
        onClick={(e) => {
          e.stopPropagation();
          onZoom?.({ src, occlusions: [], flipped });
        }}
      />
    );
  }

  return (
    <div className="occlusion-wrap" onClick={(e) => e.stopPropagation()}>
      <img
        src={src}
        alt={alt}
        className="card-image"
        loading="lazy"
        onClick={() => onZoom?.({ src, occlusions, flipped, revealedIds: Array.from(revealedIds) })}
      />
      <svg className="occlusion-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-label="Skriveni dijelovi slike">
        {occlusions.map((rect, idx) => {
          const rid = rect.id || `occ-${idx}`;
          const isRev = flipped || revealedIds.has(rid);
          const x = Math.max(0, Math.min(100, Number(rect.x) * 100));
          const y = Math.max(0, Math.min(100, Number(rect.y) * 100));
          const w = Math.max(1, Math.min(100 - x, Number(rect.w) * 100));
          const h = Math.max(1, Math.min(100 - y, Number(rect.h) * 100));
          return (
            <g key={rid} onClick={(e) => toggleMask(e, rid)}>
              <rect
                className={`occ-rect${isRev ? " revealed" : ""}`}
                x={x}
                y={y}
                width={w}
                height={h}
                rx="0.8"
              />
              {!isRev ? (
                <text
                  x={x + w / 2}
                  y={y + h / 2}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill="#ffffff"
                  fontSize="3.6"
                  fontWeight="700"
                  style={{ pointerEvents: "none", userSelect: "none" }}
                >
                  {idx + 1}
                </text>
              ) : rect.label ? (
                <text
                  x={x + w / 2}
                  y={Math.max(3, y - 1.2)}
                  textAnchor="middle"
                  fill="#15803d"
                  stroke="#ffffff"
                  strokeWidth="0.6"
                  paintOrder="stroke"
                  fontSize="3.1"
                  fontWeight="700"
                  style={{ pointerEvents: "none", userSelect: "none" }}
                >
                  {rect.label}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/**
 * Interactive pointer-drag editor for drawing Image Occlusion masks on the front image.
 */
export function OcclusionEditor({ src, occlusions, onChange }) {
  const stageRef = useRef(null);
  const [draft, setDraft] = useState(null);

  const getRelPos = (e) => {
    const el = stageRef.current;
    if (!el) return { x: 0, y: 0 };
    const r = el.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    const y = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
    return { x, y };
  };

  const onPointerDown = (e) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const pt = getRelPos(e);
    setDraft({ startX: pt.x, startY: pt.y, x: pt.x, y: pt.y, w: 0, h: 0 });
  };

  const onPointerMove = (e) => {
    if (!draft) return;
    const pt = getRelPos(e);
    const x = Math.min(draft.startX, pt.x);
    const y = Math.min(draft.startY, pt.y);
    const w = Math.abs(pt.x - draft.startX);
    const h = Math.abs(pt.y - draft.startY);
    setDraft((d) => (d ? { ...d, x, y, w, h } : null));
  };

  const onPointerUp = () => {
    if (!draft) return;
    if (draft.w >= 0.025 && draft.h >= 0.025) {
      const nextRect = {
        id: `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
        x: Number(draft.x.toFixed(4)),
        y: Number(draft.y.toFixed(4)),
        w: Number(draft.w.toFixed(4)),
        h: Number(draft.h.toFixed(4)),
        label: "",
      };
      onChange([...(occlusions || []), nextRect]);
    }
    setDraft(null);
  };

  const updateLabel = (idx, label) => {
    const next = occlusions.map((r, i) => (i === idx ? { ...r, label } : r));
    onChange(next);
  };

  const removeMask = (idx) => {
    onChange(occlusions.filter((_, i) => i !== idx));
  };

  return (
    <div style={{ marginBlockStart: "0.65rem" }}>
      <div className="form-hint" style={{ marginBlockEnd: "0.45rem" }}>
        Povuci prstom ili mišem preko slike da sakriješ pojmove ili strukture (Image Occlusion).
      </div>
      <div
        ref={stageRef}
        className="occ-editor-stage"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => setDraft(null)}
      >
        <img src={src} alt="Slika za maskiranje" draggable={false} />
        <svg className="occlusion-svg" viewBox="0 0 100 100" preserveAspectRatio="none">
          {(occlusions || []).map((r, idx) => (
            <g key={r.id || idx}>
              <rect
                x={r.x * 100}
                y={r.y * 100}
                width={r.w * 100}
                height={r.h * 100}
                rx="0.8"
                fill="#d97706"
                fillOpacity="0.72"
                stroke="#ffffff"
                strokeWidth="0.45"
              />
              <text
                x={(r.x + r.w / 2) * 100}
                y={(r.y + r.h / 2) * 100}
                textAnchor="middle"
                dominantBaseline="central"
                fill="#ffffff"
                fontSize="3.8"
                fontWeight="700"
              >
                {idx + 1}
              </text>
            </g>
          ))}
          {draft && draft.w > 0.005 && draft.h > 0.005 && (
            <rect
              x={draft.x * 100}
              y={draft.y * 100}
              width={draft.w * 100}
              height={draft.h * 100}
              fill="#2563eb"
              fillOpacity="0.35"
              stroke="#2563eb"
              strokeWidth="0.5"
              strokeDasharray="1.5 1"
            />
          )}
        </svg>
      </div>

      {occlusions && occlusions.length > 0 && (
        <div className="occ-list">
          {occlusions.map((r, idx) => (
            <div className="occ-list-row" key={r.id || idx}>
              <span className="quiet-tag">#{idx + 1}</span>
              <input
                className="form-input"
                type="text"
                placeholder={`Naziv skrivenog dijela #${idx + 1} (opcionalno)`}
                value={r.label || ""}
                onChange={(e) => updateLabel(idx, e.target.value)}
                maxLength={120}
                style={{ minBlockSize: "2.1rem", fontSize: "0.88rem" }}
              />
              <button
                type="button"
                className="btn-icon danger ghost"
                onClick={() => removeMask(idx)}
                aria-label="Obriši masku"
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
