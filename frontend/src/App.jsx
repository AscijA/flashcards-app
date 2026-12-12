import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  BookOpen,
  Copy,
  Edit3,
  KeyRound,
  LogOut,
  MoreHorizontal,
  Plus,
  Search,
  Share2,
  SunMoon,
  Trash2,
  User,
} from "lucide-react";
import StudyView from "./components/StudyView";
import {
  ChangePasswordModal,
  ConfirmModal,
  GroupModal,
  LightboxModal,
  ShareModal,
  SubjectModal,
  UserGuideModal,
} from "./components/Modals";
import {
  api,
  bsPlural,
  flushOfflineRatings,
  formatExamCountdown,
  pct,
} from "./lib/api";

function parseRoute(pathname, search) {
  const clean = pathname.replace(/\/+$/, "") || "/";
  const params = new URLSearchParams(search || "");
  if (clean === "/login") return { view: "login" };
  if (clean === "/due") return { view: "due" };
  if (clean === "/review") return { view: "review" };
  let m = clean.match(/^\/subjects\/(\d+)$/);
  if (m) return { view: "subject", id: Number(m[1]) };
  m = clean.match(/^\/groups\/(\d+)$/);
  if (m) return { view: "group", id: Number(m[1]), cardId: params.get("card") ? Number(params.get("card")) : null };
  return { view: "dashboard" };
}

function getEffectiveTheme() {
  const saved = localStorage.getItem("fc_theme");
  if (saved === "dark" || saved === "light") return saved;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function applyThemeMeta(pref) {
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (!meta) return;
  meta.content = pref === "dark" || pref === "light" ? pref : "light dark";
}

export default function App() {
  const [user, setUser] = useState(null);
  const [allowReg, setAllowReg] = useState(false);
  const [authChecked, setAuthChecked] = useState(false);

  const [route, setRoute] = useState(() => parseRoute(window.location.pathname, window.location.search));
  const [online, setOnline] = useState(() => navigator.onLine);

  // Global overlays
  const [lightboxSrc, setLightboxSrc] = useState(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const [toasts, setToasts] = useState([]);

  const addToast = useCallback((text, isError = false, action = null) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-2), { id, text, isError, action }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, action ? 5000 : 2800);
  }, []);

  const navigate = useCallback((url, replace = false) => {
    if (replace) window.history.replaceState({}, "", url);
    else window.history.pushState({}, "", url);
    setRoute(parseRoute(window.location.pathname, window.location.search));
    window.scrollTo({ top: 0, behavior: "instant" });
  }, []);

  // Browser back/forward
  useEffect(() => {
    const onPop = () => setRoute(parseRoute(window.location.pathname, window.location.search));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // Cross-tab theme sync
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key === "fc_theme") applyThemeMeta(e.newValue);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const toggleTheme = useCallback(() => {
    const current = getEffectiveTheme();
    const next = current === "dark" ? "light" : "dark";
    const systemDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const matchesSystem = (next === "dark") === systemDark;
    if (matchesSystem) {
      localStorage.removeItem("fc_theme");
      applyThemeMeta(null);
    } else {
      localStorage.setItem("fc_theme", next);
      applyThemeMeta(next);
    }
  }, []);

  // Online / Offline sync
  useEffect(() => {
    const onOn = async () => {
      setOnline(true);
      const synced = await flushOfflineRatings();
      if (synced > 0) addToast(`Sinhronizovano ${synced} offline ocjena`);
    };
    const onOff = () => setOnline(false);
    window.addEventListener("online", onOn);
    window.addEventListener("offline", onOff);
    if (navigator.onLine) {
      flushOfflineRatings().catch(() => {});
    }
    return () => {
      window.removeEventListener("online", onOn);
      window.removeEventListener("offline", onOff);
    };
  }, [addToast]);

  // Initial auth check
  useEffect(() => {
    api("/api/auth/me")
      .then((res) => {
        setUser(res.user || null);
        setAllowReg(Boolean(res.allow_registration));
      })
      .catch(() => setUser(null))
      .finally(() => setAuthChecked(true));
  }, []);

  const handleLogout = async () => {
    try {
      await api("/api/auth/logout", { method: "POST" });
    } catch (_) {}
    setUser(null);
    navigate("/login", true);
  };

  if (!authChecked) {
    return <div className="boot-loader">Učitavam...</div>;
  }

  return (
    <>
      {!online && (
        <div className="offline-bar">
          Radiš offline — pregled i ocjenjivanje rade normalno, sinhronizacija po povratku mreže.
        </div>
      )}

      {!user ? (
        <AuthScreen
          allowReg={allowReg}
          onToggleTheme={toggleTheme}
          onSuccess={(u) => {
            setUser(u);
            if (route.view === "login") navigate("/", true);
          }}
        />
      ) : route.view === "group" ? (
        <StudyView
          modeType="group"
          groupId={route.id}
          initialCardId={route.cardId}
          onNavigate={navigate}
          onToggleTheme={toggleTheme}
          onZoom={setLightboxSrc}
          onToast={addToast}
        />
      ) : route.view === "due" || route.view === "review" ? (
        <StudyView
          modeType={route.view}
          groupId={0}
          onNavigate={navigate}
          onToggleTheme={toggleTheme}
          onZoom={setLightboxSrc}
          onToast={addToast}
        />
      ) : route.view === "subject" ? (
        <SubjectScreen
          subjectId={route.id}
          onNavigate={navigate}
          onToggleTheme={toggleTheme}
          onToast={addToast}
        />
      ) : (
        <DashboardScreen
          user={user}
          onNavigate={navigate}
          onToggleTheme={toggleTheme}
          onOpenGuide={() => setGuideOpen(true)}
          onOpenPassword={() => setPwOpen(true)}
          onLogout={handleLogout}
          onToast={addToast}
        />
      )}

      <LightboxModal src={lightboxSrc} onClose={() => setLightboxSrc(null)} />
      <UserGuideModal open={guideOpen} onClose={() => setGuideOpen(false)} />
      <ChangePasswordModal open={pwOpen} onClose={() => setPwOpen(false)} onToast={addToast} />

      {toasts.length > 0 && (
        <div className="toast-root" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className={`toast${t.isError ? " error" : ""}`}>
              <span>{t.text}</span>
              {t.action && (
                <button
                  type="button"
                  className="toast-action"
                  onClick={() => {
                    t.action.onClick?.();
                    setToasts((prev) => prev.filter((x) => x.id !== t.id));
                  }}
                >
                  {t.action.label}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

/* ==================== Auth Screen ==================== */
function AuthScreen({ allowReg, onToggleTheme, onSuccess }) {
  const [tab, setTab] = useState("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const url = tab === "register" && allowReg ? "/api/auth/register" : "/api/auth/login";
      const res = await api(url, { method: "POST", body: { username: username.trim(), password } });
      onSuccess(res.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <button type="button" className="btn-icon ghost auth-theme-btn" onClick={onToggleTheme} aria-label="Promijeni temu">
        <SunMoon size={18} />
      </button>
      <div className="auth-card">
        <h1 className="auth-title">Kartice</h1>
        <p className="auth-subtitle">Prijavi se za pristup svojim predmetima i karticama.</p>

        {allowReg && (
          <div className="auth-tabs">
            <button type="button" className={`auth-tab${tab === "login" ? " active" : ""}`} onClick={() => setTab("login")}>
              Prijava
            </button>
            <button type="button" className={`auth-tab${tab === "register" ? " active" : ""}`} onClick={() => setTab("register")}>
              Registracija
            </button>
          </div>
        )}

        <form onSubmit={submit}>
          {error && <div className="form-error">{error}</div>}
          <div className="form-group">
            <label className="form-label" htmlFor="au-user">Korisničko ime</label>
            <input
              id="au-user"
              className="form-input"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
              autoFocus
            />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="au-pass">Lozinka</label>
            <input
              id="au-pass"
              type="password"
              className="form-input"
              autoComplete={tab === "register" ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>
          <button type="submit" className="btn primary lg btn-full" disabled={busy}>
            {busy ? "Sačekaj..." : tab === "register" && allowReg ? "Kreiraj račun" : "Prijavi se"}
          </button>
        </form>
      </div>
    </div>
  );
}

/* ==================== Dashboard Screen ==================== */
function DashboardScreen({ user, onNavigate, onToggleTheme, onOpenGuide, onOpenPassword, onLogout, onToast }) {
  const [dash, setDash] = useState(null);
  const [loading, setLoading] = useState(true);
  const [accountOpen, setAccountOpen] = useState(false);
  const [rowMenuId, setRowMenuId] = useState(null);

  // Global search
  const [searchQ, setSearchQ] = useState("");
  const [searchResults, setSearchResults] = useState(null);

  // Modals
  const [subjectModal, setSubjectModal] = useState({ open: false, subject: null });
  const [shareItem, setShareItem] = useState(null);
  const [confirmState, setConfirmState] = useState(null);

  const accountRef = useRef(null);

  const loadDash = useCallback(async () => {
    try {
      const res = await api("/api/dashboard");
      setDash(res);
    } catch (err) {
      onToast?.(err.message, true);
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    loadDash();
  }, [loadDash]);

  useEffect(() => {
    const onDoc = (e) => {
      if (accountRef.current && !accountRef.current.contains(e.target)) setAccountOpen(false);
      if (!e.target.closest("[data-row-menu]")) setRowMenuId(null);
    };
    document.addEventListener("pointerdown", onDoc);
    return () => document.removeEventListener("pointerdown", onDoc);
  }, []);

  // Debounced global search
  useEffect(() => {
    const q = searchQ.trim();
    if (q.length < 2) {
      setSearchResults(null);
      return;
    }
    const t = setTimeout(() => {
      api(`/api/search?q=${encodeURIComponent(q)}`)
        .then((res) => setSearchResults(res.results || []))
        .catch(() => setSearchResults([]));
    }, 220);
    return () => clearTimeout(t);
  }, [searchQ]);

  const handleCloneSubject = async (e, subj) => {
    e.stopPropagation();
    try {
      const res = await api(`/api/subjects/${subj.id}/clone`, { method: "POST" });
      onToast?.("Predmet kopiran u tvoje predmete");
      onNavigate(`/subjects/${res.id}`);
    } catch (err) {
      onToast?.(err.message, true);
    }
  };

  const handleDeleteSubject = (subj) => {
    setConfirmState({
      title: `Obriši "${subj.name}"?`,
      message: "Obrisat će se predmet, sve njegove grupe i kartice. Ova radnja se ne može poništiti.",
      confirmLabel: "Obriši",
      danger: true,
      onConfirm: async () => {
        await api(`/api/subjects/${subj.id}`, { method: "DELETE" });
        onToast?.("Predmet obrisan");
        await loadDash();
      },
    });
  };

  const totals = dash?.totals || {};
  const activity = dash?.activity;
  const subjects = dash?.subjects || [];
  const sharedSubjects = dash?.shared_subjects || [];
  const recentGroups = dash?.recent_groups || [];
  const knownPct = pct(totals.known_cards || 0, totals.total_cards || 0);

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="topbar-left">
            <h1 className="topbar-title">Kartice</h1>
          </div>
          <div className="topbar-actions">
            <button type="button" className="btn-icon ghost" onClick={onOpenGuide} title="Korisničko uputstvo" aria-label="Korisničko uputstvo">
              <BookOpen size={16} />
            </button>
            <button type="button" className="btn-icon ghost" onClick={onToggleTheme} title="Promijeni temu" aria-label="Promijeni temu">
              <SunMoon size={16} />
            </button>
            <div className="menu-wrap" ref={accountRef}>
              <button
                type="button"
                className="btn ghost"
                onClick={() => setAccountOpen((o) => !o)}
              >
                <User size={15} /> {user.username}
              </button>
              {accountOpen && (
                <div className="dropdown-menu">
                  <button
                    type="button"
                    className="dropdown-item"
                    onClick={() => {
                      setAccountOpen(false);
                      onOpenPassword();
                    }}
                  >
                    <span className="dropdown-item-left"><KeyRound size={14} /> Promijeni lozinku</span>
                  </button>
                  <div className="dropdown-sep" />
                  <button
                    type="button"
                    className="dropdown-item danger"
                    onClick={() => {
                      setAccountOpen(false);
                      onLogout();
                    }}
                  >
                    <span className="dropdown-item-left"><LogOut size={14} /> Odjavi se</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      <main className="container">
        <div className="page-head">
          <div>
            <h2 className="page-title">Predmeti</h2>
            <p className="page-summary">
              <span>{bsPlural(totals.total_cards || 0, "kartica", "kartice", "kartica")}</span>
              <span>·</span>
              <span>{knownPct}% savladano</span>
              {(totals.due_cards || 0) > 0 && (
                <button type="button" className="review-link" onClick={() => onNavigate("/due")}>
                  Ponovi {totals.due_cards}
                </button>
              )}
            </p>
          </div>
          <button
            type="button"
            className="btn primary"
            onClick={() => setSubjectModal({ open: true, subject: null })}
          >
            <Plus size={15} /> Novi predmet
          </button>
        </div>

        {/* Quiet 30-day micro-heatmap + streak */}
        {activity && (totals.total_cards > 0 || activity.today_reviews > 0) && (
          <div className="activity-row" aria-label="Aktivnost zadnjih 30 dana">
            <span>
              Danas: <strong>{activity.today_reviews}</strong>
              {activity.streak_days > 0 ? ` · Niz: ${bsPlural(activity.streak_days, "dan", "dana", "dana")}` : ""}
            </span>
            <div className="heatmap-cells" title="Zadnjih 30 dana ponavljanja">
              {activity.days.map((d) => {
                const lvl = d.count >= 25 ? "l3" : d.count >= 10 ? "l2" : d.count > 0 ? "l1" : "";
                return (
                  <span
                    key={d.date}
                    className={`heat-cell${lvl ? ` ${lvl}` : ""}`}
                    title={`${d.date}: ${d.count}`}
                  />
                );
              })}
            </div>
          </div>
        )}

        {/* Global Search */}
        <div className="search-wrap">
          <div className="search-field">
            <span className="search-icon"><Search size={15} /></span>
            <input
              type="search"
              className="search-input"
              placeholder="Pretraži sve kartice, tagove ili podteme..."
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
            />
          </div>
          {searchResults !== null && (
            <div className="search-results">
              {!searchResults.length ? (
                <div style={{ padding: "0.75rem 0.9rem", fontSize: "0.84rem", color: "var(--text-muted)" }}>
                  Nema rezultata za "{searchQ.trim()}"
                </div>
              ) : (
                searchResults.slice(0, 12).map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    className="search-result-item"
                    onClick={() => onNavigate(`/groups/${r.group_id}?card=${r.id}`)}
                  >
                    <div className="search-result-meta">
                      <span className={`dot color-${r.subject_color || "primary"}`} />
                      <span>{r.subject_name}</span>
                      <span>/</span>
                      <span>{r.group_name}</span>
                      {r.subtopic && <span>· {r.subtopic}</span>}
                    </div>
                    <div className="search-result-q">{r.question || "(Slika)"}</div>
                    {r.answer && <div className="search-result-a">{r.answer}</div>}
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        {loading ? (
          <div className="empty-state">Učitavam predmete...</div>
        ) : (
          <>
            {/* Continue Strip */}
            {recentGroups.length > 0 && (
              <>
                <div className="section-label">Nastavi</div>
                <div className="recent-strip">
                  {recentGroups.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      className="recent-pill"
                      onClick={() => onNavigate(`/groups/${g.id}`)}
                    >
                      <span className={`dot color-${g.subject_color || "primary"}`} />
                      <div style={{ textAlign: "start" }}>
                        <div className="recent-pill-title">{g.name}</div>
                        <div className="recent-pill-sub">
                          {g.subject_name} · {pct(g.known_count, g.card_count)}%
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </>
            )}

            {/* My Subjects */}
            <div className="section-label">Moji predmeti</div>
            {!subjects.length ? (
              <div className="empty-state">
                <h3>Još nemaš nijedan predmet</h3>
                <p>Kreiraj prvi predmet (npr. Patologija ili Mikrobiologija) pa dodaj grupe za parcijale i ispite.</p>
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => setSubjectModal({ open: true, subject: null })}
                >
                  <Plus size={15} /> Novi predmet
                </button>
              </div>
            ) : (
              <div className="list-surface">
                {subjects.map((s) => {
                  const p = pct(s.known_count, s.card_count);
                  const exam = formatExamCountdown(s.next_exam_date);
                  return (
                    <div
                      key={s.id}
                      className="list-row"
                      onClick={() => onNavigate(`/subjects/${s.id}`)}
                    >
                      <div className="list-row-main">
                        <span className={`dot color-${s.color || "primary"}`} />
                        <div className="list-row-text">
                          <div className="list-row-title">
                            <span>{s.name}</span>
                            {Boolean(s.is_public) && (
                              <span className="quiet-tag">
                                {s.allow_edit ? "Saradnja" : "Javno"}
                              </span>
                            )}
                            {exam && <span className="quiet-tag focus">{exam}</span>}
                          </div>
                          <div className="list-row-sub">
                            {bsPlural(s.group_count, "grupa", "grupe", "grupa")} ·{" "}
                            {bsPlural(s.card_count, "kartica", "kartice", "kartica")}
                            {s.due_count > 0 ? ` · ${s.due_count} za ponovi` : ""}
                          </div>
                        </div>
                      </div>
                      <div className="list-row-right">
                        <div className="row-progress">
                          <span>{p}%</span>
                          <span className="thin-bar">
                            <span className="thin-bar-fill" style={{ inlineSize: `${p}%` }} />
                          </span>
                        </div>
                        <div className="menu-wrap" data-row-menu onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            className="btn-icon ghost"
                            onClick={() => setRowMenuId(rowMenuId === s.id ? null : s.id)}
                            aria-label="Opcije predmeta"
                          >
                            <MoreHorizontal size={16} />
                          </button>
                          {rowMenuId === s.id && (
                            <div className="dropdown-menu">
                              <button
                                type="button"
                                className="dropdown-item"
                                onClick={() => {
                                  setRowMenuId(null);
                                  setSubjectModal({ open: true, subject: s });
                                }}
                              >
                                <span className="dropdown-item-left"><Edit3 size={14} /> Uredi</span>
                              </button>
                              <button
                                type="button"
                                className="dropdown-item"
                                onClick={() => {
                                  setRowMenuId(null);
                                  setShareItem(s);
                                }}
                              >
                                <span className="dropdown-item-left"><Share2 size={14} /> Dijeljenje</span>
                              </button>
                              <div className="dropdown-sep" />
                              <button
                                type="button"
                                className="dropdown-item danger"
                                onClick={() => {
                                  setRowMenuId(null);
                                  handleDeleteSubject(s);
                                }}
                              >
                                <span className="dropdown-item-left"><Trash2 size={14} /> Obriši</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Shared with me */}
            {sharedSubjects.length > 0 && (
              <>
                <div className="section-label">Podijeljeno s tobom</div>
                <div className="list-surface">
                  {sharedSubjects.map((s) => {
                    const p = pct(s.known_count, s.card_count);
                    return (
                      <div
                        key={s.id}
                        className="list-row"
                        onClick={() => onNavigate(`/subjects/${s.id}`)}
                      >
                        <div className="list-row-main">
                          <span className={`dot color-${s.color || "primary"}`} />
                          <div className="list-row-text">
                            <div className="list-row-title">
                              <span>{s.name}</span>
                              {Boolean(s.any_allow_edit) && <span className="quiet-tag focus">Saradnja</span>}
                            </div>
                            <div className="list-row-sub">
                              od {s.owner_username} · {bsPlural(s.group_count, "grupa", "grupe", "grupa")} ·{" "}
                              {bsPlural(s.card_count, "kartica", "kartice", "kartica")}
                            </div>
                          </div>
                        </div>
                        <div className="list-row-right">
                          <div className="row-progress">
                            <span>{p}%</span>
                          </div>
                          <button
                            type="button"
                            className="btn ghost"
                            onClick={(e) => handleCloneSubject(e, s)}
                            title="Kopiraj u svoje predmete"
                          >
                            <Copy size={14} /> Kopiraj
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </>
        )}
      </main>

      <SubjectModal
        open={subjectModal.open}
        onClose={() => setSubjectModal({ open: false, subject: null })}
        subject={subjectModal.subject}
        onSaved={loadDash}
        onToast={onToast}
      />
      <ShareModal
        open={Boolean(shareItem)}
        onClose={() => setShareItem(null)}
        type="subject"
        item={shareItem}
        onSaved={loadDash}
        onToast={onToast}
      />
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

/* ==================== Subject Screen ==================== */
function SubjectScreen({ subjectId, onNavigate, onToggleTheme, onToast }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [rowMenuId, setRowMenuId] = useState(null);
  const [groupModal, setGroupModal] = useState({ open: false, group: null });
  const [editSubjectOpen, setEditSubjectOpen] = useState(false);
  const [shareTarget, setShareTarget] = useState(null); // { type, item }
  const [confirmState, setConfirmState] = useState(null);

  const load = useCallback(async () => {
    try {
      const res = await api(`/api/subjects/${subjectId}`);
      setData(res);
    } catch (err) {
      onToast?.(err.message, true);
    } finally {
      setLoading(false);
    }
  }, [subjectId, onToast]);

  useEffect(() => {
    setLoading(true);
    load();
  }, [load]);

  useEffect(() => {
    const onDoc = (e) => {
      if (!e.target.closest("[data-row-menu]")) setRowMenuId(null);
    };
    document.addEventListener("pointerdown", onDoc);
    return () => document.removeEventListener("pointerdown", onDoc);
  }, []);

  if (loading) return <div className="boot-loader">Učitavam predmet...</div>;
  if (!data?.id) {
    return (
      <div className="container">
        <div className="empty-state">
          <h3>Predmet nije pronađen</h3>
          <button type="button" className="btn primary" onClick={() => onNavigate("/")}>Nazad</button>
        </div>
      </div>
    );
  }

  const subject = data;
  const groups = data.groups || [];
  const isOwner = Boolean(subject.is_owner);
  const totalCards = groups.reduce((acc, g) => acc + (g.card_count || 0), 0);
  const knownCards = groups.reduce((acc, g) => acc + (g.known_count || 0), 0);
  const dueCards = groups.reduce((acc, g) => acc + (g.due_count || 0), 0);

  const handleCloneSubject = async () => {
    try {
      const res = await api(`/api/subjects/${subject.id}/clone`, { method: "POST" });
      onToast?.("Predmet kopiran u tvoje predmete");
      onNavigate(`/subjects/${res.id}`);
    } catch (err) {
      onToast?.(err.message, true);
    }
  };

  const handleDeleteGroup = (g) => {
    setConfirmState({
      title: `Obriši grupu "${g.name}"?`,
      message: "Sve kartice u ovoj grupi će biti trajno obrisane.",
      confirmLabel: "Obriši",
      danger: true,
      onConfirm: async () => {
        await api(`/api/groups/${g.id}`, { method: "DELETE" });
        onToast?.("Grupa obrisana");
        await load();
      },
    });
  };

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="topbar-left">
            <button type="button" className="btn-icon ghost" onClick={() => onNavigate("/")} aria-label="Nazad">
              <ArrowLeft size={16} />
            </button>
            <button type="button" className="topbar-crumb" onClick={() => onNavigate("/")}>Predmeti</button>
            <span className="topbar-sep">/</span>
            <h1 className="topbar-title">{subject.name}</h1>
          </div>
          <div className="topbar-actions">
            {isOwner ? (
              <>
                <button type="button" className="btn-icon ghost" onClick={() => setShareTarget({ type: "subject", item: subject })} title="Dijeljenje">
                  <Share2 size={15} />
                </button>
                <button type="button" className="btn-icon ghost" onClick={() => setEditSubjectOpen(true)} title="Uredi predmet">
                  <Edit3 size={15} />
                </button>
              </>
            ) : (
              <button type="button" className="btn" onClick={handleCloneSubject}>
                <Copy size={14} /> Kopiraj
              </button>
            )}
            <button type="button" className="btn-icon ghost" onClick={onToggleTheme} aria-label="Promijeni temu">
              <SunMoon size={16} />
            </button>
          </div>
        </div>
      </header>

      <main className="container">
        <div className="page-head">
          <div>
            <h2 className="page-title" style={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
              <span className={`dot color-${subject.color || "primary"}`} />
              {subject.name}
            </h2>
            <p className="page-summary">
              <span>{bsPlural(groups.length, "grupa", "grupe", "grupa")}</span>
              <span>·</span>
              <span>{bsPlural(totalCards, "kartica", "kartice", "kartica")}</span>
              <span>·</span>
              <span>{pct(knownCards, totalCards)}% savladano</span>
              {!isOwner && subject.owner_username && <span>· od {subject.owner_username}</span>}
              {dueCards > 0 && (
                <button type="button" className="review-link" onClick={() => onNavigate("/due")}>
                  Ponovi {dueCards}
                </button>
              )}
            </p>
            {subject.description && (
              <p style={{ margin: "0.35rem 0 0", fontSize: "0.86rem", color: "var(--text-muted)" }}>
                {subject.description}
              </p>
            )}
          </div>
          {isOwner && (
            <button
              type="button"
              className="btn primary"
              onClick={() => setGroupModal({ open: true, group: null })}
            >
              <Plus size={15} /> Nova grupa
            </button>
          )}
        </div>

        {!groups.length ? (
          <div className="empty-state">
            <h3>Nema grupa u ovom predmetu</h3>
            <p>Dodaj prvu grupu (npr. Parcijala 1, Ispit 1 ili Histopatologija).</p>
            {isOwner && (
              <button
                type="button"
                className="btn primary"
                onClick={() => setGroupModal({ open: true, group: null })}
              >
                <Plus size={15} /> Nova grupa
              </button>
            )}
          </div>
        ) : (
          <div className="list-surface">
            {groups.map((g) => {
              const p = pct(g.known_count, g.card_count);
              const exam = formatExamCountdown(g.exam_date);
              return (
                <div
                  key={g.id}
                  className="list-row"
                  onClick={() => onNavigate(`/groups/${g.id}`)}
                >
                  <div className="list-row-main">
                    <div className="list-row-text">
                      <div className="list-row-title">
                        <span>{g.name}</span>
                        {exam && <span className="quiet-tag focus">{exam}</span>}
                        {Boolean(g.is_public || subject.is_public) && (
                          <span className="quiet-tag">
                            {g.allow_edit || subject.allow_edit ? "Saradnja" : "Javno"}
                          </span>
                        )}
                      </div>
                      <div className="list-row-sub">
                        {bsPlural(g.card_count, "kartica", "kartice", "kartica")}
                        {g.tags?.length ? ` · Tagovi: ${g.tags.join(", ")}` : ""}
                        {g.due_count > 0 ? ` · ${g.due_count} za ponovi` : ""}
                      </div>
                    </div>
                  </div>
                  <div className="list-row-right">
                    <div className="row-progress">
                      <span>{p}%</span>
                      <span className="thin-bar">
                        <span className="thin-bar-fill" style={{ inlineSize: `${p}%` }} />
                      </span>
                    </div>
                    {isOwner && (
                      <div className="menu-wrap" data-row-menu onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          className="btn-icon ghost"
                          onClick={() => setRowMenuId(rowMenuId === g.id ? null : g.id)}
                          aria-label="Opcije grupe"
                        >
                          <MoreHorizontal size={16} />
                        </button>
                        {rowMenuId === g.id && (
                          <div className="dropdown-menu">
                            <button
                              type="button"
                              className="dropdown-item"
                              onClick={() => {
                                setRowMenuId(null);
                                setGroupModal({ open: true, group: g });
                              }}
                            >
                              <span className="dropdown-item-left"><Edit3 size={14} /> Uredi grupu</span>
                            </button>
                            <button
                              type="button"
                              className="dropdown-item"
                              onClick={() => {
                                setRowMenuId(null);
                                setShareTarget({ type: "group", item: g });
                              }}
                            >
                              <span className="dropdown-item-left"><Share2 size={14} /> Dijeljenje</span>
                            </button>
                            <div className="dropdown-sep" />
                            <button
                              type="button"
                              className="dropdown-item danger"
                              onClick={() => {
                                setRowMenuId(null);
                                handleDeleteGroup(g);
                              }}
                            >
                              <span className="dropdown-item-left"><Trash2 size={14} /> Obriši</span>
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      <GroupModal
        open={groupModal.open}
        onClose={() => setGroupModal({ open: false, group: null })}
        subjectId={subject.id}
        group={groupModal.group}
        onSaved={load}
        onToast={onToast}
      />
      <SubjectModal
        open={editSubjectOpen}
        onClose={() => setEditSubjectOpen(false)}
        subject={subject}
        onSaved={load}
        onToast={onToast}
      />
      <ShareModal
        open={Boolean(shareTarget)}
        onClose={() => setShareTarget(null)}
        type={shareTarget?.type || "group"}
        item={shareTarget?.item}
        onSaved={load}
        onToast={onToast}
      />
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
