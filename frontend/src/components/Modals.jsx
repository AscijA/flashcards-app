import { useEffect, useRef, useState } from "react";
import { Copy, Upload } from "lucide-react";
import Dialog from "./Dialog";
import { api, COLORS, copyToClipboard, uploadApkgFile } from "../lib/api";

export function SubjectModal({ open, onClose, subject, onSaved, onToast }) {
  const isEdit = Boolean(subject);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [color, setColor] = useState("primary");
  const [isPublic, setIsPublic] = useState(false);
  const [allowEdit, setAllowEdit] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setError("");
    setSaving(false);
    setName(subject?.name || "");
    setDescription(subject?.description || "");
    setColor(subject?.color || "primary");
    setIsPublic(Boolean(subject?.is_public));
    setAllowEdit(Boolean(subject?.allow_edit));
  }, [open, subject]);

  const onSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim()) {
      setError("Naziv predmeta je obavezan.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const body = {
        name: name.trim(),
        description: description.trim(),
        color,
        is_public: isPublic,
        allow_edit: isPublic && allowEdit,
      };
      if (isEdit) {
        await api(`/api/subjects/${subject.id}`, { method: "PUT", body });
        onToast?.("Predmet sačuvan");
      } else {
        await api("/api/subjects", { method: "POST", body });
        onToast?.("Predmet kreiran");
      }
      onSaved?.();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} title={isEdit ? "Uredi predmet" : "Novi predmet"} onClose={onClose}>
      <form onSubmit={onSubmit}>
        {error && <div className="form-error">{error}</div>}
        <div className="form-group">
          <label className="form-label" htmlFor="sm-name">Naziv predmeta</label>
          <input
            id="sm-name"
            className="form-input"
            placeholder="npr. Patologija, Mikrobiologija..."
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={120}
            required
            autoFocus
          />
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="sm-desc">Opis (opcionalno)</label>
          <input
            id="sm-desc"
            className="form-input"
            placeholder="Kratka bilješka o predmetu"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={400}
          />
        </div>
        <div className="form-group">
          <label className="form-label">Boja oznake</label>
          <div className="color-swatches">
            {COLORS.map((c) => (
              <button
                key={c.key}
                type="button"
                className={`color-swatch color-${c.key}${color === c.key ? " selected" : ""}`}
                title={c.label}
                aria-label={c.label}
                onClick={() => setColor(c.key)}
              />
            ))}
          </div>
        </div>
        <div className="form-group">
          <label className="toggle-row">
            <div>
              <div style={{ fontSize: "0.86rem", fontWeight: 550 }}>Podijeli s drugim korisnicima</div>
              <div className="form-hint" style={{ margin: 0 }}>
                Predmet i sve njegove grupe postaju vidljivi kolegama.
              </div>
            </div>
            <input
              type="checkbox"
              checked={isPublic}
              onChange={(e) => {
                setIsPublic(e.target.checked);
                if (!e.target.checked) setAllowEdit(false);
              }}
            />
          </label>
        </div>
        {isPublic && (
          <div className="form-group">
            <label className="toggle-row">
              <div>
                <div style={{ fontSize: "0.86rem", fontWeight: 550 }}>Dozvoli kolegama uređivanje</div>
                <div className="form-hint" style={{ margin: 0 }}>
                  Kolege mogu dodavati i uređivati kartice u ovom predmetu (saradnja).
                </div>
              </div>
              <input
                type="checkbox"
                checked={allowEdit}
                onChange={(e) => setAllowEdit(e.target.checked)}
              />
            </label>
          </div>
        )}
        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose}>Otkaži</button>
          <button type="submit" className="btn primary" disabled={saving}>
            {saving ? "Čuvam..." : isEdit ? "Sačuvaj" : "Kreiraj"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function GroupModal({ open, onClose, subjectId, group, onSaved, onToast }) {
  const isEdit = Boolean(group);
  const [name, setName] = useState("");
  const [tagsText, setTagsText] = useState("");
  const [examDate, setExamDate] = useState("");
  const [description, setDescription] = useState("");
  const [isPublic, setIsPublic] = useState(false);
  const [allowEdit, setAllowEdit] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setError("");
    setSaving(false);
    setName(group?.name || "");
    setTagsText((group?.tags || []).join("; "));
    setExamDate(group?.exam_date || "");
    setDescription(group?.description || "");
    setIsPublic(Boolean(group?.is_public));
    setAllowEdit(Boolean(group?.allow_edit));
  }, [open, group]);

  const onSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim()) {
      setError("Naziv grupe je obavezan.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const tags = tagsText
        .split(/[;,\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const body = {
        name: name.trim(),
        description: description.trim(),
        tags,
        exam_date: examDate || "",
        is_public: isPublic,
        allow_edit: isPublic && allowEdit,
      };
      if (isEdit) {
        await api(`/api/groups/${group.id}`, { method: "PUT", body });
        onToast?.("Grupa sačuvana");
      } else {
        await api(`/api/subjects/${subjectId}/groups`, { method: "POST", body });
        onToast?.("Grupa kreirana");
      }
      onSaved?.();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} title={isEdit ? "Uredi grupu" : "Nova grupa"} onClose={onClose}>
      <form onSubmit={onSubmit}>
        {error && <div className="form-error">{error}</div>}
        <div className="form-group">
          <label className="form-label" htmlFor="gm-name">Naziv grupe</label>
          <input
            id="gm-name"
            className="form-input"
            placeholder="npr. Parcijala 1, Histopatologija..."
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={120}
            required
            autoFocus
          />
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="gm-tags">Tagovi grupe (odvojeni sa ; ili ,)</label>
          <input
            id="gm-tags"
            className="form-input"
            placeholder="npr. Gljive; Virusi; Paraziti"
            value={tagsText}
            onChange={(e) => setTagsText(e.target.value)}
          />
          <div className="form-hint">Kartice mogu imati jedan ili više tagova za brzo filtriranje.</div>
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="gm-date">Datum ispita / parcijale (opcionalno)</label>
          <input
            id="gm-date"
            type="date"
            className="form-input"
            value={examDate}
            onChange={(e) => setExamDate(e.target.value)}
          />
          <div className="form-hint">Prikazuje odbrojavanje dana do ispita na kontrolnoj tabli.</div>
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="gm-desc">Opis (opcionalno)</label>
          <input
            id="gm-desc"
            className="form-input"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={400}
          />
        </div>
        <div className="form-group">
          <label className="toggle-row">
            <div>
              <div style={{ fontSize: "0.86rem", fontWeight: 550 }}>Podijeli ovu grupu s kolegama</div>
              <div className="form-hint" style={{ margin: 0 }}>
                Kolege mogu učiti iz grupe (njihov napredak je odvojen).
              </div>
            </div>
            <input
              type="checkbox"
              checked={isPublic}
              onChange={(e) => {
                setIsPublic(e.target.checked);
                if (!e.target.checked) setAllowEdit(false);
              }}
            />
          </label>
        </div>
        {isPublic && (
          <div className="form-group">
            <label className="toggle-row">
              <div>
                <div style={{ fontSize: "0.86rem", fontWeight: 550 }}>Dozvoli kolegama uređivanje kartica</div>
                <div className="form-hint" style={{ margin: 0 }}>
                  Zajedničko dodavanje i uređivanje kartica u ovoj grupi.
                </div>
              </div>
              <input
                type="checkbox"
                checked={allowEdit}
                onChange={(e) => setAllowEdit(e.target.checked)}
              />
            </label>
          </div>
        )}
        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose}>Otkaži</button>
          <button type="submit" className="btn primary" disabled={saving}>
            {saving ? "Čuvam..." : isEdit ? "Sačuvaj" : "Kreiraj"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function ShareModal({ open, onClose, type, item, onSaved, onToast }) {
  const [isPublic, setIsPublic] = useState(false);
  const [allowEdit, setAllowEdit] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !item) return;
    setIsPublic(Boolean(item.is_public));
    setAllowEdit(Boolean(item.allow_edit));
    setSaving(false);
  }, [open, item]);

  if (!item) return null;
  const shareUrl = `${window.location.origin}/${type === "subject" ? "subjects" : "groups"}/${item.id}`;

  const save = async (nextPub, nextEdit) => {
    setSaving(true);
    try {
      const endpoint = type === "subject" ? `/api/subjects/${item.id}/visibility` : `/api/groups/${item.id}/visibility`;
      await api(endpoint, { method: "PATCH", body: { is_public: nextPub, allow_edit: nextPub && nextEdit } });
      setIsPublic(nextPub);
      setAllowEdit(nextPub && nextEdit);
      onSaved?.();
      onToast?.(nextPub ? "Dijeljenje uključeno" : "Dijeljenje isključeno");
    } catch (err) {
      onToast?.(err.message, true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} title={`Dijeljenje — ${item.name}`} onClose={onClose}>
      <div className="form-group">
        <label className="toggle-row">
          <div>
            <div style={{ fontSize: "0.88rem", fontWeight: 550 }}>
              {type === "subject" ? "Javni predmet" : "Javna grupa"}
            </div>
            <div className="form-hint" style={{ margin: 0 }}>
              Prijavljeni korisnici mogu otvoriti i učiti (svako ima svoj napredak).
            </div>
          </div>
          <input
            type="checkbox"
            checked={isPublic}
            disabled={saving}
            onChange={(e) => save(e.target.checked, e.target.checked ? allowEdit : false)}
          />
        </label>
      </div>

      {isPublic && (
        <div className="form-group">
          <label className="toggle-row">
            <div>
              <div style={{ fontSize: "0.88rem", fontWeight: 550 }}>Dozvoli kolegama uređivanje</div>
              <div className="form-hint" style={{ margin: 0 }}>
                Kolege mogu dodavati nove i uređivati postojeće kartice direktno u špilu.
              </div>
            </div>
            <input
              type="checkbox"
              checked={allowEdit}
              disabled={saving}
              onChange={(e) => save(true, e.target.checked)}
            />
          </label>
        </div>
      )}

      {isPublic && (
        <div className="form-group">
          <label className="form-label">Direktan link</label>
          <div className="share-link-box">
            <input className="form-input" readOnly value={shareUrl} onFocus={(e) => e.target.select()} />
            <button
              type="button"
              className="btn primary"
              onClick={async () => {
                await copyToClipboard(shareUrl);
                onToast?.("Link kopiran");
              }}
            >
              <Copy size={14} /> Kopiraj
            </button>
          </div>
        </div>
      )}

      <div className="form-actions">
        <button type="button" className="btn primary" onClick={onClose}>Gotovo</button>
      </div>
    </Dialog>
  );
}

export function ImportModal({ open, onClose, groupId, onImported, onToast }) {
  const [tab, setTab] = useState("text"); // text | json | html | apkg
  const [subtopic, setSubtopic] = useState("");
  const [textInput, setTextInput] = useState("");
  const [jsonInput, setJsonInput] = useState("");
  const [htmlInput, setHtmlInput] = useState("");
  const [apkgFile, setApkgFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setError("");
    setBusy(false);
    setApkgFile(null);
  }, [open]);

  const handleImport = async (e) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (tab === "apkg") {
        if (!apkgFile) {
          setError("Odaberi Anki .apkg fajl.");
          setBusy(false);
          return;
        }
        const res = await uploadApkgFile(groupId, apkgFile);
        onToast?.(`Uvezeno ${res.imported} Anki kartica`);
        onImported?.();
        onClose();
        return;
      }

      if (tab === "text") {
        const lines = textInput
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        const cards = [];
        for (const line of lines) {
          const parts = line.includes("\t") ? line.split("\t") : line.split("::");
          if (parts.length < 2) continue;
          const q = parts[0].trim();
          const a = parts.slice(1).join(" ").trim();
          if (q && a) cards.push({ subtopic: subtopic.trim() || "Opće", question: q, answer: a });
        }
        if (!cards.length) {
          setError("Nije pronađen nijedan ispravan red (koristi Pitanje :: Odgovor ili Tab).");
          setBusy(false);
          return;
        }
        const res = await api(`/api/groups/${groupId}/import`, { method: "POST", body: { cards } });
        onToast?.(`Uvezeno ${res.imported} kartica`);
        onImported?.();
        onClose();
        return;
      }

      if (tab === "json") {
        let parsed;
        try {
          parsed = JSON.parse(jsonInput);
        } catch (_) {
          setError("JSON nije ispravan.");
          setBusy(false);
          return;
        }
        const cards = Array.isArray(parsed) ? parsed : parsed?.cards;
        if (!Array.isArray(cards) || !cards.length) {
          setError("JSON mora sadržavati niz kartica.");
          setBusy(false);
          return;
        }
        const res = await api(`/api/groups/${groupId}/import`, { method: "POST", body: { cards } });
        onToast?.(`Uvezeno ${res.imported} kartica`);
        onImported?.();
        onClose();
        return;
      }

      if (tab === "html") {
        if (!htmlInput.trim()) {
          setError("Zalijepi ili učitaj HTML fajl.");
          setBusy(false);
          return;
        }
        const res = await api(`/api/groups/${groupId}/import`, { method: "POST", body: { html: htmlInput } });
        onToast?.(`Uvezeno ${res.imported} kartica`);
        onImported?.();
        onClose();
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} title="Uvezi kartice" onClose={onClose}>
      <div className="import-tabs">
        {[
          ["text", "Tekst"],
          ["json", "JSON"],
          ["html", "HTML"],
          ["apkg", "Anki .apkg"],
        ].map(([k, label]) => (
          <button
            key={k}
            type="button"
            className={`import-tab${tab === k ? " active" : ""}`}
            onClick={() => {
              setTab(k);
              setError("");
            }}
          >
            {label}
          </button>
        ))}
      </div>

      <form onSubmit={handleImport}>
        {error && <div className="form-error">{error}</div>}

        {tab === "text" && (
          <>
            <div className="form-group">
              <label className="form-label">Podtema (opcionalno)</label>
              <input className="form-input" value={subtopic} onChange={(e) => setSubtopic(e.target.value)} placeholder="Opće" />
            </div>
            <div className="form-group">
              <label className="form-label">Jedna kartica po redu (Pitanje :: Odgovor ili Tab)</label>
              <textarea
                className="form-textarea"
                rows={7}
                placeholder={"Šta je apoptoza? :: Programirana ćelijska smrt\nGlavni uzročnik malarije? :: Plasmodium falciparum"}
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
              />
            </div>
          </>
        )}

        {tab === "json" && (
          <div className="form-group">
            <label className="form-label">Odaberi .json fajl ili zalijepi sadržaj</label>
            <input
              type="file"
              accept=".json,application/json"
              className="form-input"
              style={{ marginBlockEnd: "0.5rem" }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) f.text().then(setJsonInput);
              }}
            />
            <textarea
              className="form-textarea"
              rows={6}
              placeholder='{"cards": [{"question": "...", "answer": "..."}]}'
              value={jsonInput}
              onChange={(e) => setJsonInput(e.target.value)}
            />
          </div>
        )}

        {tab === "html" && (
          <div className="form-group">
            <label className="form-label">Odaberi .html šablon ili zalijepi HTML</label>
            <input
              type="file"
              accept=".html,.htm,text/html"
              className="form-input"
              style={{ marginBlockEnd: "0.5rem" }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) f.text().then(setHtmlInput);
              }}
            />
            <textarea
              className="form-textarea"
              rows={6}
              placeholder="Zalijepi HTML iz šablona kartica..."
              value={htmlInput}
              onChange={(e) => setHtmlInput(e.target.value)}
            />
          </div>
        )}

        {tab === "apkg" && (
          <div className="form-group">
            <label className="form-label">Anki špil (.apkg, do 25 MB)</label>
            <input
              type="file"
              accept=".apkg,application/zip,application/octet-stream"
              className="form-input"
              onChange={(e) => setApkgFile(e.target.files?.[0] || null)}
            />
            <div className="form-hint">
              Automatski izvlači tekst, slike, Cloze praznine (`{"{{c1::...}}"}`) i tagove direktno iz Anki baze.
            </div>
          </div>
        )}

        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose}>Otkaži</button>
          <button type="submit" className="btn primary" disabled={busy}>
            <Upload size={14} /> {busy ? "Uvozim..." : "Uvezi"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function SubtopicModal({ open, onClose, groupId, subtopics = [], onSaved, onToast }) {
  const [drafts, setDrafts] = useState({});
  const [busy, setBusy] = useState(null);

  useEffect(() => {
    if (!open) return;
    const init = {};
    for (const s of subtopics) init[s] = s;
    setDrafts(init);
    setBusy(null);
  }, [open, subtopics]);

  const rename = async (oldName) => {
    const newName = (drafts[oldName] || "").trim();
    if (!newName || newName === oldName) return;
    setBusy(oldName);
    try {
      await api(`/api/groups/${groupId}/subtopics/rename`, {
        method: "PATCH",
        body: { old_name: oldName, new_name: newName },
      });
      onToast?.(`Preimenovano u "${newName}"`);
      onSaved?.();
    } catch (err) {
      onToast?.(err.message, true);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Dialog open={open} title="Preimenuj podteme" onClose={onClose}>
      {!subtopics.length ? (
        <p style={{ color: "var(--text-muted)", fontSize: "0.88rem" }}>Nema podtema u ovoj grupi.</p>
      ) : (
        subtopics.map((s) => (
          <div className="subtopic-manage-row" key={s}>
            <input
              className="form-input"
              value={drafts[s] ?? s}
              onChange={(e) => setDrafts((d) => ({ ...d, [s]: e.target.value }))}
              maxLength={120}
            />
            <button
              type="button"
              className="btn"
              disabled={busy === s || !(drafts[s] || "").trim() || drafts[s] === s}
              onClick={() => rename(s)}
            >
              Sačuvaj
            </button>
          </div>
        ))
      )}
      <div className="form-actions">
        <button type="button" className="btn primary" onClick={onClose}>Gotovo</button>
      </div>
    </Dialog>
  );
}

export function LightboxModal({ src, onClose }) {
  const payload = typeof src === "string" ? { src, occlusions: [], flipped: false, revealedIds: [] } : src;
  const imgSrc = payload?.src || "";
  const occlusions = payload?.occlusions || [];
  const flipped = Boolean(payload?.flipped);

  const [zoom, setZoom] = useState(1);
  const [dragging, setDragging] = useState(false);
  const [revealedIds, setRevealedIds] = useState(() => new Set());
  const stageRef = useRef(null);
  const dragRef = useRef({ active: false, moved: false, startX: 0, startY: 0, scrollLeft: 0, scrollTop: 0 });

  useEffect(() => {
    if (imgSrc) {
      setZoom(1);
      setDragging(false);
      setRevealedIds(new Set(payload?.revealedIds || []));
    }
  }, [imgSrc, src]);

  const applyZoom = (nextZoom, focusRatioX = null, focusRatioY = null) => {
    const el = stageRef.current;
    let rx = focusRatioX;
    let ry = focusRatioY;
    if (el && (rx === null || ry === null)) {
      rx = el.scrollWidth ? (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth : 0.5;
      ry = el.scrollHeight ? (el.scrollTop + el.clientHeight / 2) / el.scrollHeight : 0.5;
    }
    setZoom(nextZoom);
    requestAnimationFrame(() => {
      const stage = stageRef.current;
      if (!stage) return;
      if (nextZoom === 1) {
        stage.scrollLeft = 0;
        stage.scrollTop = 0;
      } else {
        stage.scrollLeft = Math.max(0, (rx ?? 0.5) * stage.scrollWidth - stage.clientWidth / 2);
        stage.scrollTop = Math.max(0, (ry ?? 0.5) * stage.scrollHeight - stage.clientHeight / 2);
      }
    });
  };

  const onPointerDown = (e) => {
    if (zoom <= 1) return;
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const el = stageRef.current;
    if (!el) return;
    el.setPointerCapture?.(e.pointerId);
    dragRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      scrollLeft: el.scrollLeft,
      scrollTop: el.scrollTop,
    };
    setDragging(true);
  };

  const onPointerMove = (e) => {
    const d = dragRef.current;
    if (!d.active) return;
    const el = stageRef.current;
    if (!el) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) d.moved = true;
    el.scrollLeft = d.scrollLeft - dx;
    el.scrollTop = d.scrollTop - dy;
  };

  const onPointerUp = (e) => {
    if (!dragRef.current.active) return;
    dragRef.current.active = false;
    setDragging(false);
    stageRef.current?.releasePointerCapture?.(e.pointerId);
    setTimeout(() => {
      dragRef.current.moved = false;
    }, 40);
  };

  const onDoubleClick = (e) => {
    if (e.target.closest(".occ-rect")) return;
    const el = stageRef.current;
    if (zoom > 1) {
      applyZoom(1);
      return;
    }
    if (!el) {
      applyZoom(2);
      return;
    }
    const r = el.getBoundingClientRect();
    const rx = Math.max(0, Math.min(1, (e.clientX - r.left + el.scrollLeft) / (el.scrollWidth || 1)));
    const ry = Math.max(0, Math.min(1, (e.clientY - r.top + el.scrollTop) / (el.scrollHeight || 1)));
    applyZoom(2, rx, ry);
  };

  const toggleMask = (e, id) => {
    e.stopPropagation();
    if (dragRef.current.moved) return;
    setRevealedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <Dialog open={Boolean(imgSrc)} title="Pregled slike" onClose={onClose} lightbox>
      <div className="lightbox-toolbar">
        <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
          {zoom > 1
            ? "Povuci sliku za pomjeranje fokusa (dupli klik za 1×)"
            : "Odaberi uvećanje ili dupli klik na sliku"}
        </span>
        <div style={{ display: "flex", gap: "0.3rem" }}>
          {[1, 2, 3, 4].map((z) => (
            <button
              key={z}
              type="button"
              className={`btn${zoom === z ? " primary" : ""}`}
              onClick={() => applyZoom(z)}
            >
              {z}×
            </button>
          ))}
        </div>
      </div>
      <div
        ref={stageRef}
        className={`lightbox-stage${zoom > 1 ? " is-zoomed" : ""}${dragging ? " is-dragging" : ""}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={onDoubleClick}
      >
        {imgSrc && (
          <div className={`lightbox-canvas${zoom > 1 ? ` zoom-${zoom}` : ""}`}>
            <img
              src={imgSrc}
              alt="Uvećana slika"
              draggable={false}
              className="lightbox-img"
            />
            {occlusions.length > 0 && (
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
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}

export function ChangePasswordModal({ open, onClose, onToast }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setCurrentPassword("");
    setNewPassword("");
    setError("");
    setSaving(false);
  }, [open]);

  const onSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSaving(true);
    try {
      await api("/api/auth/password", {
        method: "POST",
        body: { current_password: currentPassword, new_password: newPassword },
      });
      onToast?.("Lozinka uspješno promijenjena");
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} title="Promijeni lozinku" onClose={onClose}>
      <form onSubmit={onSubmit}>
        {error && <div className="form-error">{error}</div>}
        <div className="form-group">
          <label className="form-label" htmlFor="cp-cur">Trenutna lozinka</label>
          <input
            id="cp-cur"
            type="password"
            className="form-input"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            required
          />
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="cp-new">Nova lozinka (min. 6 znakova)</label>
          <input
            id="cp-new"
            type="password"
            className="form-input"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            minLength={6}
            required
          />
        </div>
        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose}>Otkaži</button>
          <button type="submit" className="btn primary" disabled={saving}>
            {saving ? "Čuvam..." : "Promijeni lozinku"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function ConfirmModal({ open, title, message, confirmLabel = "Potvrdi", danger = false, onConfirm, onClose }) {
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) setBusy(false);
  }, [open]);

  return (
    <Dialog open={open} title={title || "Potvrda"} onClose={onClose}>
      <p style={{ margin: "0 0 1rem", fontSize: "0.9rem", color: "var(--text-muted)" }}>{message}</p>
      <div className="form-actions">
        <button type="button" className="btn" onClick={onClose}>Otkaži</button>
        <button
          type="button"
          className={`btn${danger ? " danger" : " primary"}`}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await onConfirm?.();
              onClose();
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Sačekaj..." : confirmLabel}
        </button>
      </div>
    </Dialog>
  );
}

export function UserGuideModal({ open, onClose }) {
  return (
    <Dialog open={open} title="Korisničko uputstvo" onClose={onClose}>
      <div className="guide-content">
        <div className="guide-block">
          <h3>1. Organizacija i tagovi</h3>
          <ul>
            <li><strong>Predmet → Grupa → Podteme & Tagovi:</strong> Svaka grupa može imati datum ispita i više tagova (npr. <em>Gljive; Virusi; Paraziti</em>), a kartica može imati jedan ili više tagova istovremeno.</li>
          </ul>
        </div>
        <div className="guide-block">
          <h3>2. Pametno učenje (4 ocjene, Re-queue i Swipe)</h3>
          <ul>
            <li><strong>4 nivoa pamćenja:</strong> <em>Ponovi</em> (vraća karticu za 3 poteza u istoj sesiji!), <em>Teško</em>, <em>Dobro</em> i <em>Lako</em> — raspoređuju sljedeće ponavljanje po SRS algoritmu.</li>
            <li><strong>Gestovi na mobitelu:</strong> Prevuci karticu <strong>desno</strong> za <em>Dobro</em> ili <strong>lijevo</strong> za <em>Ponovi</em>.</li>
            <li><strong>Vrati nazad (Undo):</strong> Nakon ocjenjivanja klikni <em>Vrati nazad</em> u poruci ili pritisni <span className="guide-kbd">Ctrl+Z</span>.</li>
            <li><strong>Prečice:</strong> <span className="guide-kbd">Space</span> okreni · <span className="guide-kbd">0</span> Ponovi · <span className="guide-kbd">1</span> Teško · <span className="guide-kbd">2</span> Dobro · <span className="guide-kbd">3</span> Lako · <span className="guide-kbd">←</span>/<span className="guide-kbd">→</span> navigacija · <span className="guide-kbd">R</span> obrni strane.</li>
          </ul>
        </div>
        <div className="guide-block">
          <h3>3. Image Occlusion, Cloze, Markdown i Pomoć</h3>
          <ul>
            <li><strong>Maskiranje slike (Image Occlusion):</strong> Dodaj sliku na prednju stranu i klikni <em>Maskiraj sliku</em> da nacrtaš skrivene pravougaonike (idealno za anatomiju i histologiju).</li>
            <li><strong>Cloze praznine:</strong> Omotaj pojmove kao <code>{"{{pojam}}"}</code> ili <code>{"{{c1::pojam::hint}}"}</code> da ih skrivaš i otkrivaš klikom.</li>
            <li><strong>Više slika, tabele i mnemonik:</strong> Obje strane podržavaju više slika (i <span className="guide-kbd">Ctrl+V</span>), Markdown tabele, podebljan tekst i skriveni savjet/mnemonik.</li>
          </ul>
        </div>
        <div className="guide-block">
          <h3>4. Simulacija ispita, Anki uvoz i Saradnja</h3>
          <ul>
            <li><strong>Test režim:</strong> Odaberi <em>Test</em> u grupi za simulaciju ispita sa štopericom i pregledom najslabijih podtema.</li>
            <li><strong>Anki (.apkg) uvoz:</strong> U meniju ⋯ → <em>Uvezi</em> → <em>Anki .apkg</em> uvezi gotove špilove sa slikama.</li>
            <li><strong>Saradnja & Offline rad:</strong> Kod dijeljenja možeš uključiti <em>Dozvoli kolegama uređivanje</em>. Aplikacija radi i bez interneta — ocjene se automatski sinhronizuju čim se konekcija vrati.</li>
          </ul>
        </div>
      </div>
      <div className="form-actions">
        <button type="button" className="btn primary" onClick={onClose}>Razumijem</button>
      </div>
    </Dialog>
  );
}
