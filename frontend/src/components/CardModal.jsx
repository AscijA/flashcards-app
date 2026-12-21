import { useEffect, useRef, useState } from "react";
import { ChevronDown, ImagePlus, Layers, Plus, Sparkles, Upload, X } from "lucide-react";
import Dialog from "./Dialog";
import { OcclusionEditor } from "./OcclusionImage";
import { api, colorForKey, uploadImageFile } from "../lib/api";

export default function CardModal({
  open,
  onClose,
  groupId,
  card,
  groupTags = [],
  existingSubtopics = [],
  siblingGroups = [],
  isOwner = true,
  defaultSubtopic = "",
  defaultTags = [],
  onSaved,
  onToast,
}) {
  const isEdit = Boolean(card);
  const [subtopic, setSubtopic] = useState("");
  const [targetGroupId, setTargetGroupId] = useState(groupId);
  const [availableTags, setAvailableTags] = useState([]);
  const [selectedTags, setSelectedTags] = useState([]);
  const [newTagInput, setNewTagInput] = useState("");

  const [question, setQuestion] = useState("");
  const [qImages, setQImages] = useState([]);
  const [occlusions, setOcclusions] = useState([]);
  const [showOccEditor, setShowOccEditor] = useState(false);
  const [splitOcclusionCards, setSplitOcclusionCards] = useState(false);

  const [optionsText, setOptionsText] = useState("");
  const [hint, setHint] = useState("");
  const [answer, setAnswer] = useState("");
  const [aImages, setAImages] = useState([]);
  const [source, setSource] = useState("");

  const [uploadingSide, setUploadingSide] = useState(null);
  const [dragSide, setDragSide] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const qTextRef = useRef(null);
  const qFileRef = useRef(null);
  const aFileRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    setError("");
    setSaving(false);
    setUploadingSide(null);
    setDragSide(null);
    setSplitOcclusionCards(false);

    if (card) {
      setSubtopic(card.subtopic === "Opće" ? "" : card.subtopic || "");
      setTargetGroupId(card.group_id || groupId);
      const merged = Array.from(new Set([...(groupTags || []), ...(card.tags || [])]));
      setAvailableTags(merged);
      setSelectedTags(card.tags || []);
      setQuestion(card.question || "");
      setQImages(card.question_images?.length ? card.question_images : card.question_image ? [card.question_image] : []);
      setOcclusions(card.occlusions || []);
      setShowOccEditor((card.occlusions || []).length > 0);
      setOptionsText((card.options || []).join("\n"));
      setHint(card.hint || "");
      setAnswer(card.answer || "");
      setAImages(card.answer_images?.length ? card.answer_images : card.answer_image ? [card.answer_image] : []);
      setSource(card.source || "");
    } else {
      setSubtopic(defaultSubtopic === "Opće" ? "" : defaultSubtopic || "");
      setTargetGroupId(groupId);
      const merged = Array.from(new Set([...(groupTags || []), ...(defaultTags || [])]));
      setAvailableTags(merged);
      setSelectedTags(defaultTags || []);
      setQuestion("");
      setQImages([]);
      setOcclusions([]);
      setShowOccEditor(false);
      setOptionsText("");
      setHint("");
      setAnswer("");
      setAImages([]);
      setSource("");
    }
    setNewTagInput("");
  }, [open, card, groupId]);

  const toggleTag = (tag) => {
    setSelectedTags((prev) =>
      prev.some((t) => t.toLowerCase() === tag.toLowerCase())
        ? prev.filter((t) => t.toLowerCase() !== tag.toLowerCase())
        : [...prev, tag]
    );
  };

  const addNewTag = () => {
    const val = newTagInput.trim();
    if (!val) return;
    const exists = availableTags.find((t) => t.toLowerCase() === val.toLowerCase());
    const finalTag = exists || val;
    if (!exists) setAvailableTags((prev) => [...prev, finalTag]);
    if (!selectedTags.some((t) => t.toLowerCase() === finalTag.toLowerCase())) {
      setSelectedTags((prev) => [...prev, finalTag]);
    }
    setNewTagInput("");
  };

  const handleFiles = async (side, fileList) => {
    const all = Array.from(fileList || []);
    if (!all.length) return;
    const files = all.filter((f) => f.type.startsWith("image/"));
    if (!files.length) {
      setError("Podržane su samo slike (PNG, JPEG, WebP ili GIF).");
      return;
    }
    setError("");
    setUploadingSide(side);
    try {
      const uploaded = [];
      for (const f of files.slice(0, 6)) {
        const url = await uploadImageFile(f);
        uploaded.push(url);
      }
      if (side === "q") {
        setQImages((prev) => [...prev, ...uploaded].slice(0, 6));
      } else {
        setAImages((prev) => [...prev, ...uploaded].slice(0, 6));
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setUploadingSide(null);
    }
  };

  const handlePaste = (side) => (e) => {
    const items = Array.from(e.clipboardData?.items || []);
    const imgItems = items.filter((i) => i.type && i.type.startsWith("image/"));
    if (!imgItems.length) return;
    const files = imgItems.map((i) => i.getAsFile()).filter(Boolean);
    if (files.length) {
      e.preventDefault();
      handleFiles(side, files);
    }
  };

  const dragHandlers = (side) => ({
    onDragEnter: (e) => {
      e.preventDefault();
      e.stopPropagation();
      setDragSide(side);
    },
    onDragOver: (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
      if (dragSide !== side) setDragSide(side);
    },
    onDragLeave: (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!e.currentTarget.contains(e.relatedTarget)) {
        setDragSide((cur) => (cur === side ? null : cur));
      }
    },
    onDrop: (e) => {
      e.preventDefault();
      e.stopPropagation();
      setDragSide(null);
      if (e.dataTransfer?.files?.length) {
        handleFiles(side, e.dataTransfer.files);
      }
    },
  });

  const wrapCloze = () => {
    const el = qTextRef.current;
    if (!el) return;
    const start = el.selectionStart ?? question.length;
    const end = el.selectionEnd ?? question.length;
    const selected = question.slice(start, end) || "pojam";
    const wrapped = `{{${selected}}}`;
    const next = question.slice(0, start) + wrapped + question.slice(end);
    setQuestion(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + 2, start + 2 + selected.length);
    });
  };

  const removeQImg = (idx) => {
    setQImages((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      if (idx === 0) {
        setOcclusions([]);
        setShowOccEditor(false);
      }
      return next;
    });
  };

  const saveCard = async (addAnother = false) => {
    setError("");
    const q = question.trim();
    let a = answer.trim();
    const opts = optionsText
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    const activeOcclusions = qImages.length > 0 ? occlusions : [];

    // Auto-fill back text for Cloze-only cards if answer left empty
    if (!a && !aImages.length && !activeOcclusions.length && /\{\{[^}]+\}\}/.test(q)) {
      a = q.replace(/\{\{(?:c\d+::)?([^}:]+?)(?:::[^}]+?)?\}\}/g, "**$1**");
    }

    if (!q && !qImages.length) {
      setError("Prednja strana mora imati tekst, sliku ili oboje.");
      return;
    }
    if (!a && !aImages.length && !activeOcclusions.length) {
      setError("Zadnja strana mora imati tekst, sliku ili skrivene dijelove slike.");
      return;
    }

    setSaving(true);
    try {
      if (!isEdit && splitOcclusionCards && activeOcclusions.length > 1) {
        const cardsToCreate = activeOcclusions.map((mask, idx) => ({
          subtopic: subtopic.trim() || "Opće",
          tags: selectedTags,
          question: q || `Identificiraj označeni dio #${idx + 1}`,
          question_images: qImages,
          occlusions: [mask],
          options: opts,
          hint: hint.trim(),
          answer: mask.label || a || `Dio #${idx + 1}`,
          answer_images: aImages,
          source: source.trim(),
        }));
        const res = await api(`/api/groups/${groupId}/import`, {
          method: "POST",
          body: { cards: cardsToCreate },
        });
        onToast?.(`Dodano ${res.imported} occlusion kartica`);
        onSaved?.({ keepOpen: false });
        onClose();
        return;
      }

      const payload = {
        subtopic: subtopic.trim() || "Opće",
        tags: selectedTags,
        question: q,
        question_images: qImages,
        occlusions: activeOcclusions,
        options: opts,
        hint: hint.trim(),
        answer: a,
        answer_images: aImages,
        source: source.trim(),
      };

      if (isEdit) {
        if (isOwner && Number(targetGroupId) !== Number(card.group_id)) {
          payload.group_id = Number(targetGroupId);
        }
        await api(`/api/cards/${card.id}`, { method: "PUT", body: payload });
        onToast?.("Kartica sačuvana");
        onSaved?.({ keepOpen: false });
        onClose();
      } else {
        await api(`/api/groups/${groupId}/cards`, { method: "POST", body: payload });
        onToast?.("Kartica dodana");
        onSaved?.({ keepOpen: addAnother });
        if (addAnother) {
          setQuestion("");
          setQImages([]);
          setOcclusions([]);
          setShowOccEditor(false);
          setOptionsText("");
          setHint("");
          setAnswer("");
          setAImages([]);
          setSource("");
          requestAnimationFrame(() => qTextRef.current?.focus());
        } else {
          onClose();
        }
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const optionalCount =
    (selectedTags.length ? 1 : 0) +
    (subtopic.trim() ? 1 : 0) +
    (hint.trim() ? 1 : 0) +
    (optionsText.trim() ? 1 : 0) +
    (source.trim() ? 1 : 0);

  return (
    <Dialog open={open} title={isEdit ? "Uredi karticu" : "Nova kartica"} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          saveCard(false);
        }}
      >
        {error && <div className="form-error">{error}</div>}

        {/* Front side (Question + Drag & Drop Images) */}
        <div
          className={`side-box${dragSide === "q" ? " is-drag-over" : ""}`}
          onPaste={handlePaste("q")}
          {...dragHandlers("q")}
        >
          <div className="side-box-head">
            <p className="side-box-title">Prednja strana (Pitanje)</p>
            <button type="button" className="btn ghost" onClick={wrapCloze} title="Sakrij označeni pojam kao {{pojam}}">
              <Sparkles size={13} /> Sakrij pojam {"{{…}}"}
            </button>
          </div>
          <textarea
            ref={qTextRef}
            className="form-textarea"
            rows={3}
            placeholder="Unesi pitanje ili {{sakriveni pojam}}..."
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
          />

          <input
            ref={qFileRef}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(e) => {
              handleFiles("q", e.target.files);
              e.target.value = "";
            }}
          />

          <div
            role="button"
            tabIndex={0}
            className={`dropzone${dragSide === "q" ? " is-drag-over" : ""}${uploadingSide === "q" ? " is-busy" : ""}`}
            onClick={() => qFileRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                qFileRef.current?.click();
              }
            }}
          >
            {dragSide === "q" ? <Upload size={15} /> : <ImagePlus size={15} />}
            <span>
              {uploadingSide === "q"
                ? "Učitavam slike..."
                : dragSide === "q"
                ? "Pusti slike za prednju stranu"
                : qImages.length
                ? "Prevuci još slika ovdje, klikni ili Ctrl+V"
                : "Prevuci slike ovdje, klikni za odabir ili Ctrl+V"}
            </span>
          </div>

          {qImages.length > 0 && (
            <>
              <div className="img-thumbs">
                {qImages.map((url, idx) => (
                  <div className="img-thumb-item" key={`${url}-${idx}`}>
                    <img src={url} alt={`Slika pitanja ${idx + 1}`} />
                    <button
                      type="button"
                      className="img-thumb-rm"
                      onClick={() => removeQImg(idx)}
                      aria-label="Ukloni sliku"
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))}
              </div>
              <div className="img-picker-row">
                <button
                  type="button"
                  className={`btn${showOccEditor ? " active" : ""}`}
                  onClick={() => setShowOccEditor((v) => !v)}
                >
                  <Layers size={14} />
                  Maskiraj sliku {occlusions.length ? `(${occlusions.length})` : ""}
                </button>
              </div>
            </>
          )}

          {showOccEditor && qImages.length > 0 && (
            <>
              <OcclusionEditor src={qImages[0]} occlusions={occlusions} onChange={setOcclusions} />
              {!isEdit && occlusions.length > 1 && (
                <label className="toggle-row" style={{ marginBlockStart: "0.65rem" }}>
                  <span style={{ fontSize: "0.84rem" }}>
                    Generiši zasebnu karticu za svaki skriveni dio ({occlusions.length} kartica)
                  </span>
                  <input
                    type="checkbox"
                    checked={splitOcclusionCards}
                    onChange={(e) => setSplitOcclusionCards(e.target.checked)}
                  />
                </label>
              )}
            </>
          )}
        </div>

        {/* Back side (Answer + Drag & Drop Images) */}
        <div
          className={`side-box${dragSide === "a" ? " is-drag-over" : ""}`}
          onPaste={handlePaste("a")}
          {...dragHandlers("a")}
        >
          <div className="side-box-head">
            <p className="side-box-title">Zadnja strana (Odgovor)</p>
            <span className="form-hint" style={{ margin: 0 }}>**podebljano**, liste i | tabele |</span>
          </div>
          <textarea
            className="form-textarea answer-textarea"
            rows={7}
            placeholder="Unesi odgovor..."
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
          />

          <input
            ref={aFileRef}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(e) => {
              handleFiles("a", e.target.files);
              e.target.value = "";
            }}
          />

          <div
            role="button"
            tabIndex={0}
            className={`dropzone${dragSide === "a" ? " is-drag-over" : ""}${uploadingSide === "a" ? " is-busy" : ""}`}
            onClick={() => aFileRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                aFileRef.current?.click();
              }
            }}
          >
            {dragSide === "a" ? <Upload size={15} /> : <ImagePlus size={15} />}
            <span>
              {uploadingSide === "a"
                ? "Učitavam slike..."
                : dragSide === "a"
                ? "Pusti slike za zadnju stranu"
                : aImages.length
                ? "Prevuci još slika ovdje, klikni ili Ctrl+V"
                : "Prevuci slike ovdje, klikni za odabir ili Ctrl+V"}
            </span>
          </div>

          {aImages.length > 0 && (
            <div className="img-thumbs">
              {aImages.map((url, idx) => (
                <div className="img-thumb-item" key={`${url}-${idx}`}>
                  <img src={url} alt={`Slika odgovora ${idx + 1}`} />
                  <button
                    type="button"
                    className="img-thumb-rm"
                    onClick={() => setAImages((prev) => prev.filter((_, i) => i !== idx))}
                    aria-label="Ukloni sliku"
                  >
                    <X size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Collapsible Optional Fields */}
        <details className="optional-collapse">
          <summary className="optional-summary">
            <span className="optional-summary-left">
              <ChevronDown size={15} className="optional-chevron" />
              <span>Opcionalno</span>
              <span className="optional-summary-hint">Tagovi, podtema, pomoć, ponuđeni odgovori, izvor</span>
            </span>
            {optionalCount > 0 && (
              <span className="quiet-tag">{optionalCount}</span>
            )}
          </summary>

          <div className="optional-body">
            {isEdit && isOwner && siblingGroups.length > 1 && (
              <div className="form-group">
                <label className="form-label" htmlFor="cm-group">Grupa</label>
                <select
                  id="cm-group"
                  className="form-select"
                  value={targetGroupId}
                  onChange={(e) => setTargetGroupId(Number(e.target.value))}
                >
                  {siblingGroups.map((g) => (
                    <option key={g.id} value={g.id}>{g.name}</option>
                  ))}
                </select>
              </div>
            )}

            <div className="form-group">
              <label className="form-label">Tagovi kartice (više odabira)</label>
              {availableTags.length > 0 && (
                <div className="tag-picker">
                  {availableTags.map((t) => {
                    const active = selectedTags.some((x) => x.toLowerCase() === t.toLowerCase());
                    const c = colorForKey(t, availableTags);
                    return (
                      <button
                        key={t}
                        type="button"
                        className={`tag-chip${active ? " active" : ""}`}
                        onClick={() => toggleTag(t)}
                      >
                        <span className={`dot color-${c}`} />
                        {t}
                      </button>
                    );
                  })}
                </div>
              )}
              <div className="tag-add-row">
                <input
                  className="form-input"
                  type="text"
                  placeholder="Novi tag (npr. Gljive, Virusi...)"
                  value={newTagInput}
                  onChange={(e) => setNewTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addNewTag();
                    }
                  }}
                  maxLength={40}
                  style={{ minBlockSize: "2.15rem", fontSize: "0.9rem" }}
                />
                <button type="button" className="btn" onClick={addNewTag}>
                  <Plus size={14} /> Dodaj tag
                </button>
              </div>
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="cm-subtopic">Podtema</label>
              <input
                id="cm-subtopic"
                className="form-input"
                list="cm-subtopic-list"
                placeholder="npr. Opća mikologija"
                value={subtopic}
                onChange={(e) => setSubtopic(e.target.value)}
                maxLength={120}
              />
              <datalist id="cm-subtopic-list">
                {existingSubtopics.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="cm-hint">Pomoć / Mnemonik (prikazuje se na klik)</label>
              <input
                id="cm-hint"
                className="form-input"
                placeholder="npr. Skraćenica ili asocijacija..."
                value={hint}
                onChange={(e) => setHint(e.target.value)}
                maxLength={400}
              />
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="cm-opts">Ponuđeni odgovori (jedan po redu)</label>
              <textarea
                id="cm-opts"
                className="form-textarea"
                rows={2}
                placeholder={"A) Prva opcija\nB) Druga opcija"}
                value={optionsText}
                onChange={(e) => setOptionsText(e.target.value)}
              />
            </div>

            <div className="form-group" style={{ marginBlockEnd: 0 }}>
              <label className="form-label" htmlFor="cm-src">Izvor</label>
              <input
                id="cm-src"
                className="form-input"
                placeholder="npr. Predavanje 3, str. 42"
                value={source}
                onChange={(e) => setSource(e.target.value)}
                maxLength={200}
              />
            </div>
          </div>
        </details>

        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose}>Otkaži</button>
          {!isEdit && (
            <button
              type="button"
              className="btn"
              disabled={saving || Boolean(uploadingSide)}
              onClick={() => saveCard(true)}
            >
              Sačuvaj i dodaj novu
            </button>
          )}
          <button type="submit" className="btn primary" disabled={saving || Boolean(uploadingSide)}>
            {saving ? "Čuvam..." : isEdit ? "Sačuvaj" : "Dodaj karticu"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
