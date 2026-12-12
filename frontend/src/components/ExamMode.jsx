import { useEffect, useMemo, useState } from "react";
import { Check, Clock, RotateCcw, X } from "lucide-react";
import RichText from "./RichText";
import { OcclusionImage } from "./OcclusionImage";
import { api, bsPlural, doesOptionMatchAnswer } from "../lib/api";

function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function buildQuestionChoices(card, allCards) {
  if (card.options && card.options.length >= 2) {
    return { mode: "options", choices: card.options };
  }
  const ansText = (card.answer || "").trim();
  if (!ansText || ansText.length > 260) {
    return { mode: "self", choices: [] };
  }
  // Prefer distractors from same subtopic, then rest of group
  const sameSub = allCards.filter(
    (c) => c.id !== card.id && c.subtopic === card.subtopic && (c.answer || "").trim() && (c.answer || "").trim() !== ansText && (c.answer || "").trim().length <= 260
  );
  const others = allCards.filter(
    (c) => c.id !== card.id && c.subtopic !== card.subtopic && (c.answer || "").trim() && (c.answer || "").trim() !== ansText && (c.answer || "").trim().length <= 260
  );
  const seen = new Set([ansText.toLowerCase()]);
  const distractors = [];
  for (const c of [...shuffleArray(sameSub), ...shuffleArray(others)]) {
    const t = c.answer.trim();
    if (!seen.has(t.toLowerCase())) {
      seen.add(t.toLowerCase());
      distractors.push(t);
      if (distractors.length === 3) break;
    }
  }
  if (distractors.length < 3) {
    return { mode: "self", choices: [] };
  }
  return { mode: "auto", choices: shuffleArray([ansText, ...distractors]) };
}

export default function ExamMode({ cards, onZoom, onCardsUpdated, onToast }) {
  const [phase, setPhase] = useState("setup"); // setup | active | summary
  const [count, setCount] = useState(Math.min(20, cards.length || 10));
  const [useTimer, setUseTimer] = useState(true);

  const [queue, setQueue] = useState([]);
  const [idx, setIdx] = useState(0);
  const [results, setResults] = useState([]); // { card, correct }
  const [picked, setPicked] = useState(null);
  const [revealedSelf, setRevealedSelf] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [markingWrong, setMarkingWrong] = useState(false);

  useEffect(() => {
    if (phase !== "active") return;
    const t = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [phase]);

  const current = queue[idx] || null;
  const choiceData = useMemo(
    () => (current ? buildQuestionChoices(current, cards) : { mode: "self", choices: [] }),
    [current, cards]
  );

  const startExam = () => {
    const n = Math.min(count, cards.length);
    const selected = shuffleArray(cards).slice(0, n);
    setQueue(selected);
    setIdx(0);
    setResults([]);
    setPicked(null);
    setRevealedSelf(false);
    setElapsedSec(0);
    setPhase("active");
  };

  const recordAnswer = (isCorrect) => {
    const nextResults = [...results, { card: current, correct: isCorrect }];
    setResults(nextResults);
    if (idx + 1 >= queue.length) {
      setPhase("summary");
    } else {
      setIdx((i) => i + 1);
      setPicked(null);
      setRevealedSelf(false);
    }
  };

  const handleOptionPick = (opt) => {
    if (picked !== null) return;
    setPicked(opt);
  };

  const isPickedCorrect = (opt) => {
    if (!current) return false;
    if (choiceData.mode === "auto") {
      return opt.trim() === (current.answer || "").trim();
    }
    return doesOptionMatchAnswer(opt, current.answer) === true;
  };

  const markWrongForReview = async () => {
    const wrongCards = results.filter((r) => !r.correct).map((r) => r.card);
    if (!wrongCards.length) return;
    setMarkingWrong(true);
    try {
      for (const c of wrongCards) {
        await api(`/api/cards/${c.id}/status`, { method: "PATCH", body: { rating: "again" } });
      }
      onToast?.(`Označeno ${bsPlural(wrongCards.length, "kartica", "kartice", "kartica")} za ponavljanje`);
      onCardsUpdated?.();
    } catch (err) {
      onToast?.(err.message, true);
    } finally {
      setMarkingWrong(false);
    }
  };

  const formatTime = (sec) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  };

  if (!cards.length) {
    return (
      <div className="empty-state">
        <h3>Nema kartica za test</h3>
        <p>Promijeni aktivne filtere ili dodaj kartice u ovu grupu.</p>
      </div>
    );
  }

  if (phase === "setup") {
    const presets = Array.from(new Set([10, 20, 40, cards.length].filter((n) => n <= cards.length))).sort((a, b) => a - b);
    return (
      <div className="exam-box">
        <h2 style={{ margin: "0 0 0.35rem", fontSize: "1.12rem" }}>Simulacija ispita</h2>
        <p style={{ margin: "0 0 1.1rem", fontSize: "0.86rem", color: "var(--text-muted)" }}>
          Testira trenutno filtrirane kartice ({bsPlural(cards.length, "kartica", "kartice", "kartica")}). Automatski generiše 4 ponuđena odgovora gdje je moguće, a na kraju prikazuje analizu slabih podtema.
        </p>

        <div className="form-group">
          <label className="form-label">Broj pitanja</label>
          <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
            {presets.map((n) => (
              <button
                key={n}
                type="button"
                className={`btn${count === n ? " primary" : ""}`}
                onClick={() => setCount(n)}
              >
                {n === cards.length ? `Sve (${n})` : n}
              </button>
            ))}
          </div>
        </div>

        <div className="form-group">
          <label className="toggle-row">
            <span style={{ fontSize: "0.86rem" }}>Prikaži štopericu tokom testa</span>
            <input type="checkbox" checked={useTimer} onChange={(e) => setUseTimer(e.target.checked)} />
          </label>
        </div>

        <button type="button" className="btn primary lg btn-full" onClick={startExam}>
          Pokreni test ({Math.min(count, cards.length)} pitanja)
        </button>
      </div>
    );
  }

  if (phase === "summary") {
    const total = results.length;
    const correctCount = results.filter((r) => r.correct).length;
    const scorePct = total ? Math.round((correctCount / total) * 100) : 0;
    const wrongCount = total - correctCount;

    const bySub = new Map();
    for (const r of results) {
      const sub = r.card.subtopic || "Opće";
      const cur = bySub.get(sub) || { sub, total: 0, correct: 0 };
      cur.total++;
      if (r.correct) cur.correct++;
      bySub.set(sub, cur);
    }
    const breakdown = Array.from(bySub.values()).sort(
      (a, b) => a.correct / a.total - b.correct / b.total
    );

    return (
      <div className="exam-box">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "1rem", flexWrap: "wrap" }}>
          <div>
            <div className="face-label">Rezultat testa</div>
            <div className="exam-score-big">{scorePct}%</div>
            <div style={{ fontSize: "0.86rem", color: "var(--text-muted)" }}>
              Tačno {correctCount} / {total} · Vrijeme {formatTime(elapsedSec)}
            </div>
          </div>
          <button type="button" className="btn" onClick={() => setPhase("setup")}>
            <RotateCcw size={14} /> Novi test
          </button>
        </div>

        <div className="section-label">Učinak po podtemama (od najslabije)</div>
        <div className="list-surface" style={{ marginBlockEnd: "1rem" }}>
          {breakdown.map((b) => {
            const p = Math.round((b.correct / b.total) * 100);
            return (
              <div className="list-row" key={b.sub} style={{ cursor: "default" }}>
                <div className="list-row-text">
                  <div className="list-row-title">{b.sub}</div>
                  <div className="list-row-sub">
                    {b.correct} / {b.total} tačno
                  </div>
                </div>
                <div className="row-progress">
                  <span className={`quiet-tag ${p < 60 ? "warn" : p === 100 ? "success" : ""}`}>{p}%</span>
                </div>
              </div>
            );
          })}
        </div>

        {wrongCount > 0 && (
          <button
            type="button"
            className="btn primary lg btn-full"
            disabled={markingWrong}
            onClick={markWrongForReview}
          >
            {markingWrong
              ? "Označavam..."
              : `Označi pogrešne (${wrongCount}) za ponavljanje`}
          </button>
        )}
      </div>
    );
  }

  // Active question
  const qImgs = current.question_images?.length ? current.question_images : current.question_image ? [current.question_image] : [];
  const aImgs = current.answer_images?.length ? current.answer_images : current.answer_image ? [current.answer_image] : [];

  return (
    <div className="exam-box">
      <div className="study-status-line" style={{ marginBlockEnd: "0.85rem" }}>
        <span>
          Pitanje {idx + 1} / {queue.length} · {current.subtopic}
        </span>
        {useTimer && (
          <span style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem" }}>
            <Clock size={13} /> {formatTime(elapsedSec)}
          </span>
        )}
      </div>

      {current.question && (
        <RichText
          text={current.question}
          clozeMode={picked !== null || revealedSelf ? "reveal" : "hide"}
          className="is-question"
        />
      )}

      {qImgs.length > 0 && (
        <div className="images-stack">
          {qImgs.map((url, i) => (
            <OcclusionImage
              key={`${url}-${i}`}
              src={url}
              occlusions={i === 0 ? current.occlusions : []}
              flipped={picked !== null || revealedSelf}
              onZoom={onZoom}
            />
          ))}
        </div>
      )}

      {choiceData.mode !== "self" ? (
        <>
          <ul className="options-list">
            {choiceData.choices.map((opt, oi) => {
              let cls = "option-btn";
              if (picked !== null) {
                if (isPickedCorrect(opt)) cls += " selected-correct";
                else if (picked === opt) cls += " selected-wrong";
              }
              return (
                <li key={oi}>
                  <button type="button" className={cls} onClick={() => handleOptionPick(opt)}>
                    {opt}
                  </button>
                </li>
              );
            })}
          </ul>

          {picked !== null && (
            <div style={{ marginBlockStart: "1rem" }}>
              <button
                type="button"
                className="btn primary lg btn-full"
                onClick={() => recordAnswer(isPickedCorrect(picked))}
              >
                {idx + 1 >= queue.length ? "Završi test" : "Sljedeće pitanje"}
              </button>
            </div>
          )}
        </>
      ) : (
        <div style={{ marginBlockStart: "1rem" }}>
          {!revealedSelf ? (
            <button type="button" className="btn primary lg btn-full" onClick={() => setRevealedSelf(true)}>
              Prikaži odgovor
            </button>
          ) : (
            <>
              <div className="card-answer" style={{ borderRadius: "var(--r-md)", border: "1px solid var(--border)", marginBlockEnd: "0.85rem" }}>
                <div className="face-label">Tačan odgovor</div>
                {current.answer && <RichText text={current.answer} clozeMode="reveal" />}
                {aImgs.length > 0 && (
                  <div className="images-stack">
                    {aImgs.map((u, i) => (
                      <img key={i} src={u} alt="Slika odgovora" className="card-image" onClick={() => onZoom?.(u)} />
                    ))}
                  </div>
                )}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem" }}>
                <button type="button" className="btn lg danger" onClick={() => recordAnswer(false)}>
                  <X size={15} /> Pogriješio/la
                </button>
                <button type="button" className="btn lg primary" onClick={() => recordAnswer(true)}>
                  <Check size={15} /> Tačno
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
