(function () {
  "use strict";

  const THEME_KEY = "flashcards_app_theme";
  const COLORS = [
    { key: "primary", label: "Indigo" },
    { key: "fungi", label: "Purple" },
    { key: "parasite", label: "Teal" },
    { key: "warn", label: "Amber" },
    { key: "rose", label: "Rose" },
    { key: "cyan", label: "Cyan" },
  ];
  const SUBTOPIC_PALETTE = ["primary", "fungi", "parasite", "warn", "cyan", "rose"];

  const state = {
    user: null,
    allowRegistration: true,
    view: "loading", // auth | dashboard | subject | group
    dashboard: null,
    subject: null,
    group: null,
    // Group study view state
    study: {
      mode: "study", // study | list
      statusFilter: "all", // all | review | known | unmarked
      subtopic: "all",
      search: "",
      currentIndex: 0,
      flippedIds: new Set(),
      shuffledOrder: null, // array of card IDs or null
    },
  };

  const appRoot = document.getElementById("app");
  const modalRoot = document.getElementById("modalRoot");
  const modalTitle = document.getElementById("modalTitle");
  const modalBody = document.getElementById("modalBody");
  const modalCloseBtn = document.getElementById("modalCloseBtn");
  const toastRoot = document.getElementById("toastRoot");

  // --- Theme ---
  function initTheme() {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === "dark" || saved === "light") {
      document.documentElement.setAttribute("data-theme", saved);
    }
  }

  function currentTheme() {
    return document.documentElement.getAttribute("data-theme") || "light";
  }

  function toggleTheme() {
    const next = currentTheme() === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch (_) {}
    document.querySelectorAll("[data-theme-toggle]").forEach((btn) => {
      btn.textContent = next === "dark" ? "☀️" : "🌙";
    });
  }

  function themeIcon() {
    return currentTheme() === "dark" ? "☀️" : "🌙";
  }

  // --- Utilities ---
  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function pct(known, total) {
    if (!total) return 0;
    return Math.round((known / total) * 100);
  }

  function subtopicColor(subtopic, orderedSubtopics) {
    const idx = orderedSubtopics.indexOf(subtopic);
    return SUBTOPIC_PALETTE[(idx >= 0 ? idx : 0) % SUBTOPIC_PALETTE.length];
  }

  function formatAnswerHTML(raw) {
    const lines = String(raw || "").split(/\r?\n/);
    let out = "";
    let inList = false;
    for (const line of lines) {
      const trimmed = line.trim();
      if (/^[-•*]\s+/.test(trimmed)) {
        if (!inList) {
          out += "<ul>";
          inList = true;
        }
        out += `<li>${esc(trimmed.replace(/^[-•*]\s+/, ""))}</li>`;
      } else {
        if (inList) {
          out += "</ul>";
          inList = false;
        }
        if (trimmed) {
          out += `<p>${esc(trimmed)}</p>`;
        }
      }
    }
    if (inList) out += "</ul>";
    return out || `<p>${esc(raw)}</p>`;
  }

  function toast(message, isError = false) {
    const el = document.createElement("div");
    el.className = "toast" + (isError ? " error" : "");
    el.textContent = message;
    toastRoot.appendChild(el);
    setTimeout(() => {
      el.remove();
    }, 3000);
  }

  // --- Modal ---
  let modalCleanup = null;

  function openModal(title, contentHtml, onMount) {
    modalTitle.textContent = title;
    modalBody.innerHTML = contentHtml;
    modalRoot.hidden = false;
    if (modalCleanup) modalCleanup();
    modalCleanup = typeof onMount === "function" ? onMount(modalBody) || null : null;
    const firstInput = modalBody.querySelector("input, textarea, select");
    if (firstInput) setTimeout(() => firstInput.focus(), 20);
  }

  function closeModal() {
    modalRoot.hidden = true;
    modalBody.innerHTML = "";
    if (modalCleanup) {
      modalCleanup();
      modalCleanup = null;
    }
  }

  modalCloseBtn.addEventListener("click", closeModal);
  modalRoot.addEventListener("click", (e) => {
    if (e.target === modalRoot) closeModal();
  });

  function confirmDialog(title, message, confirmLabel, onConfirm) {
    openModal(
      title,
      `
      <p style="margin:0 0 16px;color:var(--text-muted)">${esc(message)}</p>
      <div class="form-actions">
        <button type="button" class="icon-btn" id="cancelConfirmBtn">Cancel</button>
        <button type="button" class="icon-btn danger" id="okConfirmBtn">${esc(confirmLabel)}</button>
      </div>
      `,
      (body) => {
        body.querySelector("#cancelConfirmBtn").addEventListener("click", closeModal);
        body.querySelector("#okConfirmBtn").addEventListener("click", async (e) => {
          e.target.disabled = true;
          try {
            await onConfirm();
            closeModal();
          } catch (err) {
            toast(err.message || "Action failed", true);
            e.target.disabled = false;
          }
        });
      }
    );
  }

  // --- Image Upload (client-side resize for lightweight VPS storage) ---
  async function compressImageIfNeeded(file) {
    if (file.type === "image/gif" || file.size <= 350 * 1024) {
      return file;
    }
    return new Promise((resolve) => {
      const img = new Image();
      const objUrl = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(objUrl);
        const MAX_DIM = 1400;
        let { width, height } = img;
        if (width <= MAX_DIM && height <= MAX_DIM && file.size <= 900 * 1024) {
          resolve(file);
          return;
        }
        const scale = Math.min(1, MAX_DIM / Math.max(width, height));
        width = Math.round(width * scale);
        height = Math.round(height * scale);
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, width, height);
        const outType = file.type === "image/png" ? "image/png" : "image/jpeg";
        canvas.toBlob(
          (blob) => {
            resolve(blob && blob.size < file.size ? blob : file);
          },
          outType,
          0.85
        );
      };
      img.onerror = () => {
        URL.revokeObjectURL(objUrl);
        resolve(file);
      };
      img.src = objUrl;
    });
  }

  async function uploadImageFile(file) {
    if (!file || !file.type.startsWith("image/")) {
      throw new Error("Please select a PNG, JPEG, WebP, or GIF image");
    }
    const prepared = await compressImageIfNeeded(file);
    if (prepared.size > 5 * 1024 * 1024) {
      throw new Error("Image is too large (max 5 MB)");
    }
    const res = await fetch("/api/uploads", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "X-Requested-With": "fetch",
        "Content-Type": prepared.type || "application/octet-stream",
      },
      body: prepared,
    });
    let data = {};
    try {
      data = await res.json();
    } catch (_) {}
    if (!res.ok) {
      throw new Error(data.error || `Upload failed (${res.status})`);
    }
    return data.url;
  }

  function openImageLightbox(url, label) {
    openModal(label || "Image", `<img class="lightbox-img" src="${esc(url)}" alt="${esc(label || "Flashcard image")}" />`);
  }

  // --- API Client ---
  async function api(url, options = {}) {
    const headers = Object.assign({ "X-Requested-With": "fetch" }, options.headers || {});
    if (options.body && typeof options.body !== "string") {
      headers["Content-Type"] = "application/json";
      options.body = JSON.stringify(options.body);
    }
    const res = await fetch(url, {
      credentials: "same-origin",
      ...options,
      headers,
    });
    let data = {};
    try {
      data = await res.json();
    } catch (_) {}
    if (!res.ok) {
      if (res.status === 401 && !url.startsWith("/api/auth/")) {
        state.user = null;
        navigate("/login", true);
      }
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
  }

  // --- Router ---
  function navigate(path, replace = false) {
    if (window.location.pathname !== path) {
      if (replace) {
        history.replaceState(null, "", path);
      } else {
        history.pushState(null, "", path);
      }
    }
    route();
  }

  window.addEventListener("popstate", () => route());

  async function route() {
    closeAllMenus();
    const path = window.location.pathname;

    if (!state.user) {
      state.view = "auth";
      renderAuth("login");
      return;
    }

    const groupMatch = path.match(/^\/groups\/(\d+)$/);
    if (groupMatch) {
      await loadGroupView(Number(groupMatch[1]));
      return;
    }

    const subjMatch = path.match(/^\/subjects\/(\d+)$/);
    if (subjMatch) {
      await loadSubjectView(Number(subjMatch[1]));
      return;
    }

    await loadDashboardView();
  }

  function closeAllMenus() {
    document.querySelectorAll(".dropdown-menu").forEach((m) => (m.hidden = true));
  }

  document.addEventListener("click", (e) => {
    if (!e.target.closest(".menu-wrap")) {
      closeAllMenus();
    }
  });

  // --- Auth View ---
  function renderAuth(tab = "login") {
    document.title = "Sign In • Flashcards";
    const showReg = state.allowRegistration;
    const activeTab = showReg ? tab : "login";

    appRoot.innerHTML = `
      <div class="auth-page">
        <button type="button" class="icon-btn icon-only auth-theme-btn" data-theme-toggle title="Toggle theme">${themeIcon()}</button>
        <div class="auth-card">
          <div class="auth-logo">
            <div class="auth-logo-mark">🗂️</div>
            <div>
              <h1 class="brand-title">Flashcards</h1>
            </div>
          </div>
          <p class="auth-subtitle">Organize subjects, exam groups, and subtopic flashcards.</p>

          ${
            showReg
              ? `<div class="auth-tabs">
                  <button type="button" class="auth-tab ${activeTab === "login" ? "active" : ""}" data-tab="login">Sign In</button>
                  <button type="button" class="auth-tab ${activeTab === "register" ? "active" : ""}" data-tab="register">Create Account</button>
                </div>`
              : ""
          }

          <div id="authError" class="form-error" hidden></div>

          <form id="authForm">
            <div class="form-group">
              <label class="form-label" for="authUser">Username</label>
              <input id="authUser" class="form-input" name="username" autocomplete="username" required minlength="3" maxlength="32" placeholder="e.g. amra" />
            </div>
            <div class="form-group">
              <label class="form-label" for="authPass">Password</label>
              <input id="authPass" class="form-input" type="password" name="password" autocomplete="${activeTab === "login" ? "current-password" : "new-password"}" required minlength="6" placeholder="••••••••" />
              ${activeTab === "register" ? '<div class="form-hint">Minimum 6 characters.</div>' : ""}
            </div>
            <button type="submit" class="icon-btn primary btn-full" id="authSubmitBtn">
              ${activeTab === "login" ? "Sign In" : "Create Account"}
            </button>
          </form>
        </div>
      </div>
    `;

    appRoot.querySelector("[data-theme-toggle]").addEventListener("click", toggleTheme);
    appRoot.querySelectorAll(".auth-tab").forEach((btn) => {
      btn.addEventListener("click", () => renderAuth(btn.dataset.tab));
    });

    const form = document.getElementById("authForm");
    const errEl = document.getElementById("authError");
    const submitBtn = document.getElementById("authSubmitBtn");

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      errEl.hidden = true;
      submitBtn.disabled = true;
      const username = form.username.value.trim();
      const password = form.password.value;
      try {
        const endpoint = activeTab === "register" ? "/api/auth/register" : "/api/auth/login";
        const res = await api(endpoint, { method: "POST", body: { username, password } });
        state.user = res.user;
        toast(activeTab === "register" ? "Account created!" : `Welcome back, ${res.user.username}`);
        navigate("/", true);
      } catch (err) {
        errEl.textContent = err.message;
        errEl.hidden = false;
        submitBtn.disabled = false;
      }
    });
  }

  // --- Shared Topbar Account Menu ---
  function bindAccountMenu() {
    const btn = document.getElementById("accountMenuBtn");
    const menu = document.getElementById("accountMenu");
    if (!btn || !menu) return;
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      menu.hidden = !menu.hidden;
    });
    document.getElementById("changePwBtn")?.addEventListener("click", () => {
      menu.hidden = true;
      openChangePasswordModal();
    });
    document.getElementById("logoutBtn")?.addEventListener("click", async () => {
      menu.hidden = true;
      try {
        await api("/api/auth/logout", { method: "POST" });
      } catch (_) {}
      state.user = null;
      navigate("/login", true);
    });
  }

  function openChangePasswordModal() {
    openModal(
      "Change Password",
      `
      <div id="pwErr" class="form-error" hidden></div>
      <form id="pwForm">
        <div class="form-group">
          <label class="form-label">Current Password</label>
          <input class="form-input" type="password" name="current_password" required />
        </div>
        <div class="form-group">
          <label class="form-label">New Password</label>
          <input class="form-input" type="password" name="new_password" required minlength="6" />
        </div>
        <div class="form-actions">
          <button type="button" class="icon-btn" id="pwCancel">Cancel</button>
          <button type="submit" class="icon-btn primary">Update Password</button>
        </div>
      </form>
      `,
      (body) => {
        body.querySelector("#pwCancel").addEventListener("click", closeModal);
        body.querySelector("#pwForm").addEventListener("submit", async (e) => {
          e.preventDefault();
          const err = body.querySelector("#pwErr");
          err.hidden = true;
          try {
            await api("/api/auth/password", {
              method: "POST",
              body: {
                current_password: e.target.current_password.value,
                new_password: e.target.new_password.value,
              },
            });
            toast("Password updated");
            closeModal();
          } catch (ex) {
            err.textContent = ex.message;
            err.hidden = false;
          }
        });
      }
    );
  }

  // --- Dashboard View ---
  async function loadDashboardView() {
    state.view = "dashboard";
    document.title = "Dashboard • Flashcards";
    try {
      state.dashboard = await api("/api/dashboard");
      renderDashboard();
    } catch (err) {
      toast(err.message, true);
    }
  }

  function renderDashboard() {
    const { stats, subjects, recent_groups: recent } = state.dashboard;
    const mastery = pct(stats.known_cards, stats.total_cards);

    appRoot.innerHTML = `
      <header class="topbar">
        <div class="topbar-inner">
          <div class="brand-row">
            <div class="brand-left">
              <div class="brand-text">
                <h1 class="brand-title">Flashcards</h1>
                <div class="brand-sub">Signed in as ${esc(state.user.username)}</div>
              </div>
            </div>
            <div class="top-actions">
              <button type="button" class="icon-btn primary" id="newSubjectTopBtn">+ Subject</button>
              <button type="button" class="icon-btn icon-only" data-theme-toggle title="Toggle theme">${themeIcon()}</button>
              <div class="menu-wrap">
                <button type="button" class="icon-btn icon-only" id="accountMenuBtn" title="Account">👤</button>
                <div class="dropdown-menu" id="accountMenu" hidden>
                  <button type="button" class="dropdown-item" id="changePwBtn">🔑 Change Password</button>
                  <div class="dropdown-sep"></div>
                  <button type="button" class="dropdown-item danger" id="logoutBtn">🚪 Sign Out</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </header>

      <main class="container">
        <section class="stats-grid">
          <div class="stat-card">
            <div class="stat-label">Subjects</div>
            <div class="stat-value">${stats.total_subjects}</div>
            <div class="stat-sub">${stats.total_groups} exam ${stats.total_groups === 1 ? "group" : "groups"}</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Flashcards</div>
            <div class="stat-value">${stats.total_cards}</div>
            <div class="stat-sub">Across all groups</div>
          </div>
          <div class="stat-card success">
            <div class="stat-label">Mastery</div>
            <div class="stat-value">${mastery}%</div>
            <div class="stat-sub">${stats.known_cards} / ${stats.total_cards} known</div>
          </div>
          <div class="stat-card warn">
            <div class="stat-label">To Review</div>
            <div class="stat-value">${stats.review_cards}</div>
            <div class="stat-sub">Marked for practice</div>
          </div>
        </section>

        ${
          recent.length
            ? `
          <div class="section-header">
            <h2 class="section-title">Continue Studying</h2>
          </div>
          <section class="recent-grid">
            ${recent
              .map((g) => {
                const p = pct(g.known_count, g.card_count);
                return `
                  <article class="recent-card accent-${esc(g.subject_color)}" data-open-group="${g.id}">
                    <div class="recent-subject">${esc(g.subject_name)}</div>
                    <h3 class="recent-name">${esc(g.name)}</h3>
                    <div class="entity-meta">
                      <span>${g.card_count} ${g.card_count === 1 ? "card" : "cards"}</span>
                      ${g.review_count ? `<span class="pill warn">📌 ${g.review_count}</span>` : ""}
                    </div>
                    <div class="mini-progress">
                      <div class="progress-bar"><div class="progress-fill" style="width:${p}%"></div></div>
                      <span>${p}%</span>
                    </div>
                  </article>
                `;
              })
              .join("")}
          </section>
        `
            : ""
        }

        <div class="section-header">
          <h2 class="section-title">Your Subjects</h2>
        </div>

        ${
          subjects.length
            ? `
          <section class="cards-grid">
            ${subjects
              .map((s) => {
                const p = pct(s.known_count, s.card_count);
                return `
                  <article class="entity-card accent-${esc(s.color)}" data-open-subject="${s.id}">
                    <div class="entity-top">
                      <div>
                        <h3 class="entity-title">${esc(s.name)}</h3>
                        ${s.description ? `<p class="entity-desc">${esc(s.description)}</p>` : ""}
                      </div>
                      <div class="entity-actions">
                        <button type="button" class="card-mini-btn" data-edit-subject="${s.id}" title="Edit subject">✏️</button>
                        <button type="button" class="card-mini-btn danger" data-delete-subject="${s.id}" title="Delete subject">🗑️</button>
                      </div>
                    </div>
                    <div class="entity-meta">
                      <span class="pill accent">${s.group_count} ${s.group_count === 1 ? "group" : "groups"}</span>
                      <span class="pill">${s.card_count} ${s.card_count === 1 ? "card" : "cards"}</span>
                      ${s.review_count ? `<span class="pill warn">📌 ${s.review_count} review</span>` : ""}
                    </div>
                    <div class="mini-progress">
                      <div class="progress-bar"><div class="progress-fill" style="width:${p}%"></div></div>
                      <span>${s.known_count}/${s.card_count} (${p}%)</span>
                    </div>
                  </article>
                `;
              })
              .join("")}
          </section>
        `
            : `
          <div class="empty-state">
            <h3>No subjects yet</h3>
            <p>Create a subject (like Microbiology or Anatomy), then add exam groups and flashcards.</p>
            <button type="button" class="icon-btn primary" id="emptyNewSubjectBtn">+ Create First Subject</button>
          </div>
        `
        }
      </main>
    `;

    appRoot.querySelector("[data-theme-toggle]").addEventListener("click", toggleTheme);
    bindAccountMenu();

    document.getElementById("newSubjectTopBtn").addEventListener("click", () => openSubjectModal());
    document.getElementById("emptyNewSubjectBtn")?.addEventListener("click", () => openSubjectModal());

    appRoot.querySelectorAll("[data-open-group]").forEach((el) => {
      el.addEventListener("click", () => navigate(`/groups/${el.dataset.openGroup}`));
    });

    appRoot.querySelectorAll("[data-open-subject]").forEach((el) => {
      el.addEventListener("click", (e) => {
        if (e.target.closest("button")) return;
        navigate(`/subjects/${el.dataset.openSubject}`);
      });
    });

    appRoot.querySelectorAll("[data-edit-subject]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const subj = subjects.find((x) => x.id === Number(btn.dataset.editSubject));
        if (subj) openSubjectModal(subj);
      });
    });

    appRoot.querySelectorAll("[data-delete-subject]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const subj = subjects.find((x) => x.id === Number(btn.dataset.deleteSubject));
        if (!subj) return;
        confirmDialog(
          "Delete Subject",
          `Delete "${subj.name}" along with all its groups and flashcards? This cannot be undone.`,
          "Delete",
          async () => {
            await api(`/api/subjects/${subj.id}`, { method: "DELETE" });
            toast("Subject deleted");
            await loadDashboardView();
          }
        );
      });
    });
  }

  function openSubjectModal(existing = null, onSaved = null) {
    let selectedColor = existing?.color || "primary";
    openModal(
      existing ? "Edit Subject" : "New Subject",
      `
      <div id="subjErr" class="form-error" hidden></div>
      <form id="subjForm">
        <div class="form-group">
          <label class="form-label">Subject Name</label>
          <input class="form-input" name="name" required maxlength="120" value="${esc(existing?.name || "")}" placeholder="e.g. Microbiology, Pathology..." />
        </div>
        <div class="form-group">
          <label class="form-label">Description (optional)</label>
          <input class="form-input" name="description" maxlength="400" value="${esc(existing?.description || "")}" placeholder="e.g. Semester 4 exams" />
        </div>
        <div class="form-group">
          <label class="form-label">Accent Color</label>
          <div class="color-swatches">
            ${COLORS.map(
              (c) => `
              <button type="button" class="color-swatch accent-${c.key} ${selectedColor === c.key ? "selected" : ""}" data-color="${c.key}" title="${c.label}"></button>
            `
            ).join("")}
          </div>
        </div>
        <div class="form-actions">
          <button type="button" class="icon-btn" id="subjCancel">Cancel</button>
          <button type="submit" class="icon-btn primary">${existing ? "Save Changes" : "Create Subject"}</button>
        </div>
      </form>
      `,
      (body) => {
        body.querySelector("#subjCancel").addEventListener("click", closeModal);
        body.querySelectorAll(".color-swatch").forEach((sw) => {
          sw.addEventListener("click", () => {
            selectedColor = sw.dataset.color;
            body.querySelectorAll(".color-swatch").forEach((x) => x.classList.remove("selected"));
            sw.classList.add("selected");
          });
        });
        body.querySelector("#subjForm").addEventListener("submit", async (e) => {
          e.preventDefault();
          const err = body.querySelector("#subjErr");
          err.hidden = true;
          const payload = {
            name: e.target.name.value.trim(),
            description: e.target.description.value.trim(),
            color: selectedColor,
          };
          try {
            if (existing) {
              await api(`/api/subjects/${existing.id}`, { method: "PUT", body: payload });
              toast("Subject updated");
            } else {
              await api("/api/subjects", { method: "POST", body: payload });
              toast("Subject created");
            }
            closeModal();
            if (onSaved) await onSaved();
            else await loadDashboardView();
          } catch (ex) {
            err.textContent = ex.message;
            err.hidden = false;
          }
        });
      }
    );
  }

  // --- Subject View (Exam Groups) ---
  async function loadSubjectView(subjectId) {
    state.view = "subject";
    try {
      state.subject = await api(`/api/subjects/${subjectId}`);
      document.title = `${state.subject.name} • Flashcards`;
      renderSubject();
    } catch (err) {
      toast(err.message, true);
      navigate("/", true);
    }
  }

  function renderSubject() {
    const subj = state.subject;
    const groups = subj.groups || [];
    const totalCards = groups.reduce((acc, g) => acc + g.card_count, 0);
    const knownCards = groups.reduce((acc, g) => acc + g.known_count, 0);
    const reviewCards = groups.reduce((acc, g) => acc + g.review_count, 0);
    const p = pct(knownCards, totalCards);

    appRoot.innerHTML = `
      <header class="topbar">
        <div class="topbar-inner">
          <div class="brand-row">
            <div class="brand-left">
              <button type="button" class="icon-btn icon-only" id="backDashBtn" title="Back to Dashboard">←</button>
              <div class="brand-text">
                <h1 class="brand-title">${esc(subj.name)}</h1>
                <div class="brand-sub">${esc(subj.description || `${groups.length} ${groups.length === 1 ? "group" : "groups"} • ${totalCards} cards`)}</div>
              </div>
            </div>
            <div class="top-actions">
              <button type="button" class="icon-btn primary" id="newGroupTopBtn">+ Group</button>
              <button type="button" class="icon-btn icon-only" id="editSubjBtn" title="Edit subject">✏️</button>
              <button type="button" class="icon-btn icon-only" data-theme-toggle title="Toggle theme">${themeIcon()}</button>
            </div>
          </div>
        </div>
      </header>

      <main class="container">
        <section class="summary-banner accent-${esc(subj.color)}">
          <div class="summary-row">
            <div class="entity-meta">
              <span class="pill accent">${groups.length} ${groups.length === 1 ? "Group" : "Groups"}</span>
              <span class="pill">${totalCards} ${totalCards === 1 ? "Card" : "Cards"}</span>
              <span class="pill success">✅ ${knownCards} Known</span>
              ${reviewCards ? `<span class="pill warn">📌 ${reviewCards} To Review</span>` : ""}
            </div>
            <strong style="font-size:.9rem;color:var(--text-muted)">${p}% mastered</strong>
          </div>
          <div class="progress-bar"><div class="progress-fill" style="width:${p}%;background:var(--accent, var(--primary))"></div></div>
        </section>

        <div class="section-header">
          <h2 class="section-title">Flashcard Groups</h2>
        </div>

        ${
          groups.length
            ? `
          <section class="cards-grid">
            ${groups
              .map((g) => {
                const gp = pct(g.known_count, g.card_count);
                return `
                  <article class="entity-card accent-${esc(subj.color)}" data-open-group="${g.id}">
                    <div class="entity-top">
                      <div>
                        <h3 class="entity-title">${esc(g.name)}</h3>
                        ${g.description ? `<p class="entity-desc">${esc(g.description)}</p>` : ""}
                      </div>
                      <div class="entity-actions">
                        <button type="button" class="card-mini-btn" data-edit-group="${g.id}" title="Edit group">✏️</button>
                        <button type="button" class="card-mini-btn danger" data-delete-group="${g.id}" title="Delete group">🗑️</button>
                      </div>
                    </div>
                    <div class="entity-meta">
                      <span class="pill">${g.card_count} ${g.card_count === 1 ? "card" : "cards"}</span>
                      <span class="pill">${g.subtopic_count} ${g.subtopic_count === 1 ? "subtopic" : "subtopics"}</span>
                      ${g.review_count ? `<span class="pill warn">📌 ${g.review_count} review</span>` : ""}
                    </div>
                    <div class="mini-progress">
                      <div class="progress-bar"><div class="progress-fill" style="width:${gp}%"></div></div>
                      <span>${g.known_count}/${g.card_count} (${gp}%)</span>
                    </div>
                  </article>
                `;
              })
              .join("")}
          </section>
        `
            : `
          <div class="empty-state">
            <h3>No groups in ${esc(subj.name)} yet</h3>
            <p>Create groups like "Exam 1", "Exam 2", or "Midterm" to organize your flashcards.</p>
            <button type="button" class="icon-btn primary" id="emptyNewGroupBtn">+ Create First Group</button>
          </div>
        `
        }
      </main>
    `;

    appRoot.querySelector("[data-theme-toggle]").addEventListener("click", toggleTheme);
    document.getElementById("backDashBtn").addEventListener("click", () => navigate("/"));
    document.getElementById("editSubjBtn").addEventListener("click", () =>
      openSubjectModal(subj, () => loadSubjectView(subj.id))
    );
    document.getElementById("newGroupTopBtn").addEventListener("click", () => openGroupModal(subj.id));
    document.getElementById("emptyNewGroupBtn")?.addEventListener("click", () => openGroupModal(subj.id));

    appRoot.querySelectorAll("[data-open-group]").forEach((el) => {
      el.addEventListener("click", (e) => {
        if (e.target.closest("button")) return;
        navigate(`/groups/${el.dataset.openGroup}`);
      });
    });

    appRoot.querySelectorAll("[data-edit-group]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const grp = groups.find((x) => x.id === Number(btn.dataset.editGroup));
        if (grp) openGroupModal(subj.id, grp);
      });
    });

    appRoot.querySelectorAll("[data-delete-group]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const grp = groups.find((x) => x.id === Number(btn.dataset.deleteGroup));
        if (!grp) return;
        confirmDialog(
          "Delete Group",
          `Delete "${grp.name}" and all ${grp.card_count} flashcards inside it?`,
          "Delete",
          async () => {
            await api(`/api/groups/${grp.id}`, { method: "DELETE" });
            toast("Group deleted");
            await loadSubjectView(subj.id);
          }
        );
      });
    });
  }

  function openGroupModal(subjectId, existing = null, onSaved = null) {
    openModal(
      existing ? "Edit Group" : "New Group",
      `
      <div id="grpErr" class="form-error" hidden></div>
      <form id="grpForm">
        <div class="form-group">
          <label class="form-label">Group Name</label>
          <input class="form-input" name="name" required maxlength="120" value="${esc(existing?.name || "")}" placeholder="e.g. Exam 1, Exam 2, Fungi & Parasites..." />
        </div>
        <div class="form-group">
          <label class="form-label">Description (optional)</label>
          <input class="form-input" name="description" maxlength="400" value="${esc(existing?.description || "")}" placeholder="e.g. Chapters 1-4" />
        </div>
        <div class="form-actions">
          <button type="button" class="icon-btn" id="grpCancel">Cancel</button>
          <button type="submit" class="icon-btn primary">${existing ? "Save Changes" : "Create Group"}</button>
        </div>
      </form>
      `,
      (body) => {
        body.querySelector("#grpCancel").addEventListener("click", closeModal);
        body.querySelector("#grpForm").addEventListener("submit", async (e) => {
          e.preventDefault();
          const err = body.querySelector("#grpErr");
          err.hidden = true;
          const payload = {
            name: e.target.name.value.trim(),
            description: e.target.description.value.trim(),
          };
          try {
            if (existing) {
              await api(`/api/groups/${existing.id}`, { method: "PUT", body: payload });
              toast("Group updated");
            } else {
              await api(`/api/subjects/${subjectId}/groups`, { method: "POST", body: payload });
              toast("Group created");
            }
            closeModal();
            if (onSaved) await onSaved();
            else await loadSubjectView(subjectId);
          } catch (ex) {
            err.textContent = ex.message;
            err.hidden = false;
          }
        });
      }
    );
  }

  // --- Group Study View (Template-based) ---
  async function loadGroupView(groupId, preserveStudyState = false) {
    state.view = "group";
    if (!preserveStudyState) {
      state.study = {
        mode: "study",
        statusFilter: "all",
        subtopic: "all",
        search: "",
        currentIndex: 0,
        flippedIds: new Set(),
        shuffledOrder: null,
      };
    }
    try {
      state.group = await api(`/api/groups/${groupId}`);
      document.title = `${state.group.name} • ${state.group.subject_name}`;
      renderGroupShell();
      updateGroupView();
    } catch (err) {
      toast(err.message, true);
      navigate("/", true);
    }
  }

  function orderedCards() {
    const cards = state.group?.cards || [];
    if (!state.study.shuffledOrder) return cards;
    const map = new Map(cards.map((c) => [c.id, c]));
    const out = [];
    for (const id of state.study.shuffledOrder) {
      if (map.has(id)) {
        out.push(map.get(id));
        map.delete(id);
      }
    }
    for (const c of map.values()) out.push(c);
    return out;
  }

  function getSubtopics(cards) {
    const subs = [];
    for (const c of cards) {
      const s = c.subtopic || "General";
      if (!subs.includes(s)) subs.push(s);
    }
    return subs;
  }

  function getFilteredCards() {
    const q = state.study.search.trim().toLowerCase();
    return orderedCards().filter((c) => {
      if (state.study.statusFilter === "review" && c.status !== "review") return false;
      if (state.study.statusFilter === "known" && c.status !== "known") return false;
      if (state.study.statusFilter === "unmarked" && c.status !== "unmarked") return false;
      if (state.study.subtopic !== "all" && (c.subtopic || "General") !== state.study.subtopic) return false;
      if (q) {
        const haystack = [c.subtopic, c.question, ...(c.options || []), c.answer, c.source].join(" ").toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }

  function renderGroupShell() {
    const grp = state.group;
    document.body.dataset.mode = state.study.mode;

    appRoot.innerHTML = `
      <header class="topbar">
        <div class="topbar-inner">
          <div class="brand-row with-controls">
            <div class="brand-left">
              <button type="button" class="icon-btn icon-only" id="backSubjectBtn" title="Back to ${esc(grp.subject_name)}">←</button>
              <div class="brand-text">
                <h1 class="brand-title" id="groupTitle">${esc(grp.name)}</h1>
                <div class="brand-sub" id="groupSubtitle">${esc(grp.subject_name)}</div>
              </div>
            </div>
            <div class="top-actions">
              <button type="button" class="icon-btn primary" id="addCardTopBtn">+ Card</button>
              <button type="button" class="icon-btn ${state.study.mode === "list" ? "active" : ""}" id="modeToggleBtn" title="Toggle Study / List mode">
                <span id="modeToggleText">${state.study.mode === "study" ? "List" : "1-by-1"}</span>
              </button>
              <button type="button" class="icon-btn icon-only" id="shuffleBtn" title="Shuffle cards">🔀</button>
              <button type="button" class="icon-btn icon-only" data-theme-toggle title="Toggle theme">${themeIcon()}</button>
              <div class="menu-wrap">
                <button type="button" class="icon-btn icon-only" id="groupMoreBtn" title="More options">⋯</button>
                <div class="dropdown-menu" id="groupMoreMenu" hidden>
                  <button type="button" class="dropdown-item" id="importCardsBtn">📥 Import Flashcards</button>
                  <button type="button" class="dropdown-item" id="exportJsonBtn">📤 Export JSON</button>
                  <button type="button" class="dropdown-item" id="exportHtmlBtn">📄 Export Offline HTML</button>
                  <div class="dropdown-sep"></div>
                  <button type="button" class="dropdown-item" id="editGroupMenuBtn">✏️ Edit Group</button>
                  <button type="button" class="dropdown-item danger" id="resetProgressBtn">↺ Reset Progress</button>
                </div>
              </div>
            </div>
          </div>

          <div class="controls-row">
            <div class="chips" id="statusChips">
              <button class="chip ${state.study.statusFilter === "all" ? "active" : ""}" data-filter="all" type="button" id="chipAll">All (0)</button>
              <button class="chip ${state.study.statusFilter === "review" ? "active" : ""}" data-filter="review" type="button" id="chipReview">📌 To Review (0)</button>
              <button class="chip ${state.study.statusFilter === "known" ? "active" : ""}" data-filter="known" type="button" id="chipKnown">✅ Known (0)</button>
              <button class="chip ${state.study.statusFilter === "unmarked" ? "active" : ""}" data-filter="unmarked" type="button" id="chipUnmarked">Unmarked (0)</button>
            </div>
            <div class="search-row">
              <input
                type="search"
                id="searchInput"
                class="search-input"
                value="${esc(state.study.search)}"
                placeholder="Search questions, answers, subtopics..."
                autocomplete="off"
              />
            </div>
          </div>
        </div>
      </header>

      <main class="container study-container">
        <div class="subchips" id="subChips"></div>

        <div class="progress-wrap">
          <span id="positionLabel">0 cards</span>
          <div class="progress-bar">
            <div class="progress-fill" id="progressFill"></div>
          </div>
          <span id="knownCountLabel">Known: 0</span>
        </div>

        <div id="emptyState" class="empty-state" hidden></div>

        <section class="cards-list" id="cardsContainer"></section>

        <nav class="study-nav" id="studyNav">
          <button type="button" class="nav-btn" id="prevBtn">← Prev</button>
          <button type="button" class="nav-btn primary" id="flipBtn">Flip</button>
          <button type="button" class="nav-btn" id="nextBtn">Next →</button>
        </nav>
      </main>
    `;

    // Wire topbar events
    appRoot.querySelector("[data-theme-toggle]").addEventListener("click", toggleTheme);
    document.getElementById("backSubjectBtn").addEventListener("click", () => navigate(`/subjects/${grp.subject_id}`));
    document.getElementById("addCardTopBtn").addEventListener("click", () => openCardModal());

    const moreBtn = document.getElementById("groupMoreBtn");
    const moreMenu = document.getElementById("groupMoreMenu");
    moreBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      moreMenu.hidden = !moreMenu.hidden;
    });

    document.getElementById("importCardsBtn").addEventListener("click", () => {
      moreMenu.hidden = true;
      openImportModal();
    });
    document.getElementById("exportJsonBtn").addEventListener("click", () => {
      moreMenu.hidden = true;
      window.location.href = `/api/groups/${grp.id}/export?format=json`;
    });
    document.getElementById("exportHtmlBtn").addEventListener("click", () => {
      moreMenu.hidden = true;
      window.location.href = `/api/groups/${grp.id}/export?format=html`;
    });
    document.getElementById("editGroupMenuBtn").addEventListener("click", () => {
      moreMenu.hidden = true;
      openGroupModal(grp.subject_id, grp, () => loadGroupView(grp.id, true));
    });
    document.getElementById("resetProgressBtn").addEventListener("click", () => {
      moreMenu.hidden = true;
      confirmDialog(
        "Reset Progress",
        `Reset Known and Review marks for all cards in "${grp.name}"?`,
        "Reset",
        async () => {
          await api(`/api/groups/${grp.id}/reset-progress`, { method: "POST" });
          state.group.cards.forEach((c) => (c.status = "unmarked"));
          toast("Progress reset");
          updateGroupView();
        }
      );
    });

    document.getElementById("modeToggleBtn").addEventListener("click", () => {
      state.study.mode = state.study.mode === "study" ? "list" : "study";
      document.body.dataset.mode = state.study.mode;
      document.getElementById("modeToggleText").textContent = state.study.mode === "study" ? "List" : "1-by-1";
      document.getElementById("modeToggleBtn").classList.toggle("active", state.study.mode === "list");
      updateGroupView();
    });

    document.getElementById("shuffleBtn").addEventListener("click", () => {
      const ids = orderedCards().map((c) => c.id);
      for (let i = ids.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [ids[i], ids[j]] = [ids[j], ids[i]];
      }
      state.study.shuffledOrder = ids;
      state.study.currentIndex = 0;
      state.study.flippedIds.clear();
      toast("Cards shuffled");
      updateGroupView();
    });

    document.getElementById("statusChips").addEventListener("click", (e) => {
      const btn = e.target.closest(".chip");
      if (!btn) return;
      state.study.statusFilter = btn.dataset.filter;
      state.study.currentIndex = 0;
      document.querySelectorAll("#statusChips .chip").forEach((c) => c.classList.remove("active"));
      btn.classList.add("active");
      updateGroupView();
    });

    document.getElementById("searchInput").addEventListener("input", (e) => {
      state.study.search = e.target.value;
      state.study.currentIndex = 0;
      updateGroupView();
    });

    document.getElementById("prevBtn").addEventListener("click", () => stepCard(-1));
    document.getElementById("nextBtn").addEventListener("click", () => stepCard(1));
    document.getElementById("flipBtn").addEventListener("click", () => flipCurrentCard());

    // Touch swipe left/right in Study Mode (from template.html)
    const container = document.getElementById("cardsContainer");
    let touchStartX = 0;
    let touchStartY = 0;
    container.addEventListener(
      "touchstart",
      (e) => {
        if (state.study.mode !== "study") return;
        touchStartX = e.changedTouches[0].screenX;
        touchStartY = e.changedTouches[0].screenY;
      },
      { passive: true }
    );
    container.addEventListener(
      "touchend",
      (e) => {
        if (state.study.mode !== "study") return;
        const dx = e.changedTouches[0].screenX - touchStartX;
        const dy = e.changedTouches[0].screenY - touchStartY;
        if (Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy) * 1.6) {
          if (dx < 0) stepCard(1);
          else stepCard(-1);
        }
      },
      { passive: true }
    );
  }

  function stepCard(delta) {
    const visible = getFilteredCards();
    const nextIdx = state.study.currentIndex + delta;
    if (nextIdx < 0 || nextIdx >= visible.length) return;
    const curCard = visible[state.study.currentIndex];
    if (curCard) state.study.flippedIds.delete(curCard.id);
    state.study.currentIndex = nextIdx;
    updateGroupView();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function flipCurrentCard() {
    const visible = getFilteredCards();
    const cur = visible[state.study.currentIndex];
    if (!cur) return;
    if (state.study.flippedIds.has(cur.id)) state.study.flippedIds.delete(cur.id);
    else state.study.flippedIds.add(cur.id);
    const el = document.querySelector(`.flashcard[data-id="${cur.id}"]`);
    if (el) el.classList.toggle("is-flipped", state.study.flippedIds.has(cur.id));
  }

  function buildCardHTML(card, num, colorClass, isCurrent) {
    const flipped = state.study.flippedIds.has(card.id);
    const qTextHtml = card.question ? `<p class="question-text">${esc(card.question)}</p>` : "";
    const qImgHtml = card.question_image
      ? `<div class="card-image-wrap"><img class="card-image" src="${esc(card.question_image)}" alt="Question image" loading="lazy" /><button type="button" class="img-zoom-btn" data-zoom-img="${esc(card.question_image)}" data-zoom-label="Front Image">🔍</button></div>`
      : "";
    const optsHtml =
      card.options && card.options.length
        ? `<ul class="options-list">${card.options.map((o) => `<li>${esc(o)}</li>`).join("")}</ul>`
        : "";
    const aTextHtml = card.answer ? `<div class="answer-text">${formatAnswerHTML(card.answer)}</div>` : "";
    const aImgHtml = card.answer_image
      ? `<div class="card-image-wrap"><img class="card-image" src="${esc(card.answer_image)}" alt="Answer image" loading="lazy" /><button type="button" class="img-zoom-btn" data-zoom-img="${esc(card.answer_image)}" data-zoom-label="Back Image">🔍</button></div>`
      : "";
    const statusBadge =
      card.status === "known"
        ? '<span class="badge badge-status-known">✅ Known</span>'
        : card.status === "review"
        ? '<span class="badge badge-status-review">📌 Review</span>'
        : "";
    const srcHtml = card.source ? `<div class="source-tag">Source: ${esc(card.source)}</div>` : "";

    return `
      <article class="flashcard ${flipped ? "is-flipped" : ""} ${isCurrent ? "current-study-card" : ""}" data-id="${card.id}">
        <div class="card-header">
          <div class="badges">
            <span class="badge accent-${colorClass}">${esc(card.subtopic || "General")}</span>
            ${statusBadge}
          </div>
          <div class="card-header-right">
            <span class="card-num">#${num}</span>
            <button type="button" class="card-mini-btn" data-edit-card="${card.id}" title="Edit card">✏️ Edit</button>
            <button type="button" class="card-mini-btn danger" data-delete-card="${card.id}" title="Delete card">🗑️</button>
          </div>
        </div>
        <div class="card-face">
          <div class="face-label">Question</div>
          ${qTextHtml}
          ${qImgHtml}
          ${optsHtml}
        </div>
        <div class="tap-hint">
          <span class="tap-hint-text"></span>
        </div>
        <div class="card-answer">
          <div class="face-label">Answer</div>
          ${aTextHtml}
          ${aImgHtml}
          ${srcHtml}
          <div class="mark-row">
            <button type="button" class="mark-btn known ${card.status === "known" ? "selected" : ""}" data-mark="known">✅ Known</button>
            <button type="button" class="mark-btn review ${card.status === "review" ? "selected" : ""}" data-mark="review">📌 Review</button>
          </div>
        </div>
      </article>
    `;
  }

  function updateGroupView() {
    if (state.view !== "group" || !state.group) return;
    const allCards = orderedCards();
    const allSubtopics = getSubtopics(state.group.cards || []);

    // Update counts
    let known = 0;
    let review = 0;
    let unmarked = 0;
    for (const c of allCards) {
      if (c.status === "known") known++;
      else if (c.status === "review") review++;
      else unmarked++;
    }

    document.getElementById("groupSubtitle").textContent =
      `${state.group.subject_name} • ${allCards.length} ${allCards.length === 1 ? "card" : "cards"} • ${allSubtopics.length} ${allSubtopics.length === 1 ? "subtopic" : "subtopics"}`;
    document.getElementById("chipAll").textContent = `All (${allCards.length})`;
    document.getElementById("chipReview").textContent = `📌 To Review (${review})`;
    document.getElementById("chipKnown").textContent = `✅ Known (${known})`;
    document.getElementById("chipUnmarked").textContent = `Unmarked (${unmarked})`;
    document.getElementById("knownCountLabel").textContent = `Known: ${known} / ${allCards.length}`;

    // Validate active subtopic
    if (state.study.subtopic !== "all" && !allSubtopics.includes(state.study.subtopic)) {
      state.study.subtopic = "all";
    }

    // Build subtopic chips
    const subChipsEl = document.getElementById("subChips");
    if (allSubtopics.length > 1) {
      subChipsEl.innerHTML = [
        `<button type="button" class="subchip ${state.study.subtopic === "all" ? "active" : ""}" data-sub="all">All subtopics</button>`,
        ...allSubtopics.map((s) => {
          const count = allCards.filter((c) => (c.subtopic || "General") === s).length;
          return `<button type="button" class="subchip ${state.study.subtopic === s ? "active" : ""}" data-sub="${esc(s)}">${esc(s)} (${count})</button>`;
        }),
      ].join("");
      subChipsEl.querySelectorAll(".subchip").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.study.subtopic = btn.dataset.sub;
          state.study.currentIndex = 0;
          updateGroupView();
        });
      });
    } else {
      subChipsEl.innerHTML = "";
    }

    const visible = getFilteredCards();
    if (state.study.currentIndex >= visible.length) {
      state.study.currentIndex = Math.max(0, visible.length - 1);
    }

    const container = document.getElementById("cardsContainer");
    const emptyEl = document.getElementById("emptyState");
    const posLabel = document.getElementById("positionLabel");
    const progressFill = document.getElementById("progressFill");
    const prevBtn = document.getElementById("prevBtn");
    const nextBtn = document.getElementById("nextBtn");
    const flipBtn = document.getElementById("flipBtn");

    if (allCards.length === 0) {
      container.innerHTML = "";
      emptyEl.hidden = false;
      emptyEl.innerHTML = `
        <h3>No flashcards in ${esc(state.group.name)} yet</h3>
        <p>Add flashcards one by one or bulk import from text, JSON, or an HTML file.</p>
        <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
          <button type="button" class="icon-btn primary" id="emptyAddCardBtn">+ Add Flashcard</button>
          <button type="button" class="icon-btn" id="emptyImportBtn">📥 Import Cards</button>
        </div>
      `;
      document.getElementById("emptyAddCardBtn").addEventListener("click", () => openCardModal());
      document.getElementById("emptyImportBtn").addEventListener("click", () => openImportModal());
      posLabel.textContent = "0 cards";
      progressFill.style.width = "0%";
      prevBtn.disabled = true;
      nextBtn.disabled = true;
      flipBtn.disabled = true;
      return;
    }

    if (visible.length === 0) {
      container.innerHTML = "";
      emptyEl.hidden = false;
      emptyEl.innerHTML = `
        <h3>No matching flashcards</h3>
        <p>Try changing your filter, subtopic, or search query.</p>
        <button type="button" class="icon-btn" id="clearFiltersBtn">Reset Filters</button>
      `;
      document.getElementById("clearFiltersBtn").addEventListener("click", () => {
        state.study.statusFilter = "all";
        state.study.subtopic = "all";
        state.study.search = "";
        document.getElementById("searchInput").value = "";
        document.querySelectorAll("#statusChips .chip").forEach((c) => {
          c.classList.toggle("active", c.dataset.filter === "all");
        });
        updateGroupView();
      });
      posLabel.textContent = "0 cards";
      progressFill.style.width = "0%";
      prevBtn.disabled = true;
      nextBtn.disabled = true;
      flipBtn.disabled = true;
      return;
    }

    emptyEl.hidden = true;

    // Render cards (grouped by subtopic in List mode unless shuffled, or flat in Study mode)
    if (state.study.mode === "list" && !state.study.shuffledOrder) {
      const grouped = new Map();
      for (const c of visible) {
        const key = c.subtopic || "General";
        if (!grouped.has(key)) grouped.set(key, []);
        grouped.get(key).push(c);
      }
      let num = 0;
      const parts = [];
      for (const [sub, cards] of grouped.entries()) {
        const col = subtopicColor(sub, allSubtopics);
        parts.push(
          `<h2 class="group-heading accent-${col}"><span>${esc(sub)}</span><span>${cards.length}</span></h2>`
        );
        for (const c of cards) {
          num++;
          parts.push(buildCardHTML(c, num, col, false));
        }
      }
      container.innerHTML = parts.join("");
      posLabel.textContent = `Showing ${visible.length} ${visible.length === 1 ? "card" : "cards"}`;
      progressFill.style.width = "100%";
    } else {
      const parts = visible.map((c, idx) => {
        const col = subtopicColor(c.subtopic || "General", allSubtopics);
        return buildCardHTML(c, idx + 1, col, state.study.mode === "study" && idx === state.study.currentIndex);
      });
      container.innerHTML = parts.join("");

      if (state.study.mode === "study") {
        posLabel.textContent = `Card ${state.study.currentIndex + 1} / ${visible.length}`;
        progressFill.style.width = `${(((state.study.currentIndex + 1) / visible.length) * 100).toFixed(1)}%`;
        prevBtn.disabled = state.study.currentIndex === 0;
        nextBtn.disabled = state.study.currentIndex === visible.length - 1;
        flipBtn.disabled = false;
      } else {
        posLabel.textContent = `Showing ${visible.length} cards (shuffled)`;
        progressFill.style.width = "100%";
      }
    }

    // Bind card interactions
    container.querySelectorAll(".flashcard").forEach((cardEl) => {
      const cardId = Number(cardEl.dataset.id);
      cardEl.addEventListener("click", async (e) => {
        const zoomBtn = e.target.closest("[data-zoom-img]");
        if (zoomBtn) {
          e.stopPropagation();
          openImageLightbox(zoomBtn.dataset.zoomImg, zoomBtn.dataset.zoomLabel);
          return;
        }
        const editBtn = e.target.closest("[data-edit-card]");
        if (editBtn) {
          e.stopPropagation();
          const card = state.group.cards.find((x) => x.id === cardId);
          if (card) openCardModal(card);
          return;
        }
        const delBtn = e.target.closest("[data-delete-card]");
        if (delBtn) {
          e.stopPropagation();
          confirmDialog("Delete Flashcard", "Delete this flashcard permanently?", "Delete", async () => {
            await api(`/api/cards/${cardId}`, { method: "DELETE" });
            state.group.cards = state.group.cards.filter((x) => x.id !== cardId);
            toast("Flashcard deleted");
            updateGroupView();
          });
          return;
        }
        const markBtn = e.target.closest(".mark-btn");
        if (markBtn) {
          e.stopPropagation();
          const card = state.group.cards.find((x) => x.id === cardId);
          if (!card) return;
          const desired = markBtn.dataset.mark;
          const nextStatus = card.status === desired ? "unmarked" : desired;
          const prevStatus = card.status;
          card.status = nextStatus;
          updateGroupView();
          try {
            await api(`/api/cards/${cardId}/status`, { method: "PATCH", body: { status: nextStatus } });
          } catch (err) {
            card.status = prevStatus;
            toast(err.message, true);
            updateGroupView();
          }
          return;
        }

        if (state.study.flippedIds.has(cardId)) state.study.flippedIds.delete(cardId);
        else state.study.flippedIds.add(cardId);
        cardEl.classList.toggle("is-flipped", state.study.flippedIds.has(cardId));
      });
    });
  }

  // --- Card Create / Edit Modal ---
  function openCardModal(existing = null, defaultSubtopic = "") {
    const grp = state.group;
    const subtopics = getSubtopics(grp.cards || []);
    const initialSub = existing?.subtopic || defaultSubtopic || (state.study.subtopic !== "all" ? state.study.subtopic : "");
    let questionImage = existing?.question_image || "";
    let answerImage = existing?.answer_image || "";
    let uploading = false;

    openModal(
      existing ? "Edit Flashcard" : "Add Flashcard",
      `
      <div id="cardErr" class="form-error" hidden></div>
      <form id="cardForm">
        <div class="form-group">
          <label class="form-label">Subtopic</label>
          <input class="form-input" name="subtopic" list="subtopicSuggestions" maxlength="120" value="${esc(initialSub)}" placeholder="e.g. Fungi, Protozoa, Lecture 1..." />
          <datalist id="subtopicSuggestions">
            ${subtopics.map((s) => `<option value="${esc(s)}"></option>`).join("")}
          </datalist>
        </div>

        <div class="side-box" data-paste-target="question">
          <div class="side-box-title">Front (Question) — Text, Picture, or Both</div>
          <textarea class="form-textarea" name="question" rows="3" placeholder="Enter question text (optional if adding a picture)...">${esc(existing?.question || "")}</textarea>
          <div class="img-picker-row">
            <label class="icon-btn small" style="margin:0">
              📷 <span id="qImgBtnLabel">${questionImage ? "Change Picture" : "Add Picture"}</span>
              <input type="file" id="qImgInput" accept="image/png,image/jpeg,image/webp,image/gif" hidden />
            </label>
            <button type="button" class="icon-btn small danger" id="qImgRemove" ${questionImage ? "" : "hidden"}>✕ Remove</button>
            <span class="form-hint" style="margin:0">Tip: focus here &amp; paste (Ctrl+V)</span>
          </div>
          <div id="qImgPreview" class="img-preview-box" ${questionImage ? "" : "hidden"}>
            ${questionImage ? `<img src="${esc(questionImage)}" alt="Front preview" />` : ""}
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Multiple-Choice Options (optional, one per line)</label>
          <textarea class="form-textarea" name="options" rows="2" style="min-height:56px" placeholder="a) Option 1&#10;b) Option 2">${esc((existing?.options || []).join("\n"))}</textarea>
        </div>

        <div class="side-box" data-paste-target="answer">
          <div class="side-box-title">Back (Answer) — Text, Picture, or Both</div>
          <textarea class="form-textarea" name="answer" rows="3" placeholder="Enter answer text (optional if adding a picture; start lines with '- ' for bullets)...">${esc(existing?.answer || "")}</textarea>
          <div class="img-picker-row">
            <label class="icon-btn small" style="margin:0">
              📷 <span id="aImgBtnLabel">${answerImage ? "Change Picture" : "Add Picture"}</span>
              <input type="file" id="aImgInput" accept="image/png,image/jpeg,image/webp,image/gif" hidden />
            </label>
            <button type="button" class="icon-btn small danger" id="aImgRemove" ${answerImage ? "" : "hidden"}>✕ Remove</button>
            <span class="form-hint" style="margin:0">Tip: focus here &amp; paste (Ctrl+V)</span>
          </div>
          <div id="aImgPreview" class="img-preview-box" ${answerImage ? "" : "hidden"}>
            ${answerImage ? `<img src="${esc(answerImage)}" alt="Back preview" />` : ""}
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Source (optional)</label>
          <input class="form-input" name="source" maxlength="200" value="${esc(existing?.source || "")}" placeholder="e.g. Textbook ch. 5, Slides" />
        </div>
        <div class="form-actions">
          <button type="button" class="icon-btn" id="cardCancel">Cancel</button>
          ${!existing ? '<button type="submit" class="icon-btn" data-add-another="1">Save &amp; Add Another</button>' : ""}
          <button type="submit" class="icon-btn primary">${existing ? "Save Changes" : "Save Flashcard"}</button>
        </div>
      </form>
      `,
      (body) => {
        let addAnother = false;
        const err = body.querySelector("#cardErr");

        function syncPreview(side) {
          const isQ = side === "question";
          const url = isQ ? questionImage : answerImage;
          const preview = body.querySelector(isQ ? "#qImgPreview" : "#aImgPreview");
          const rmBtn = body.querySelector(isQ ? "#qImgRemove" : "#aImgRemove");
          const lbl = body.querySelector(isQ ? "#qImgBtnLabel" : "#aImgBtnLabel");
          if (url) {
            preview.innerHTML = `<img src="${esc(url)}" alt="Preview" />`;
            preview.hidden = false;
            rmBtn.hidden = false;
            lbl.textContent = "Change Picture";
          } else {
            preview.innerHTML = "";
            preview.hidden = true;
            rmBtn.hidden = true;
            lbl.textContent = "Add Picture";
          }
        }

        async function handleFile(side, file) {
          if (!file) return;
          err.hidden = true;
          uploading = true;
          const lbl = body.querySelector(side === "question" ? "#qImgBtnLabel" : "#aImgBtnLabel");
          const oldText = lbl.textContent;
          lbl.textContent = "Uploading...";
          try {
            const url = await uploadImageFile(file);
            if (side === "question") questionImage = url;
            else answerImage = url;
            syncPreview(side);
          } catch (ex) {
            err.textContent = ex.message;
            err.hidden = false;
            lbl.textContent = oldText;
          } finally {
            uploading = false;
          }
        }

        body.querySelector("#qImgInput").addEventListener("change", (e) => {
          handleFile("question", e.target.files[0]);
          e.target.value = "";
        });
        body.querySelector("#aImgInput").addEventListener("change", (e) => {
          handleFile("answer", e.target.files[0]);
          e.target.value = "";
        });
        body.querySelector("#qImgRemove").addEventListener("click", () => {
          questionImage = "";
          syncPreview("question");
        });
        body.querySelector("#aImgRemove").addEventListener("click", () => {
          answerImage = "";
          syncPreview("answer");
        });

        // Clipboard image paste inside either side box
        body.querySelectorAll("[data-paste-target]").forEach((box) => {
          box.addEventListener("paste", (e) => {
            const items = e.clipboardData?.items || [];
            for (const item of items) {
              if (item.type && item.type.startsWith("image/")) {
                e.preventDefault();
                handleFile(box.dataset.pasteTarget, item.getAsFile());
                return;
              }
            }
          });
        });

        body.querySelector("#cardCancel").addEventListener("click", closeModal);
        body.querySelectorAll('button[type="submit"]').forEach((btn) => {
          btn.addEventListener("click", () => {
            addAnother = btn.dataset.addAnother === "1";
          });
        });

        body.querySelector("#cardForm").addEventListener("submit", async (e) => {
          e.preventDefault();
          if (uploading) {
            err.textContent = "Please wait for image upload to finish";
            err.hidden = false;
            return;
          }
          err.hidden = true;
          const subtopic = e.target.subtopic.value.trim() || "General";
          const question = e.target.question.value.trim();
          const answer = e.target.answer.value.trim();
          if (!question && !questionImage) {
            err.textContent = "Front side requires text, a picture, or both.";
            err.hidden = false;
            return;
          }
          if (!answer && !answerImage) {
            err.textContent = "Back side requires text, a picture, or both.";
            err.hidden = false;
            return;
          }
          const options = e.target.options.value
            .split(/\r?\n/)
            .map((s) => s.trim())
            .filter(Boolean);
          const payload = {
            subtopic,
            question,
            question_image: questionImage,
            options,
            answer,
            answer_image: answerImage,
            source: e.target.source.value.trim(),
          };
          try {
            if (existing) {
              const updated = await api(`/api/cards/${existing.id}`, { method: "PUT", body: payload });
              const idx = state.group.cards.findIndex((c) => c.id === existing.id);
              if (idx >= 0) state.group.cards[idx] = updated;
              toast("Flashcard updated");
              closeModal();
              updateGroupView();
            } else {
              const created = await api(`/api/groups/${grp.id}/cards`, { method: "POST", body: payload });
              state.group.cards.push(created);
              toast("Flashcard added");
              updateGroupView();
              if (addAnother) {
                openCardModal(null, subtopic);
              } else {
                closeModal();
              }
            }
          } catch (ex) {
            err.textContent = ex.message;
            err.hidden = false;
          }
        });
      }
    );
  }

  // --- Bulk Import Modal ---
  function openImportModal() {
    const grp = state.group;
    let mode = "text";

    function renderBody() {
      const container = document.getElementById("importTabContent");
      if (!container) return;
      if (mode === "text") {
        container.innerHTML = `
          <div class="form-group">
            <label class="form-label">Default Subtopic (used if omitted on a line)</label>
            <input class="form-input" id="impDefaultSub" value="General" />
          </div>
          <div class="form-group">
            <label class="form-label">Paste flashcards (one per line)</label>
            <textarea class="form-textarea" id="impText" rows="7" placeholder="Subtopic | Question | Answer&#10;Fungi | What causes oral thrush? | Candida albicans&#10;What is the vector of malaria? | Female Anopheles mosquito"></textarea>
            <div class="form-hint">Format: <code>Subtopic | Question | Answer</code> or <code>Question | Answer</code>. Use <code>\\n</code> inside an answer for line breaks.</div>
          </div>
        `;
      } else if (mode === "json") {
        container.innerHTML = `
          <div class="form-group">
            <label class="form-label">Upload JSON file (optional)</label>
            <input type="file" id="impFile" accept=".json,application/json" class="form-input" />
          </div>
          <div class="form-group">
            <label class="form-label">Or paste JSON</label>
            <textarea class="form-textarea" id="impJson" rows="7" placeholder='[{"subtopic": "Fungi", "question": "...", "options": ["a) ..."], "answer": "...", "source": "..."}]'></textarea>
          </div>
        `;
        document.getElementById("impFile").addEventListener("change", async (e) => {
          const f = e.target.files[0];
          if (f) document.getElementById("impJson").value = await f.text();
        });
      } else {
        container.innerHTML = `
          <div class="form-group">
            <label class="form-label">Upload HTML file (template.html format)</label>
            <input type="file" id="impHtmlFile" accept=".html,.htm,text/html" class="form-input" />
          </div>
          <div class="form-group">
            <label class="form-label">Or paste HTML containing &lt;article class="flashcard"&gt;</label>
            <textarea class="form-textarea" id="impHtml" rows="7" placeholder="Paste full HTML or flashcard &lt;article&gt; blocks..."></textarea>
          </div>
        `;
        document.getElementById("impHtmlFile").addEventListener("change", async (e) => {
          const f = e.target.files[0];
          if (f) document.getElementById("impHtml").value = await f.text();
        });
      }
    }

    openModal(
      `Import into ${grp.name}`,
      `
      <div class="import-tabs">
        <button type="button" class="import-tab active" data-imp-tab="text">Quick Text</button>
        <button type="button" class="import-tab" data-imp-tab="json">JSON</button>
        <button type="button" class="import-tab" data-imp-tab="html">HTML Template</button>
      </div>
      <div id="impErr" class="form-error" hidden></div>
      <div id="importTabContent"></div>
      <div class="form-actions">
        <button type="button" class="icon-btn" id="impCancel">Cancel</button>
        <button type="button" class="icon-btn primary" id="impSubmit">Import Flashcards</button>
      </div>
      `,
      (body) => {
        renderBody();
        body.querySelector("#impCancel").addEventListener("click", closeModal);
        body.querySelectorAll(".import-tab").forEach((t) => {
          t.addEventListener("click", () => {
            mode = t.dataset.impTab;
            body.querySelectorAll(".import-tab").forEach((x) => x.classList.remove("active"));
            t.classList.add("active");
            body.querySelector("#impErr").hidden = true;
            renderBody();
          });
        });

        body.querySelector("#impSubmit").addEventListener("click", async (e) => {
          const err = body.querySelector("#impErr");
          err.hidden = true;
          e.target.disabled = true;
          try {
            let payload;
            if (mode === "text") {
              const defSub = (document.getElementById("impDefaultSub").value || "General").trim();
              const raw = document.getElementById("impText").value;
              const cards = [];
              for (const line of raw.split(/\r?\n/)) {
                const trimmed = line.trim();
                if (!trimmed) continue;
                const parts = trimmed.split("|").map((p) => p.trim());
                if (parts.length >= 3) {
                  cards.push({
                    subtopic: parts[0] || defSub,
                    question: parts[1],
                    answer: parts.slice(2).join(" | ").replace(/\\n/g, "\n"),
                  });
                } else if (parts.length === 2) {
                  cards.push({
                    subtopic: defSub,
                    question: parts[0],
                    answer: parts[1].replace(/\\n/g, "\n"),
                  });
                }
              }
              if (!cards.length) throw new Error("No valid lines found. Use: Subtopic | Question | Answer");
              payload = { cards };
            } else if (mode === "json") {
              const parsed = JSON.parse(document.getElementById("impJson").value || "[]");
              const cards = Array.isArray(parsed) ? parsed : parsed.cards;
              if (!Array.isArray(cards) || !cards.length) throw new Error("JSON must be an array of cards or { cards: [...] }");
              payload = { cards };
            } else {
              const htmlStr = document.getElementById("impHtml").value.trim();
              if (!htmlStr) throw new Error("Paste or upload an HTML file first");
              payload = { html: htmlStr };
            }

            const res = await api(`/api/groups/${grp.id}/import`, { method: "POST", body: payload });
            state.group.cards.push(...res.cards);
            toast(`Imported ${res.imported} flashcards`);
            closeModal();
            updateGroupView();
          } catch (ex) {
            err.textContent = ex.message;
            err.hidden = false;
            e.target.disabled = false;
          }
        });
      }
    );
  }

  // --- Global Keyboard Shortcuts (from template.html) ---
  document.addEventListener("keydown", (e) => {
    if (!modalRoot.hidden) {
      if (e.key === "Escape") closeModal();
      return;
    }
    if (state.view !== "group" || state.study.mode !== "study") return;
    const tag = (document.activeElement?.tagName || "").toLowerCase();
    if (tag === "input" || tag === "textarea" || tag === "select") return;
    if (e.key === "ArrowRight") stepCard(1);
    else if (e.key === "ArrowLeft") stepCard(-1);
    else if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      flipCurrentCard();
    }
  });

  // --- Boot ---
  async function boot() {
    initTheme();
    try {
      const me = await api("/api/auth/me");
      state.user = me.user;
      state.allowRegistration = me.allow_registration !== false;
    } catch (_) {
      state.user = null;
    }
    await route();
  }

  boot();
})();
