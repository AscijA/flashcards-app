import { useEffect, useId, useRef } from "react";
import { X } from "lucide-react";

export default function Dialog({ open, title, onClose, lightbox = false, children }) {
  const ref = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) {
      el.showModal();
    } else if (!open && el.open) {
      el.close();
    }
  }, [open]);

  // Safari fallback for <dialog closedby="any">
  useEffect(() => {
    const el = ref.current;
    if (!el || "closedBy" in HTMLDialogElement.prototype) return;
    const isOutside = (e) => {
      const r = el.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let downOut = false;
    const onDown = (e) => { downOut = isOutside(e); };
    const onUp = (e) => { if (downOut && isOutside(e)) el.close(); };
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointerup", onUp);
    return () => {
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointerup", onUp);
    };
  }, [open]);

  if (!open) return null;

  return (
    <dialog
      ref={ref}
      className={`app-dialog${lightbox ? " lightbox-dialog" : ""}`}
      {...{ closedby: "any" }}
      aria-labelledby={titleId}
      onClose={() => onClose?.()}
    >
      <div className="modal-header">
        <h1 id={titleId} className="modal-title">{title}</h1>
        <button type="button" className="btn-icon ghost" onClick={() => ref.current?.close()} aria-label="Zatvori">
          <X size={16} />
        </button>
      </div>
      <div className="modal-body">{children}</div>
    </dialog>
  );
}
