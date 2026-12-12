import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ChevronRight,
  Copy,
  Download,
  Edit3,
  HelpCircle,
  MoreHorizontal,
  Plus,
  RotateCcw,
  Search,
  Share2,
  Shuffle,
  SlidersHorizontal,
  SunMoon,
  Trash2,
  Upload,
} from "lucide-react";
import RichText from "./RichText";
import { OcclusionImage } from "./OcclusionImage";
import ExamMode from "./ExamMode";
import CardModal from "./CardModal";
import { ConfirmModal, GroupModal, ImportModal, ShareModal, SubtopicModal } from "./Modals";
import {
  api,
  bsPlural,
  colorForKey,
  doesOptionMatchAnswer,
  formatExamCountdown,
  isCardDue,
  pct,
  predictIntervals,
  queueOfflineRating,
} from "../lib/api";

function getCardImages(card, side) {
  if (side === "q") {
    return card.question_images?.length ? card.question_images : card.question_image ? [card.question_image] : [];
  }
  return card.answer_images?.length ? card.answer_images : card.answer_image ? [card.answer_image] : [];
}

export default function StudyView({
  modeType, // "group" | "due" | "review"
  groupId,
  initialCardId,
  onNavigate,
  onToggleTheme,
  onZoom,
  onToast,
}) {
  const [data, setData] = useState(null);
  const [siblingGroups, setSiblingGroups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Study controls
  const [viewMode, setViewMode] = useState("single"); // single | list | exam
  const [tagFilter, setTagFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL"); // ALL | due | review | known | unmarked
  const [subtopicFilter, setSubtopicFilter] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [shuffledIds, setShuffledIds] = useState(null);
  const [reverseSides, setReverseSides] = useState(false);
  const [autoAdvance, setAutoAdvance] = useState(() => localStorage.getItem("fc_auto_adv") !== "0");

  // Active 1-po-1 session state
  const [sessionQueue, setSessionQueue] = useState([]); // array of card IDs (allows same-session re-queue!)
  const [requeuedIds, setRequeuedIds] = useState(() => new Set());
  const [curIdx, setCurIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [flippedListIds, setFlippedListIds] = useState(() => new Set());
  const [showHint, setShowHint] = useState(false);
  const [selectedOpt, setSelectedOpt] = useState({});

  // Swipe gesture state
  const [dragX, setDragX] = useState(0);
  const swipeRef = useRef({ active: false, startX: 0, startY: 0, locked: false, moved: false });

  // Undo stack
  const undoRef = useRef(null);

  // Menus & Modals
  const [menuOpen, setMenuOpen] = useState(false);
  const [cardModal, setCardModal] = useState({ open: false, card: null });
  const [editGroupOpen, setEditGroupOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [subtopicOpen, setSubtopicOpen] = useState(false);
  const [confirmState, setConfirmState] = useState(null);

  const menuRef = useRef(null);

  const loadData = useCallback(async () => {
    setError("");
    try {
      let res;
      if (modeType === "group") {
        res = await api(`/api/groups/${groupId}`);
        if (res.is_owner) {
          api("/api/groups")
            .then((g) => setSiblingGroups((g.groups || []).filter((x) => x.subject_id === res.subject_id)))
            .catch(() => {});
        } else {
          setSiblingGroups([]);
        }
      } else {
        const endpoint = modeType === "due" ? "/api/study/due" : "/api/study/review";
        const q = await api(endpoint);
        res = {
          id: 0,
          name: modeType === "due" ? "Za ponavljanje danas" : "Kartice označene za ponovi",
          subject_name: "Brzo ponavljanje",
          subject_id: null,
          is_owner: false,
          can_edit: false,
          tags: [],
          cards: q.cards || [],
        };
        setSiblingGroups([]);
      }
      setData(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [modeType, groupId]);

  useEffect(() => {
    setLoading(true);
    setTagFilter("ALL");
    setStatusFilter("ALL");
    setSubtopicFilter("ALL");
    setSearchQuery("");
    setShuffledIds(null);
    setViewMode("single");
    setRequeuedIds(new Set());
    loadData();
  }, [loadData]);

  // Close dropdown on outside click
  useEffect(() => {
    if (!menuOpen) return;
    const onDoc = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false);
    };
    document.addEventListener("pointerdown", onDoc);
    return () => document.removeEventListener("pointerdown", onDoc);
  }, [menuOpen]);

  const cards = data?.cards || [];
  const group = data;
  const isOwner = Boolean(group?.is_owner);
  const canEdit = Boolean(group?.can_edit || group?.is_owner);

  const cardById = useMemo(() => {
    const m = new Map();
    for (const c of cards) m.set(c.id, c);
    return m;
  }, [cards]);

  // All tags (group tags + any card tags)
  const allTags = useMemo(() => {
    const seen = new Map();
    for (const t of group?.tags || []) seen.set(t.toLowerCase(), t);
    for (const c of cards) {
      for (const t of c.tags || []) {
        if (!seen.has(t.toLowerCase())) seen.set(t.toLowerCase(), t);
      }
    }
    return Array.from(seen.values());
  }, [group, cards]);

  // Tag-filtered cards first (for status & subtopic counts)
  const tagFilteredCards = useMemo(() => {
    if (tagFilter === "ALL") return cards;
    const target = tagFilter.toLowerCase();
    return cards.filter((c) => (c.tags || []).some((t) => t.toLowerCase() === target));
  }, [cards, tagFilter]);

  const statusCounts = useMemo(() => {
    let due = 0, review = 0, known = 0, unmarked = 0;
    for (const c of tagFilteredCards) {
      if (isCardDue(c)) due++;
      if (c.status === "review") review++;
      else if (c.status === "known") known++;
      else unmarked++;
    }
    return { all: tagFilteredCards.length, due, review, known, unmarked };
  }, [tagFilteredCards]);

  const subtopics = useMemo(() => {
    const counts = new Map();
    for (const c of tagFilteredCards) {
      const s = c.subtopic || "Opće";
      counts.set(s, (counts.get(s) || 0) + 1);
    }
    return Array.from(counts.entries());
  }, [tagFilteredCards]);

  const allSubtopicNames = useMemo(() => {
    const set = new Set();
    for (const c of cards) set.add(c.subtopic || "Opće");
    return Array.from(set);
  }, [cards]);

  const filteredCards = useMemo(() => {
    let list = tagFilteredCards;
    if (statusFilter === "due") list = list.filter(isCardDue);
    else if (statusFilter !== "ALL") list = list.filter((c) => c.status === statusFilter);
    if (subtopicFilter !== "ALL") list = list.filter((c) => (c.subtopic || "Opće") === subtopicFilter);
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (c) =>
          (c.question || "").toLowerCase().includes(q) ||
          (c.answer || "").toLowerCase().includes(q) ||
          (c.subtopic || "").toLowerCase().includes(q) ||
          (c.source || "").toLowerCase().includes(q) ||
          (c.hint || "").toLowerCase().includes(q) ||
          (c.tags || []).some((t) => t.toLowerCase().includes(q))
      );
    }
    if (shuffledIds) {
      const rank = new Map(shuffledIds.map((id, idx) => [id, idx]));
      list = [...list].sort((a, b) => (rank.get(a.id) ?? 99999) - (rank.get(b.id) ?? 99999));
    }
    return list;
  }, [tagFilteredCards, statusFilter, subtopicFilter, searchQuery, shuffledIds]);

  // Rebuild sessionQueue whenever filter/shuffle/card-set membership changes
  const filteredKey = useMemo(() => filteredCards.map((c) => c.id).join(","), [filteredCards]);
  useEffect(() => {
    const ids = filteredCards.map((c) => c.id);
    setSessionQueue(ids);
    setRequeuedIds(new Set());
    if (initialCardId) {
      const found = ids.indexOf(Number(initialCardId));
      setCurIdx(found >= 0 ? found : 0);
    } else {
      setCurIdx(0);
    }
    setFlipped(false);
    setShowHint(false);
  }, [filteredKey, initialCardId]);

  const currentCardId = sessionQueue[curIdx];
  const currentCard = currentCardId ? cardById.get(currentCardId) : null;

  const goStep = useCallback(
    (delta) => {
      setCurIdx((idx) => {
        const next = Math.max(0, Math.min(sessionQueue.length - 1, idx + delta));
        return next;
      });
      setFlipped(false);
      setShowHint(false);
    },
    [sessionQueue.length]
  );

  const applyLocalCardUpdate = useCallback((updated) => {
    setData((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        cards: prev.cards.map((c) => (c.id === updated.id ? { ...c, ...updated } : c)),
      };
    });
  }, []);

  const undoLastRating = useCallback(async () => {
    const snap = undoRef.current;
    if (!snap) return;
    undoRef.current = null;
    try {
      const restored = await api(`/api/cards/${snap.cardId}/status`, {
        method: "PATCH",
        body: { restore: snap.prevProgress },
      });
      applyLocalCardUpdate(restored);
      setSessionQueue(snap.prevQueue);
      setCurIdx(snap.prevIdx);
      setFlipped(true);
      onToast?.("Ocjena poništena");
    } catch (err) {
      onToast?.(err.message, true);
    }
  }, [applyLocalCardUpdate, onToast]);

  const rateCard = useCallback(
    async (card, rating, fromSingleMode = true) => {
      if (!card) return;
      const prevProgress = {
        status: card.status,
        review_count: card.review_count || 0,
        streak: card.streak || 0,
        interval_days: card.interval_days || 0,
        ease: card.ease || 2.5,
        next_review_at: card.next_review_at || null,
        last_reviewed_at: card.last_reviewed_at || null,
      };
      const prevQueue = [...sessionQueue];
      const prevIdx = curIdx;

      undoRef.current = { cardId: card.id, prevProgress, prevQueue, prevIdx };

      // Optimistic local state + Anki-style same-session re-queue for "again"
      const nextStatus = rating === "again" ? "review" : "known";
      applyLocalCardUpdate({ id: card.id, status: nextStatus });

      if (fromSingleMode && viewMode === "single") {
        let nextQueue = sessionQueue;
        if (rating === "again") {
          // Insert card 3 steps ahead (or at end) so it returns in this same session
          const insertAt = Math.min(sessionQueue.length, curIdx + 4);
          nextQueue = [...sessionQueue.slice(0, insertAt), card.id, ...sessionQueue.slice(insertAt)];
          setSessionQueue(nextQueue);
          setRequeuedIds((prev) => new Set(prev).add(card.id));
        }
        if (autoAdvance && curIdx < nextQueue.length - 1) {
          setTimeout(() => {
            setCurIdx((i) => Math.min(nextQueue.length - 1, i + 1));
            setFlipped(false);
            setShowHint(false);
          }, 150);
        }
      }

      const labels = { again: "Ponovi (<10m)", hard: "Teško", good: "Dobro", easy: "Lako" };
      onToast?.(labels[rating] || "Sačuvano", false, {
        label: "Vrati nazad",
        onClick: undoLastRating,
      });

      try {
        const updated = await api(`/api/cards/${card.id}/status`, {
          method: "PATCH",
          body: { rating },
        });
        applyLocalCardUpdate(updated);
      } catch (err) {
        if (!err.status || !navigator.onLine) {
          queueOfflineRating(card.id, { rating });
          onToast?.("Sačuvano offline — sinhronizovat će se čim dođe mreža");
        } else {
          onToast?.(err.message, true);
        }
      }
    },
    [sessionQueue, curIdx, viewMode, autoAdvance, applyLocalCardUpdate, onToast, undoLastRating]
  );

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e) => {
      if (cardModal.open || editGroupOpen || shareOpen || importOpen || subtopicOpen || confirmState) return;
      const tag = e.target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (viewMode !== "single" || !currentCard) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        undoLastRating();
        return;
      }
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        setFlipped((v) => !v);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        goStep(1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        goStep(-1);
      } else if (e.key === "0" || e.key.toLowerCase() === "p") {
        e.preventDefault();
        rateCard(currentCard, "again", true);
      } else if (e.key === "1") {
        e.preventDefault();
        rateCard(currentCard, "hard", true);
      } else if (e.key === "2" || e.key.toLowerCase() === "z") {
        e.preventDefault();
        rateCard(currentCard, "good", true);
      } else if (e.key === "3" || e.key.toLowerCase() === "l") {
        e.preventDefault();
        rateCard(currentCard, "easy", true);
      } else if (e.key.toLowerCase() === "r") {
        e.preventDefault();
        setReverseSides((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    viewMode,
    currentCard,
    cardModal.open,
    editGroupOpen,
    shareOpen,
    importOpen,
    subtopicOpen,
    confirmState,
    goStep,
    rateCard,
    undoLastRating,
  ]);

  // Swipe handlers for 1-po-1 card
  const onPointerDown = (e) => {
    if (e.target.closest("button, a, input, svg, img, .cloze-blank, .occ-rect")) return;
    swipeRef.current = { active: true, startX: e.clientX, startY: e.clientY, locked: false, moved: false };
  };
  const onPointerMove = (e) => {
    const s = swipeRef.current;
    if (!s.active) return;
    const dx = e.clientX - s.startX;
    const dy = e.clientY - s.startY;
    if (!s.locked) {
      if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 10) {
        s.active = false;
        setDragX(0);
        return;
      }
      if (Math.abs(dx) > 12) s.locked = true;
    }
    if (s.locked) {
      s.moved = true;
      setDragX(Math.max(-160, Math.min(160, dx)));
    }
  };
  const onPointerUp = () => {
    const s = swipeRef.current;
    if (!s.active) return;
    s.active = false;
    if (dragX > 85 && currentCard) {
      rateCard(currentCard, "good", true);
    } else if (dragX < -85 && currentCard) {
      rateCard(currentCard, "again", true);
    }
    setDragX(0);
    setTimeout(() => {
      swipeRef.current.moved = false;
    }, 50);
  };

  const toggleShuffle = () => {
    if (shuffledIds) {
      setShuffledIds(null);
      onToast?.("Redoslijed vraćen");
    } else {
      const ids = cards.map((c) => c.id);
      for (let i = ids.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [ids[i], ids[j]] = [ids[j], ids[i]];
      }
      setShuffledIds(ids);
      onToast?.("Kartice izmiješane");
    }
  };

  const handleCloneGroup = async () => {
    try {
      const res = await api(`/api/groups/${group.id}/clone`, { method: "POST" });
      onToast?.("Grupa kopirana u tvoje predmete");
      onNavigate(`/groups/${res.id}`);
    } catch (err) {
      onToast?.(err.message, true);
    }
  };

  const handleDeleteCard = (card) => {
    setConfirmState({
      title: "Obriši karticu?",
      message: "Ova kartica će biti trajno obrisana.",
      confirmLabel: "Obriši",
      danger: true,
      onConfirm: async () => {
        await api(`/api/cards/${card.id}`, { method: "DELETE" });
        onToast?.("Kartica obrisana");
        await loadData();
      },
    });
  };

  const handleResetProgress = () => {
    setConfirmState({
      title: "Resetuj napredak?",
      message: "Sve oznake (Znam / Ponovi) za ovu grupu bit će vraćene na početak.",
      confirmLabel: "Resetuj",
      danger: true,
      onConfirm: async () => {
        await api(`/api/groups/${group.id}/reset-progress`, { method: "POST" });
        onToast?.("Napredak resetovan");
        await loadData();
      },
    });
  };

  const renderCardFace = (card, isSingle, isFlippedNow, toggleFlip) => {
    const qImgs = getCardImages(card, "q");
    const aImgs = getCardImages(card, "a");
    const frontText = reverseSides ? card.answer : card.question;
    const backText = reverseSides ? card.question : card.answer;
    const frontImgs = reverseSides ? aImgs : qImgs;
    const backImgs = reverseSides ? qImgs : aImgs;
    const frontOcclusions = reverseSides ? [] : card.occlusions || [];
    const intervals = predictIntervals(card);
    const chosenOpt = selectedOpt[card.id];

    return (
      <article
        className={`flashcard${isSingle ? " study-single" : ""}${isFlippedNow ? " is-flipped" : ""}`}
        style={
          isSingle && dragX !== 0
            ? { transform: `translateX(${dragX}px) rotate(${dragX * 0.03}deg)`, transition: "none" }
            : undefined
        }
        onClick={() => {
          if (swipeRef.current.moved) return;
          toggleFlip();
        }}
      >
        <div className="card-header">
          <div className="card-meta">
            <span>{card.subtopic || "Opće"}</span>
            {(card.tags || []).map((t) => (
              <span className="card-tag-pill" key={t}>
                <span className={`dot color-${colorForKey(t, allTags)}`} />
                {t}
              </span>
            ))}
            {card.status === "known" && <span className="card-status-dot known">· Znam</span>}
            {card.status === "review" && <span className="card-status-dot review">· Ponovi</span>}
            {isSingle && requeuedIds.has(card.id) && (
              <span className="quiet-tag warn">Ponovno u sesiji</span>
            )}
          </div>
          <div className="card-actions" onClick={(e) => e.stopPropagation()}>
            {canEdit && modeType === "group" && (
              <>
                <button
                  type="button"
                  className="btn-icon ghost"
                  onClick={() => setCardModal({ open: true, card })}
                  title="Uredi karticu"
                  aria-label="Uredi karticu"
                >
                  <Edit3 size={14} />
                </button>
                <button
                  type="button"
                  className="btn-icon ghost danger"
                  onClick={() => handleDeleteCard(card)}
                  title="Obriši karticu"
                  aria-label="Obriši karticu"
                >
                  <Trash2 size={14} />
                </button>
              </>
            )}
          </div>
        </div>

        <div className="card-face">
          <div className="face-label">{reverseSides ? "Odgovor (obrnuto)" : "Pitanje"}</div>
          {frontText && (
            <RichText
              text={frontText}
              clozeMode={isFlippedNow ? "reveal" : "hide"}
              className="is-question"
            />
          )}
          {frontImgs.length > 0 && (
            <div className="images-stack">
              {frontImgs.map((url, idx) => (
                <OcclusionImage
                  key={`${url}-${idx}`}
                  src={url}
                  occlusions={idx === 0 ? frontOcclusions : []}
                  flipped={isFlippedNow}
                  onZoom={onZoom}
                />
              ))}
            </div>
          )}

          {!reverseSides && card.options?.length > 0 && (
            <ul className="options-list" onClick={(e) => e.stopPropagation()}>
              {card.options.map((opt, oi) => {
                let cls = "option-btn";
                if (chosenOpt === opt) {
                  if (isFlippedNow) {
                    const match = doesOptionMatchAnswer(opt, card.answer);
                    cls += match === true ? " selected-correct" : match === false ? " selected-wrong" : " selected-neutral";
                  } else {
                    cls += " selected-neutral";
                  }
                } else if (isFlippedNow && doesOptionMatchAnswer(opt, card.answer) === true) {
                  cls += " selected-correct";
                }
                return (
                  <li key={oi}>
                    <button
                      type="button"
                      className={cls}
                      onClick={() => setSelectedOpt((p) => ({ ...p, [card.id]: opt }))}
                    >
                      {opt}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {card.hint && !isFlippedNow && (
            <div className="hint-box" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                className="btn ghost"
                style={{ fontSize: "0.78rem", padding: "0.2rem 0.5rem" }}
                onClick={() => setShowHint((v) => !v)}
              >
                <HelpCircle size={13} /> {showHint ? "Sakrij pomoć" : "Prikaži pomoć"}
              </button>
              {showHint && <div className="hint-reveal">{card.hint}</div>}
            </div>
          )}
        </div>

        {!isFlippedNow ? (
          <div className="tap-hint">
            Dodirni karticu ili pritisni Space za odgovor
            {isSingle ? " · prevuci desno (Dobro) ili lijevo (Ponovi)" : ""}
          </div>
        ) : (
          <div className="card-answer" onClick={(e) => e.stopPropagation()}>
            <div className="face-label">{reverseSides ? "Pitanje" : "Odgovor"}</div>
            {backText && <RichText text={backText} clozeMode="reveal" />}
            {backImgs.length > 0 && (
              <div className="images-stack">
                {backImgs.map((url, idx) => (
                  <img
                    key={`${url}-${idx}`}
                    src={url}
                    alt="Slika odgovora"
                    className="card-image"
                    loading="lazy"
                    onClick={() => onZoom?.(url)}
                  />
                ))}
              </div>
            )}
            {card.hint && (
              <div className="hint-reveal" style={{ marginBlockStart: "0.65rem" }}>
                <strong>Pomoć:</strong> {card.hint}
              </div>
            )}
            {card.source && <div className="source-tag">Izvor: {card.source}</div>}

            <div className="mark-row-4">
              <button
                type="button"
                className={`mark-btn again${card.status === "review" ? " selected" : ""}`}
                onClick={() => rateCard(card, "again", isSingle)}
              >
                <span>Ponovi</span>
                <span className="mark-btn-sub">{intervals.again}</span>
              </button>
              <button
                type="button"
                className="mark-btn hard"
                onClick={() => rateCard(card, "hard", isSingle)}
              >
                <span>Teško</span>
                <span className="mark-btn-sub">{intervals.hard}</span>
              </button>
              <button
                type="button"
                className={`mark-btn good${card.status === "known" ? " selected" : ""}`}
                onClick={() => rateCard(card, "good", isSingle)}
              >
                <span>Dobro</span>
                <span className="mark-btn-sub">{intervals.good}</span>
              </button>
              <button
                type="button"
                className="mark-btn easy"
                onClick={() => rateCard(card, "easy", isSingle)}
              >
                <span>Lako</span>
                <span className="mark-btn-sub">{intervals.easy}</span>
              </button>
            </div>
          </div>
        )}
      </article>
    );
  };

  if (loading) {
    return <div className="boot-loader">Učitavam kartice...</div>;
  }

  if (error || !group) {
    return (
      <div className="container">
        <div className="empty-state">
          <h3>Greška pri učitavanju</h3>
          <p>{error || "Grupa nije pronađena."}</p>
          <button type="button" className="btn primary" onClick={() => onNavigate("/")}>
            Nazad na početnu
          </button>
        </div>
      </div>
    );
  }

  const knownCount = cards.filter((c) => c.status === "known").length;
  const progressPct = pct(knownCount, cards.length);
  const examCountdown = formatExamCountdown(group.exam_date);

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="topbar-left">
            <button
              type="button"
              className="btn-icon ghost"
              onClick={() =>
                onNavigate(group.subject_id ? `/subjects/${group.subject_id}` : "/")
              }
              aria-label="Nazad"
            >
              <ArrowLeft size={16} />
            </button>
            {group.subject_name && (
              <>
                <button
                  type="button"
                  className="topbar-crumb"
                  onClick={() =>
                    onNavigate(group.subject_id ? `/subjects/${group.subject_id}` : "/")
                  }
                >
                  {group.subject_name}
                </button>
                <span className="topbar-sep">/</span>
              </>
            )}
            <h1 className="topbar-title">{group.name}</h1>
          </div>

          <div className="topbar-actions">
            <div className="mode-switch" role="tablist" aria-label="Način prikaza">
              <button
                type="button"
                className={`mode-btn${viewMode === "single" ? " active" : ""}`}
                onClick={() => setViewMode("single")}
              >
                1-po-1
              </button>
              <button
                type="button"
                className={`mode-btn${viewMode === "list" ? " active" : ""}`}
                onClick={() => setViewMode("list")}
              >
                Lista
              </button>
              <button
                type="button"
                className={`mode-btn${viewMode === "exam" ? " active" : ""}`}
                onClick={() => setViewMode("exam")}
              >
                Test
              </button>
            </div>

            {modeType === "group" && canEdit && (
              <button
                type="button"
                className="btn primary"
                onClick={() => setCardModal({ open: true, card: null })}
              >
                <Plus size={14} /> Kartica
              </button>
            )}

            {modeType === "group" && !isOwner && (
              <button type="button" className="btn" onClick={handleCloneGroup} title="Kopiraj u svoje predmete">
                <Copy size={14} /> Kopiraj
              </button>
            )}

            <div className="menu-wrap" ref={menuRef}>
              <button
                type="button"
                className="btn-icon ghost"
                onClick={() => setMenuOpen((o) => !o)}
                aria-label="Opcije grupe"
              >
                <MoreHorizontal size={17} />
              </button>
              {menuOpen && (
                <div className="dropdown-menu">
                  <button
                    type="button"
                    className="dropdown-item"
                    onClick={() => {
                      toggleShuffle();
                      setMenuOpen(false);
                    }}
                  >
                    <span className="dropdown-item-left"><Shuffle size={14} /> Izmiješaj redoslijed</span>
                    <span className="dropdown-state">{shuffledIds ? "Da" : "Ne"}</span>
                  </button>
                  <button
                    type="button"
                    className="dropdown-item"
                    onClick={() => {
                      setReverseSides((v) => !v);
                      setMenuOpen(false);
                    }}
                  >
                    <span className="dropdown-item-left"><RotateCcw size={14} /> Obrni strane</span>
                    <span className="dropdown-state">{reverseSides ? "Da" : "Ne"}</span>
                  </button>
                  <button
                    type="button"
                    className="dropdown-item"
                    onClick={() => {
                      const next = !autoAdvance;
                      setAutoAdvance(next);
                      localStorage.setItem("fc_auto_adv", next ? "1" : "0");
                      setMenuOpen(false);
                    }}
                  >
                    <span className="dropdown-item-left"><ChevronRight size={14} /> Auto-sljedeća</span>
                    <span className="dropdown-state">{autoAdvance ? "Da" : "Ne"}</span>
                  </button>
                  <button
                    type="button"
                    className="dropdown-item"
                    onClick={() => {
                      onToggleTheme?.();
                      setMenuOpen(false);
                    }}
                  >
                    <span className="dropdown-item-left"><SunMoon size={14} /> Promijeni temu</span>
                  </button>

                  {modeType === "group" && (
                    <>
                      <div className="dropdown-sep" />
                      {canEdit && (
                        <>
                          <button
                            type="button"
                            className="dropdown-item"
                            onClick={() => {
                              setImportOpen(true);
                              setMenuOpen(false);
                            }}
                          >
                            <span className="dropdown-item-left"><Upload size={14} /> Uvezi (Tekst / JSON / Anki)</span>
                          </button>
                          <button
                            type="button"
                            className="dropdown-item"
                            onClick={() => {
                              setSubtopicOpen(true);
                              setMenuOpen(false);
                            }}
                          >
                            <span className="dropdown-item-left"><SlidersHorizontal size={14} /> Preimenuj podteme</span>
                          </button>
                        </>
                      )}
                      {isOwner && (
                        <>
                          <button
                            type="button"
                            className="dropdown-item"
                            onClick={() => {
                              setShareOpen(true);
                              setMenuOpen(false);
                            }}
                          >
                            <span className="dropdown-item-left"><Share2 size={14} /> Dijeljenje i saradnja</span>
                            <span className="dropdown-state">{group.is_public ? "Javno" : "Privatno"}</span>
                          </button>
                          <button
                            type="button"
                            className="dropdown-item"
                            onClick={() => {
                              setEditGroupOpen(true);
                              setMenuOpen(false);
                            }}
                          >
                            <span className="dropdown-item-left"><Edit3 size={14} /> Uredi grupu i tagove</span>
                          </button>
                        </>
                      )}
                      <div className="dropdown-sep" />
                      <a
                        className="dropdown-item"
                        style={{ textDecoration: "none" }}
                        href={`/api/groups/${group.id}/export?format=json`}
                        onClick={() => setMenuOpen(false)}
                      >
                        <span className="dropdown-item-left"><Download size={14} /> Izvezi JSON (sa slikama)</span>
                      </a>
                      <a
                        className="dropdown-item"
                        style={{ textDecoration: "none" }}
                        href={`/api/groups/${group.id}/export?format=html`}
                        onClick={() => setMenuOpen(false)}
                      >
                        <span className="dropdown-item-left"><Download size={14} /> Izvezi HTML</span>
                      </a>
                      <div className="dropdown-sep" />
                      <button
                        type="button"
                        className="dropdown-item danger"
                        onClick={() => {
                          setMenuOpen(false);
                          handleResetProgress();
                        }}
                      >
                        <span className="dropdown-item-left"><RotateCcw size={14} /> Resetuj moj napredak</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
        <div className="topbar-progress" aria-hidden="true">
          <div className="topbar-progress-fill" style={{ inlineSize: `${progressPct}%` }} />
        </div>
      </header>

      <main className="container study-container">
        {/* Collaborative / Exam info strip */}
        {(examCountdown || (!isOwner && group.owner_username)) && (
          <div className="study-status-line" style={{ marginBlockEnd: "0.6rem" }}>
            <span>
              {!isOwner && group.owner_username
                ? `Podijelio/la: ${group.owner_username}${canEdit ? " · Saradnja (možeš uređivati)" : ""}`
                : ""}
            </span>
            {examCountdown && <span className="quiet-tag focus">{examCountdown}</span>}
          </div>
        )}

        {/* Tag Filter Strip */}
        {allTags.length > 0 && (
          <div className="tag-filter-strip" aria-label="Filtriraj po tagu">
            <button
              type="button"
              className={`tag-chip${tagFilter === "ALL" ? " active" : ""}`}
              onClick={() => {
                setTagFilter("ALL");
                setSubtopicFilter("ALL");
              }}
            >
              Svi tagovi ({cards.length})
            </button>
            {allTags.map((t) => {
              const count = cards.filter((c) => (c.tags || []).some((x) => x.toLowerCase() === t.toLowerCase())).length;
              return (
                <button
                  key={t}
                  type="button"
                  className={`tag-chip${tagFilter.toLowerCase() === t.toLowerCase() ? " active" : ""}`}
                  onClick={() => {
                    setTagFilter(t);
                    setSubtopicFilter("ALL");
                  }}
                >
                  <span className={`dot color-${colorForKey(t, allTags)}`} />
                  {t} ({count})
                </button>
              );
            })}
          </div>
        )}

        {/* Status Underline Tabs */}
        <div className="filter-bar">
          <div className="filter-tabs" role="tablist">
            {[
              ["ALL", `Sve (${statusCounts.all})`],
              ["due", `Danas (${statusCounts.due})`],
              ["review", `Ponovi (${statusCounts.review})`],
              ["known", `Znam (${statusCounts.known})`],
              ["unmarked", `Novo (${statusCounts.unmarked})`],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`filter-tab${statusFilter === key ? " active" : ""}`}
                onClick={() => setStatusFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Dynamic Subtopic Strip */}
        {subtopics.length > 1 && (
          <div className="subtopic-strip">
            <button
              type="button"
              className={`subtab${subtopicFilter === "ALL" ? " active" : ""}`}
              onClick={() => setSubtopicFilter("ALL")}
            >
              Sve podteme
            </button>
            {subtopics.map(([sub, count]) => (
              <button
                key={sub}
                type="button"
                className={`subtab${subtopicFilter === sub ? " active" : ""}`}
                onClick={() => setSubtopicFilter(sub)}
              >
                {sub} ({count})
              </button>
            ))}
          </div>
        )}

        {/* Local Search */}
        {cards.length > 5 && viewMode !== "exam" && (
          <div className="study-search-row">
            <div className="search-field">
              <span className="search-icon"><Search size={14} /></span>
              <input
                type="search"
                className="search-input"
                placeholder="Pretraži kartice u ovoj grupi..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
          </div>
        )}

        {/* Main Content Area by Mode */}
        {viewMode === "exam" ? (
          <ExamMode
            cards={filteredCards}
            onZoom={onZoom}
            onCardsUpdated={loadData}
            onToast={onToast}
          />
        ) : !filteredCards.length ? (
          <div className="empty-state">
            <h3>{cards.length ? "Nema kartica za ovaj filter" : "Ova grupa još nema kartica"}</h3>
            <p>
              {cards.length
                ? "Pokušaj promijeniti tag, status ili pojam pretrage."
                : "Dodaj prvu karticu ili uvezi postojeće kartice iz teksta, JSON-a ili Anki .apkg fajla."}
            </p>
            {modeType === "group" && canEdit && !cards.length && (
              <div style={{ display: "flex", gap: "0.5rem", justifyContent: "center", flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => setCardModal({ open: true, card: null })}
                >
                  <Plus size={14} /> Nova kartica
                </button>
                <button type="button" className="btn" onClick={() => setImportOpen(true)}>
                  <Upload size={14} /> Uvezi kartice
                </button>
              </div>
            )}
          </div>
        ) : viewMode === "single" ? (
          <>
            <div className="study-status-line">
              <span>
                Kartica {Math.min(curIdx + 1, sessionQueue.length)} / {sessionQueue.length}
              </span>
              <span>
                Savladano {knownCount}/{cards.length} ({progressPct}%)
              </span>
            </div>

            {currentCard && (
              <div
                className="swipe-stage"
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
              >
                {dragX > 40 && <div className="swipe-indicator good">Dobro →</div>}
                {dragX < -40 && <div className="swipe-indicator again">← Ponovi</div>}
                {renderCardFace(currentCard, true, flipped, () => setFlipped((v) => !v))}
              </div>
            )}

            <div className="study-nav">
              <button
                type="button"
                className="nav-btn"
                disabled={curIdx <= 0}
                onClick={() => goStep(-1)}
              >
                ← Prethodna
              </button>
              <button
                type="button"
                className="nav-btn primary"
                onClick={() => setFlipped((v) => !v)}
              >
                {flipped ? "Sakrij odgovor" : "Prikaži odgovor"}
              </button>
              <button
                type="button"
                className="nav-btn"
                disabled={curIdx >= sessionQueue.length - 1}
                onClick={() => goStep(1)}
              >
                Sljedeća →
              </button>
            </div>
          </>
        ) : (
          <div className="cards-list">
            {(() => {
              const grouped = new Map();
              for (const c of filteredCards) {
                const sub = c.subtopic || "Opće";
                if (!grouped.has(sub)) grouped.set(sub, []);
                grouped.get(sub).push(c);
              }
              return Array.from(grouped.entries()).map(([sub, list]) => (
                <div key={sub}>
                  <div className="group-heading">
                    <span className="group-heading-left">{sub}</span>
                    <span className="group-heading-right">
                      {bsPlural(list.length, "kartica", "kartice", "kartica")}
                    </span>
                  </div>
                  <div className="cards-list">
                    {list.map((c) => {
                      const isOpen = flippedListIds.has(c.id);
                      return (
                        <div key={c.id}>
                          {renderCardFace(c, false, isOpen, () =>
                            setFlippedListIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(c.id)) next.delete(c.id);
                              else next.add(c.id);
                              return next;
                            })
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ));
            })()}
          </div>
        )}
      </main>

      {/* Modals */}
      {modeType === "group" && (
        <>
          <CardModal
            open={cardModal.open}
            onClose={() => setCardModal({ open: false, card: null })}
            groupId={group.id}
            card={cardModal.card}
            groupTags={allTags}
            existingSubtopics={allSubtopicNames}
            siblingGroups={siblingGroups}
            isOwner={isOwner}
            defaultSubtopic={subtopicFilter !== "ALL" ? subtopicFilter : ""}
            defaultTags={tagFilter !== "ALL" ? [tagFilter] : []}
            onSaved={() => loadData()}
            onToast={onToast}
          />
          <GroupModal
            open={editGroupOpen}
            onClose={() => setEditGroupOpen(false)}
            subjectId={group.subject_id}
            group={group}
            onSaved={() => loadData()}
            onToast={onToast}
          />
          <ShareModal
            open={shareOpen}
            onClose={() => setShareOpen(false)}
            type="group"
            item={group}
            onSaved={() => loadData()}
            onToast={onToast}
          />
          <ImportModal
            open={importOpen}
            onClose={() => setImportOpen(false)}
            groupId={group.id}
            onImported={() => loadData()}
            onToast={onToast}
          />
          <SubtopicModal
            open={subtopicOpen}
            onClose={() => setSubtopicOpen(false)}
            groupId={group.id}
            subtopics={allSubtopicNames}
            onSaved={() => loadData()}
            onToast={onToast}
          />
        </>
      )}

      <ConfirmModal
        open={Boolean(confirmState)}
        title={confirmState?.title}
        message={confirmState?.message}
        confirmLabel={confirmState?.confirmLabel}
        danger={confirmState?.danger}
        onConfirm={confirmState?.onConfirm}
        onClose={() => setConfirmState(null)}
      />
    </>
  );
}
