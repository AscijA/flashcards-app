(function () {
  "use strict";

  const AUTO_ADVANCE_KEY = "fc_auto_advance";
  const GROUP_POS_PREFIX = "fc_pos_";

  const COLORS = [
    { key: "primary", label: "Zelena (šumska)" },
    { key: "fungi", label: "Šljiva" },
    { key: "parasite", label: "Tirkizno-zelena" },
    { key: "warn", label: "Oker" },
    { key: "rose", label: "Bordo" },
    { key: "cyan", label: "Petrolej" },
  ];
  const SUBTOPIC_PALETTE = ["primary", "fungi", "parasite", "warn", "cyan", "rose"];

  // Crisp minimalist SVG icons (replaces raw OS emojis in UI chrome)
  function ic(name, cls = "ic") {
    const paths = {
      back: '<path d="M15 18l-6-6 6-6"/>',
      plus: '<path d="M12 5v14M5 12h14"/>',
      list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
      cards: '<rect x="3" y="5" width="14" height="14" rx="2"/><path d="M7 3h12a2 2 0 0 1 2 2v12"/>',
      shuffle: '<path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/>',
      swap: '<path d="M7 16V4m0 0L3 8m4-4 4 4M17 8v12m0 0 4-4m-4 4-4-4"/>',
      sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
      moon: '<path d="M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79z"/>',
      more: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
      user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
      edit: '<path d="M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
      trash: '<path d="M3 6h18M8 6V4h8v2m-9 0v14a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V6"/>',
      share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.59 13.51 6.83 3.98M15.41 6.51l-6.82 3.98"/>',
      globe: '<circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M11.5 3a17 17 0 0 0 0 18M12.5 3a17 17 0 0 1 0 18"/>',
      search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.35-4.35"/>',
      help: '<circle cx="12" cy="12" r="9"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3M12 17h.01"/>',
      zoom: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.35-4.35M11 8v6M8 11h6"/>',
      copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
      check: '<path d="M20 6 9 17l-5-5"/>',
      repeat: '<path d="M17 2l4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
      download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
      upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>',
      tag: '<path d="M20.59 13.41 13.42 20.58a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><path d="M7 7h.01"/>',
      key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="m21 2-9.6 9.6M15.5 7.5l3 3"/>',
      logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
      camera: '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>',
      arrowRight: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
      x: '<path d="M18 6 6 18M6 6l12 12"/>',
    };
    return `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${paths[name] || ""}</svg>`;
  }

  const state = {
    user: null,
    allowRegistration: true,
    pendingPath: null,
    view: "loading", // auth | dashboard | subject | group | queue
    dashboard: null,
    subject: null,
    group: null,
    queue: null,
    autoAdvance: localStorage.getItem(AUTO_ADVANCE_KEY) !== "false",
    study: {
      mode: "study",
      statusFilter: "all", // all | due | review | known | unmarked
      subtopic: "all",
      search: "",
      reversed: false,
      currentIndex: 0,
      flippedIds: new Set(),
      quizPicks: new Map(), // cardId -> option index
      shuffledOrder: null,
    },
  };

  const appRoot = document.getElementById("app");
  const modalDialog = document.getElementById("modalDialog");
  const modalTitle = document.getElementById("modalTitle");
  const modalBody = document.getElementById("modalBody");
  const modalCloseBtn = document.getElementById("modalCloseBtn");
  const toastRoot = document.getElementById("toastRoot");

  // --- Color Scheme (Modern Web Guidance: dark-mode-toggle) ---
  const colorSchemeMeta = document.querySelector('meta[name="color-scheme"]');
  const darkMedia = window.matchMedia("(prefers-color-scheme: dark)");

  function getStoredScheme() {
    try {
      const v = localStorage.getItem("color-scheme");
      return v === "light" || v === "dark" ? v : null;
    } catch (_) {
      return null;
    }
  }

  function getRenderedScheme() {
    return getStoredScheme() || (darkMedia.matches ? "dark" : "light");
  }

  function syncSchemeUI() {
    const stored = getStoredScheme();
    if (colorSchemeMeta) {
      colorSchemeMeta.content = stored || "light dark";
    }
    const isDark = getRenderedScheme() === "dark";
    document.querySelectorAll("[data-theme-toggle]").forEach((btn) => {
      btn.innerHTML = isDark ? ic("sun") : ic("moon");
      btn.setAttribute("aria-label", isDark ? "Prebaci na svijetlu temu" : "Prebaci na tamnu temu");
      btn.title = isDark ? "Svijetla tema" : "Tamna tema";
    });
  }

  function toggleTheme() {
    const target = getRenderedScheme() === "dark" ? "light" : "dark";
    const system = darkMedia.matches ? "dark" : "light";
    try {
      if (target === system) localStorage.removeItem("color-scheme");
      else localStorage.setItem("color-scheme", target);
    } catch (_) {}
    if (colorSchemeMeta) {
      colorSchemeMeta.content = target === system ? "light dark" : target;
    }
    syncSchemeUI();
  }

  darkMedia.addEventListener("change", syncSchemeUI);
  window.addEventListener("storage", (e) => {
    if (e.key === "color-scheme") syncSchemeUI();
  });

  function themeIconHtml() {
    return getRenderedScheme() === "dark" ? ic("sun") : ic("moon");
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

  function bsPlural(n, one, few, many) {
    const abs = Math.abs(Number(n) || 0);
    const mod100 = abs % 100;
    const mod10 = abs % 10;
    if (mod100 >= 11 && mod100 <= 19) return `${n} ${many}`;
    if (mod10 === 1) return `${n} ${one}`;
    if (mod10 >= 2 && mod10 <= 4) return `${n} ${few}`;
    return `${n} ${many}`;
  }

  function pct(known, total) {
    return total ? Math.round((known / total) * 100) : 0;
  }

  function isCardDue(card) {
    if (card.status === "review") return true;
    if (!card.next_review_at) return false;
    const dueMs = Date.parse(card.next_review_at.replace(" ", "T") + "Z");
    return !Number.isNaN(dueMs) && dueMs <= Date.now();
  }

  function formatIntervalBadge(card) {
    if (card.status !== "known" || !card.interval_days) return "";
    return `${card.interval_days}d`;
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
        if (trimmed) out += `<p>${esc(trimmed)}</p>`;
      }
    }
    if (inList) out += "</ul>";
    return out || `<p>${esc(raw)}</p>`;
  }

  function doesOptionMatchAnswer(optionText, answerText) {
    const opt = (optionText || "").trim().toLowerCase();
    const ans = (answerText || "").trim().toLowerCase();
    if (!opt || !ans) return null;
    // Match leading letter prefix like "a)", "b.", "c)"
    const optPrefix = opt.match(/^([a-f])[\)\.\:]\s*/);
    const ansPrefix = ans.match(/^([a-f])[\)\.\:]\s*/);
    if (optPrefix && ansPrefix) return optPrefix[1] === ansPrefix[1];
    // Match bare option text inside answer
    const cleanOpt = opt.replace(/^[a-f][\)\.\:]\s*/, "").trim();
    if (cleanOpt.length >= 3 && ans.includes(cleanOpt)) return true;
    return false;
  }

  function toast(message, isError = false) {
    const el = document.createElement("div");
    el.className = "toast" + (isError ? " error" : "");
    el.textContent = message;
    toastRoot.appendChild(el);
    setTimeout(() => el.remove(), 2900);
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      toast("Link je kopiran");
    } catch (_) {
      const inp = document.createElement("input");
      inp.value = text;
      document.body.appendChild(inp);
      inp.select();
      document.execCommand("copy");
      inp.remove();
      toast("Link je kopiran");
    }
  }

  // --- Saved Position per Group ---
  function saveGroupPosition(groupId) {
    if (!groupId) return;
    try {
      localStorage.setItem(
        GROUP_POS_PREFIX + groupId,
        JSON.stringify({
          mode: state.study.mode,
          statusFilter: state.study.statusFilter,
          subtopic: state.study.subtopic,
          reversed: state.study.reversed,
          currentIndex: state.study.currentIndex,
        })
      );
    } catch (_) {}
  }

  function loadGroupPosition(groupId) {
    try {
      const raw = localStorage.getItem(GROUP_POS_PREFIX + groupId);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  // --- Native <dialog> Modal (Modern Web Guidance) ---
  let modalCleanup = null;

  function openModal(title, contentHtml, onMount, options = {}) {
    modalTitle.textContent = title;
    modalBody.innerHTML = contentHtml;
    modalDialog.classList.toggle("lightbox-dialog", Boolean(options.lightbox));
    if (modalCleanup) modalCleanup();
    modalCleanup = null;
    if (!modalDialog.open) {
      modalDialog.showModal();
    }
    modalCleanup = typeof onMount === "function" ? onMount(modalBody) || null : null;
    const firstInput = modalBody.querySelector("input:not([type=checkbox]):not([type=file]):not([readonly]), textarea, select");
    if (firstInput && !options.noAutofocus) {
      setTimeout(() => firstInput.focus(), 20);
    }
  }

  function closeModal() {
    if (modalDialog.open) modalDialog.close();
  }

  modalCloseBtn.addEventListener("click", closeModal);
  modalDialog.addEventListener("close", () => {
    modalDialog.returnValue = "";
    modalDialog.classList.remove("lightbox-dialog");
    modalBody.innerHTML = "";
    if (modalCleanup) {
      modalCleanup();
      modalCleanup = null;
    }
  });

  // Mandatory light-dismiss fallback for browsers without <dialog closedby="any"> (Safari)
  if (!("closedBy" in HTMLDialogElement.prototype)) {
    const isOutside = (e) => {
      const r = modalDialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    modalDialog.addEventListener("pointerdown", (e) => {
      pressedOutside = isOutside(e);
    });
    modalDialog.addEventListener("pointerup", (e) => {
      if (pressedOutside && isOutside(e)) modalDialog.close();
    });
  }

  function confirmDialog(title, message, confirmLabel, onConfirm) {
    openModal(
      title,
      `
      <p style="margin:0 0 1rem;color:var(--text-muted)">${esc(message)}</p>
      <div class="form-actions">
        <button type="button" class="icon-btn" id="cancelConfirmBtn" autofocus>Otkaži</button>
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
            toast(err.message || "Radnja nije uspjela", true);
            e.target.disabled = false;
          }
        });
      },
      { noAutofocus: true }
    );
  }

  // --- Image Compression & Upload ---
  async function compressImageIfNeeded(file) {
    if (file.type === "image/gif" || file.size <= 350 * 1024) return file;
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
        canvas.getContext("2d").drawImage(img, 0, 0, width, height);
        const outType = file.type === "image/png" ? "image/png" : "image/jpeg";
        canvas.toBlob((blob) => resolve(blob && blob.size < file.size ? blob : file), outType, 0.85);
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
      throw new Error("Odaberi PNG, JPEG, WebP ili GIF sliku");
    }
    const prepared = await compressImageIfNeeded(file);
    if (prepared.size > 5 * 1024 * 1024) {
      throw new Error("Slika je prevelika (maks. 5 MB)");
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
    if (!res.ok) throw new Error(data.error || `Greška pri učitavanju slike (${res.status})`);
    return data.url;
  }

  function openImageLightbox(url, label) {
    let zoom = 1;
    openModal(
      label || "Pregled slike",
      `
      <div class="lightbox-toolbar">
        <span class="form-hint" style="margin:0">Koristi dugmad za uvećanje i pomjeraj sliku prstom.</span>
        <div class="top-actions">
          <button type="button" class="icon-btn small active" data-zoom="1">1×</button>
          <button type="button" class="icon-btn small" data-zoom="2">2×</button>
          <button type="button" class="icon-btn small" data-zoom="3">3×</button>
        </div>
      </div>
      <div class="lightbox-stage">
        <img id="lbImg" class="lightbox-img" src="${esc(url)}" alt="${esc(label || "Slika kartice")}" />
      </div>
      `,
      (body) => {
        const img = body.querySelector("#lbImg");
        body.querySelectorAll("[data-zoom]").forEach((btn) => {
          btn.addEventListener("click", () => {
            zoom = Number(btn.dataset.zoom);
            img.className = "lightbox-img" + (zoom > 1 ? ` zoom-${zoom}` : "");
            body.querySelectorAll("[data-zoom]").forEach((x) => x.classList.toggle("active", Number(x.dataset.zoom) === zoom));
          });
        });
      },
      { lightbox: true, noAutofocus: true }
    );
  }

  // --- API Client ---
  async function api(url, options = {}) {
    const headers = Object.assign({ "X-Requested-With": "fetch" }, options.headers || {});
    if (options.body && typeof options.body !== "string") {
      headers["Content-Type"] = "application/json";
      options.body = JSON.stringify(options.body);
    }
    const res = await fetch(url, { credentials: "same-origin", ...options, headers });
    let data = {};
    try {
      data = await res.json();
    } catch (_) {}
    if (!res.ok) {
      if (res.status === 401 && !url.startsWith("/api/auth/")) {
        state.user = null;
        if (window.location.pathname !== "/login") {
          state.pendingPath = window.location.pathname + window.location.search;
        }
        navigate("/login", true);
      }
      throw new Error(data.error || `Zahtjev nije uspio (${res.status})`);
    }
    return data;
  }

  // --- Router ---
  function navigate(path, replace = false) {
    if (window.location.pathname + window.location.search !== path) {
      if (replace) history.replaceState(null, "", path);
      else history.pushState(null, "", path);
    }
    route();
  }

  window.addEventListener("popstate", () => route());

  async function route() {
    closeAllMenus();
    const path = window.location.pathname;
    const params = new URLSearchParams(window.location.search);

    if (!state.user) {
      if (path !== "/" && path !== "/login") {
        state.pendingPath = path + window.location.search;
      }
      state.view = "auth";
      renderAuth("login");
      return;
    }

    if (path === "/review" || path === "/due") {
      const sid = params.get("subject");
      await loadQueueView(path === "/due" ? "due" : "review", sid ? Number(sid) : null);
      return;
    }

    const groupMatch = path.match(/^\/groups\/(\d+)$/);
    if (groupMatch) {
      const focusCardId = params.get("card") ? Number(params.get("card")) : null;
      await loadGroupView(Number(groupMatch[1]), false, focusCardId);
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
    if (!e.target.closest(".menu-wrap")) closeAllMenus();
  });

  // --- Auth View ---
  function renderAuth(tab = "login") {
    document.title = "Prijava • Kartice";
    const showReg = state.allowRegistration;
    const activeTab = showReg ? tab : "login";

    appRoot.innerHTML = `
      <div class="auth-page">
        <button type="button" class="icon-btn icon-only auth-theme-btn" data-theme-toggle aria-label="Promijeni temu">${themeIconHtml()}</button>
        <div class="auth-card">
          <div class="auth-logo">
            <div class="auth-logo-mark">${ic("cards")}</div>
            <div>
              <h1 class="brand-title">Kartice</h1>
            </div>
          </div>
          <p class="auth-subtitle">Organizuj predmete, ispitne grupe i kartice po podtemama.</p>

          ${
            showReg
              ? `<div class="auth-tabs">
                  <button type="button" class="auth-tab ${activeTab === "login" ? "active" : ""}" data-tab="login">Prijava</button>
                  <button type="button" class="auth-tab ${activeTab === "register" ? "active" : ""}" data-tab="register">Novi račun</button>
                </div>`
              : ""
          }

          <div id="authError" class="form-error" hidden></div>

          <form id="authForm">
            <div class="form-group">
              <label class="form-label" for="authUser">Korisničko ime</label>
              <input id="authUser" class="form-input" name="username" autocomplete="username" required minlength="3" maxlength="32" placeholder="npr. amra" />
            </div>
            <div class="form-group">
              <label class="form-label" for="authPass">Lozinka</label>
              <input id="authPass" class="form-input" type="password" name="password" autocomplete="${activeTab === "login" ? "current-password" : "new-password"}" required minlength="6" placeholder="••••••••" />
              ${activeTab === "register" ? '<div class="form-hint">Minimalno 6 karaktera.</div>' : ""}
            </div>
            <button type="submit" class="icon-btn primary btn-full" id="authSubmitBtn">
              ${activeTab === "login" ? "Prijavi se" : "Kreiraj račun"}
            </button>
          </form>
        </div>
      </div>
    `;

    appRoot.querySelector("[data-theme-toggle]").addEventListener("click", toggleTheme);
    syncSchemeUI();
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
      try {
        const endpoint = activeTab === "register" ? "/api/auth/register" : "/api/auth/login";
        const res = await api(endpoint, {
          method: "POST",
          body: { username: form.username.value.trim(), password: form.password.value },
        });
        state.user = res.user;
        toast(activeTab === "register" ? "Račun je kreiran" : `Dobrodošli, ${res.user.username}`);
        const target = state.pendingPath || "/";
        state.pendingPath = null;
        navigate(target, true);
      } catch (err) {
        errEl.textContent = err.message;
        errEl.hidden = false;
        submitBtn.disabled = false;
      }
    });
  }

  // --- Account Menu & User Guide ---
  function bindAccountMenu() {
    const btn = document.getElementById("accountMenuBtn");
    const menu = document.getElementById("accountMenu");
    if (!btn || !menu) return;
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      menu.hidden = !menu.hidden;
    });
    document.getElementById("guideMenuBtn")?.addEventListener("click", () => {
      menu.hidden = true;
      openUserGuideModal();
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

  function openUserGuideModal() {
    openModal(
      "Korisničko uputstvo",
      `
      <div class="guide-content">
        <div class="guide-block">
          <h3>1. Organizacija gradiva</h3>
          <ul>
            <li><strong>Predmet</strong> — npr. <em>Patologija</em>, <em>Mikrobiologija</em>.</li>
            <li><strong>Grupa</strong> — npr. <em>Ispit 1</em>, <em>Ispit 2</em>, <em>Histopatologija</em>.</li>
            <li><strong>Podteme i kartice</strong> — kartice unutar grupe su organizovane po podtemama. Podtemu možeš preimenovati odjednom u meniju <strong>⋯</strong>, a karticu možeš premjestiti u drugu grupu pri uređivanju.</li>
          </ul>
        </div>

        <div class="guide-block">
          <h3>2. Brzo učenje i pametno ponavljanje</h3>
          <ul>
            <li>Dodirni karticu da prikažeš ili sakriješ odgovor. Kod kartica sa ponuđenim opcijama klikni na odgovor da odmah provjeriš tačnost.</li>
            <li>Na poleđini izaberi: <strong>Ponovi</strong> (ostaje za ponavljanje), <strong>Znam</strong> (sljedeće ponavljanje za 1–30 dana) ili <strong>Lako</strong> (duži razmak).</li>
            <li>Aplikacija automatski prelazi na sljedeću karticu (može se uključiti/isključiti u <strong>⋯</strong>) i pamti tačno gdje si stao/la u svakoj grupi.</li>
            <li>Dugme <strong>Obrni strane</strong> u <strong>⋯</strong> mijenja Pitanje i Odgovor.</li>
            <li><strong>Mobitel:</strong> prevuci lijevo/desno. <strong>Računar:</strong> <span class="guide-kbd">←</span> <span class="guide-kbd">→</span>, <span class="guide-kbd">Space</span> okreni, <span class="guide-kbd">1</span> Znam, <span class="guide-kbd">2</span> Ponovi, <span class="guide-kbd">3</span> Lako, <span class="guide-kbd">R</span> obrni.</li>
          </ul>
        </div>

        <div class="guide-block">
          <h3>3. Slike i uređivanje</h3>
          <ul>
            <li>Svaka kartica može imati <strong>tekst, sliku ili oboje</strong> na prednjoj i zadnjoj strani.</li>
            <li>Dodirni <strong>direktno na sliku</strong> da otvoriš uvećani prikaz (1× / 2× / 3×) za detalje preparata.</li>
            <li>Pri dodavanju kartice možeš slikati kamerom, izabrati iz galerije ili zalijepiti sa <span class="guide-kbd">Ctrl+V</span>.</li>
          </ul>
        </div>

        <div class="guide-block">
          <h3>4. Dijeljenje, pretraga i offline izvoz</h3>
          <ul>
            <li>Polje za pretragu na početnoj stranici pretražuje sve tvoje i javne kartice odjednom, a klik na karticu <strong>Za ponoviti</strong> pokreće brzu sesiju ponavljanja.</li>
            <li>Uključi <strong>Javno</strong> na predmetu ili grupi da ga podijeliš s kolegama — svako ima svoj nezavisan napredak, a dugme <strong>Kopiraj sebi</strong> pravi vlastitu kopiju.</li>
            <li>U meniju <strong>⋯</strong> unutar grupe imaš masovni uvoz (tekst, JSON sa slikama, HTML) i izvoz u JSON ili offline HTML fajl.</li>
            <li><strong>Mobitel:</strong> u browseru izaberi <em>Dodaj na početni ekran</em> da aplikacija radi preko cijelog ekrana sa svojom ikonicom.</li>
          </ul>
        </div>
      </div>

      <div class="form-actions">
        <button type="button" class="icon-btn primary" id="guideCloseOk">Zatvori</button>
      </div>
      `,
      (body) => {
        body.querySelector("#guideCloseOk").addEventListener("click", closeModal);
      },
      { noAutofocus: true }
    );
  }

  function openChangePasswordModal() {
    openModal(
      "Promjena lozinke",
      `
      <div id="pwErr" class="form-error" hidden></div>
      <form id="pwForm">
        <div class="form-group">
          <label class="form-label">Trenutna lozinka</label>
          <input class="form-input" type="password" name="current_password" required />
        </div>
        <div class="form-group">
          <label class="form-label">Nova lozinka</label>
          <input class="form-input" type="password" name="new_password" required minlength="6" />
        </div>
        <div class="form-actions">
          <button type="button" class="icon-btn" id="pwCancel">Otkaži</button>
          <button type="submit" class="icon-btn primary">Sačuvaj lozinku</button>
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
            toast("Lozinka je promijenjena");
            closeModal();
          } catch (ex) {
            err.textContent = ex.message;
            err.hidden = false;
          }
        });
      }
    );
  }

  // --- Share Modal ---
  function openShareModal(kind, item, onChanged) {
    const isSubject = kind === "subject";
    const shareUrl = `${window.location.origin}/${isSubject ? "subjects" : "groups"}/${item.id}`;
    let isPublic = Boolean(item.is_public);

    openModal(
      `Dijeljenje — ${item.name}`,
      `
      <p style="margin:0 0 0.85rem;color:var(--text-muted);font-size:.9rem">
        ${
          isSubject
            ? "Kada je predmet javan, svi prijavljeni korisnici mogu učiti njegove grupe sa vlastitim napretkom ili ga kopirati sebi."
            : "Kada je grupa javna, svi prijavljeni korisnici mogu učiti njene kartice sa vlastitim napretkom ili je kopirati sebi."
        }
      </p>
      <label class="toggle-row">
        <div>
          <strong style="display:block;font-size:.94rem" id="shareStateTitle">${isPublic ? "Javno (podijeljeno)" : "Privatno (samo za tebe)"}</strong>
          <span class="form-hint" style="margin:0">Vidljivo drugim korisnicima pod Podijeljeni špilovi</span>
        </div>
        <input type="checkbox" id="sharePublicToggle" ${isPublic ? "checked" : ""} />
      </label>

      <div id="shareLinkWrap" ${isPublic ? "" : "hidden"}>
        <div class="form-hint" style="margin-block-start:0.8rem">Direktni link:</div>
        <div class="share-link-box">
          <input class="form-input" id="shareLinkInput" readonly value="${esc(shareUrl)}" />
          <button type="button" class="icon-btn primary" id="copyShareLinkBtn">Kopiraj</button>
        </div>
      </div>

      <div class="form-actions">
        <button type="button" class="icon-btn" id="shareCloseBtn">Zatvori</button>
      </div>
      `,
      (body) => {
        const toggle = body.querySelector("#sharePublicToggle");
        const titleEl = body.querySelector("#shareStateTitle");
        const linkWrap = body.querySelector("#shareLinkWrap");

        toggle.addEventListener("change", async () => {
          const next = toggle.checked;
          toggle.disabled = true;
          try {
            const url = isSubject ? `/api/subjects/${item.id}/visibility` : `/api/groups/${item.id}/visibility`;
            await api(url, { method: "PATCH", body: { is_public: next } });
            isPublic = next;
            item.is_public = next;
            titleEl.textContent = next ? "Javno (podijeljeno)" : "Privatno (samo za tebe)";
            linkWrap.hidden = !next;
            toast(next ? "Sada je javno i podijeljeno" : "Postavljeno kao privatno");
            if (onChanged) await onChanged();
          } catch (ex) {
            toggle.checked = !next;
            toast(ex.message, true);
          } finally {
            toggle.disabled = false;
          }
        });

        body.querySelector("#copyShareLinkBtn").addEventListener("click", () => copyText(shareUrl));
        body.querySelector("#shareCloseBtn").addEventListener("click", closeModal);
      },
      { noAutofocus: true }
    );
  }

  // --- Dashboard View ---
  async function loadDashboardView() {
    state.view = "dashboard";
    document.title = "Pregled • Kartice";
    try {
      state.dashboard = await api("/api/dashboard");
      renderDashboard();
    } catch (err) {
      toast(err.message, true);
    }
  }

  function renderDashboard() {
    const { stats, subjects, recent_groups: recent, shared_subjects: shared = [] } = state.dashboard;
    const mastery = pct(stats.known_cards, stats.total_cards);
    const dueCount = stats.due_cards || stats.review_cards || 0;

    appRoot.innerHTML = `
      <header class="topbar">
        <div class="topbar-inner">
          <div class="brand-row">
            <div class="brand-left">
              <div class="brand-text">
                <h1 class="brand-title">Kartice</h1>
                <div class="brand-sub">${esc(state.user.username)}</div>
              </div>
            </div>
            <div class="top-actions">
              <button type="button" class="icon-btn primary" id="newSubjectTopBtn">${ic("plus")} Predmet</button>
              <button type="button" class="icon-btn icon-only" id="guideTopBtn" title="Korisničko uputstvo" aria-label="Korisničko uputstvo">${ic("help")}</button>
              <button type="button" class="icon-btn icon-only" data-theme-toggle aria-label="Promijeni temu">${themeIconHtml()}</button>
              <div class="menu-wrap">
                <button type="button" class="icon-btn icon-only" id="accountMenuBtn" title="Račun" aria-label="Račun">${ic("user")}</button>
                <div class="dropdown-menu" id="accountMenu" hidden>
                  <button type="button" class="dropdown-item" id="guideMenuBtn"><span class="dropdown-item-left">${ic("help")} Korisničko uputstvo</span></button>
                  <button type="button" class="dropdown-item" id="changePwBtn"><span class="dropdown-item-left">${ic("key")} Promijeni lozinku</span></button>
                  <div class="dropdown-sep"></div>
                  <button type="button" class="dropdown-item danger" id="logoutBtn"><span class="dropdown-item-left">${ic("logout")} Odjavi se</span></button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </header>

      <main class="container">
        <div class="global-search-wrap">
          <div class="search-field">
            <span class="search-icon">${ic("search")}</span>
            <input type="search" id="globalSearchInput" class="search-input" placeholder="Pretraži sve kartice, pojmove i podteme…" autocomplete="off" />
          </div>
          <div id="globalSearchResults" class="search-results-panel" hidden></div>
        </div>

        <section class="stats-grid">
          <div class="stat-card">
            <div class="stat-label">Predmeti</div>
            <div class="stat-value">${stats.total_subjects}</div>
            <div class="stat-sub">${bsPlural(stats.total_groups, "grupa", "grupe", "grupa")}</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Kartice</div>
            <div class="stat-value">${stats.total_cards}</div>
            <div class="stat-sub">U tvojim grupama</div>
          </div>
          <div class="stat-card success">
            <div class="stat-label">Naučeno</div>
            <div class="stat-value">${mastery}%</div>
            <div class="stat-sub tabular">${stats.known_cards} / ${stats.total_cards}</div>
          </div>
          <button type="button" class="stat-card warn ${dueCount ? "interactive" : ""}" id="quickReviewBtn" ${dueCount ? "" : "disabled"}>
            <div class="stat-label">Za ponoviti</div>
            <div class="stat-value">${dueCount}</div>
            <div class="stat-sub">${dueCount ? `<span class="stat-cta">Pokreni ponavljanje ${ic("arrowRight", "ic ic-sm")}</span>` : "Sve naučeno za danas"}</div>
          </button>
        </section>

        ${
          recent.length
            ? `
          <div class="section-header">
            <h2 class="section-title">Nastavi učiti</h2>
          </div>
          <section class="recent-grid">
            ${recent
              .map((g) => {
                const p = pct(g.known_count, g.card_count);
                return `
                  <article class="recent-card accent-${esc(g.subject_color)}" data-open-group="${g.id}">
                    <div class="recent-subject">
                      <span>${esc(g.subject_name)}</span>
                      ${!g.is_owner ? `<span>@${esc(g.owner_username)}</span>` : ""}
                    </div>
                    <h3 class="recent-name">${esc(g.name)}</h3>
                    <div class="entity-meta">
                      <span>${bsPlural(g.card_count, "kartica", "kartice", "kartica")}</span>
                      ${g.review_count ? `<span class="pill warn">${g.review_count} ponovi</span>` : ""}
                    </div>
                    <div class="mini-progress">
                      <div class="progress-bar"><div class="progress-fill" style="inline-size:${p}%"></div></div>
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
          <h2 class="section-title">Moji predmeti</h2>
        </div>

        ${
          subjects.length
            ? `
          <section class="cards-grid">
            ${subjects
              .map((s) => {
                const p = pct(s.known_count, s.card_count);
                const sharedBadge = s.is_public
                  ? `<span class="pill public">Javno</span>`
                  : s.public_group_count > 0
                  ? `<span class="pill public">${bsPlural(s.public_group_count, "javna grupa", "javne grupe", "javnih grupa")}</span>`
                  : "";
                return `
                  <article class="entity-card accent-${esc(s.color)}" data-open-subject="${s.id}">
                    <div class="entity-top">
                      <div>
                        <h3 class="entity-title">${esc(s.name)}</h3>
                        ${s.description ? `<p class="entity-desc">${esc(s.description)}</p>` : ""}
                      </div>
                      <div class="entity-actions">
                        <button type="button" class="card-mini-btn" data-share-subject="${s.id}" title="Dijeljenje" aria-label="Dijeljenje">${s.is_public ? ic("globe") : ic("share")}</button>
                        <button type="button" class="card-mini-btn" data-edit-subject="${s.id}" title="Uredi predmet" aria-label="Uredi predmet">${ic("edit")}</button>
                        <button type="button" class="card-mini-btn danger" data-delete-subject="${s.id}" title="Obriši predmet" aria-label="Obriši predmet">${ic("trash")}</button>
                      </div>
                    </div>
                    <div class="entity-meta">
                      <span class="pill accent">${bsPlural(s.group_count, "grupa", "grupe", "grupa")}</span>
                      <span class="pill">${bsPlural(s.card_count, "kartica", "kartice", "kartica")}</span>
                      ${sharedBadge}
                      ${s.due_count ? `<span class="pill warn">${s.due_count} za ponoviti</span>` : ""}
                    </div>
                    <div class="mini-progress">
                      <div class="progress-bar"><div class="progress-fill" style="inline-size:${p}%"></div></div>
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
            <h3>Još nema predmeta</h3>
            <p>Kreiraj predmet (npr. Patologija ili Mikrobiologija), pa dodaj ispitne grupe i kartice.</p>
            <button type="button" class="icon-btn primary" id="emptyNewSubjectBtn">${ic("plus")} Kreiraj prvi predmet</button>
          </div>
        `
        }

        <div class="section-header">
          <h2 class="section-title">Podijeljeni špilovi drugih korisnika</h2>
        </div>

        ${
          shared.length
            ? `
          <section class="cards-grid">
            ${shared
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
                        <button type="button" class="icon-btn small" data-clone-subject="${s.id}" title="Kopiraj na svoj račun">${ic("copy", "ic ic-sm")} Kopiraj</button>
                      </div>
                    </div>
                    <div class="entity-meta">
                      <span class="pill public">@${esc(s.owner_username)}</span>
                      <span class="pill accent">${bsPlural(s.group_count, "grupa", "grupe", "grupa")}</span>
                      <span class="pill">${bsPlural(s.card_count, "kartica", "kartice", "kartica")}</span>
                      ${s.review_count ? `<span class="pill warn">${s.review_count} ponovi</span>` : ""}
                    </div>
                    <div class="mini-progress">
                      <div class="progress-bar"><div class="progress-fill" style="inline-size:${p}%"></div></div>
                      <span>Tvoj napredak: ${s.known_count}/${s.card_count} (${p}%)</span>
                    </div>
                  </article>
                `;
              })
              .join("")}
          </section>
        `
            : `
          <div class="empty-state" style="padding:1.35rem 1rem">
            <p style="margin:0">Trenutno nema javnih predmeta od drugih korisnika. Uključi opciju <strong>Javno</strong> na bilo kojem predmetu ili grupi da ga podijeliš s kolegama.</p>
          </div>
        `
        }
      </main>
    `;

    appRoot.querySelector("[data-theme-toggle]").addEventListener("click", toggleTheme);
    syncSchemeUI();
    bindAccountMenu();

    document.getElementById("newSubjectTopBtn").addEventListener("click", () => openSubjectModal());
    document.getElementById("guideTopBtn").addEventListener("click", () => openUserGuideModal());
    document.getElementById("emptyNewSubjectBtn")?.addEventListener("click", () => openSubjectModal());

    if (dueCount > 0) {
      document.getElementById("quickReviewBtn").addEventListener("click", () => navigate("/due"));
    }

    // Global Search
    const gsInput = document.getElementById("globalSearchInput");
    const gsResults = document.getElementById("globalSearchResults");
    let gsTimer = null;
    gsInput.addEventListener("input", () => {
      const q = gsInput.value.trim();
      clearTimeout(gsTimer);
      if (q.length < 2) {
        gsResults.hidden = true;
        gsResults.innerHTML = "";
        return;
      }
      gsTimer = setTimeout(async () => {
        try {
          const { results } = await api(`/api/search?q=${encodeURIComponent(q)}`);
          if (!results.length) {
            gsResults.innerHTML = `<div class="search-result-item" style="cursor:default;color:var(--text-muted)">Nema pronađenih kartica za „${esc(q)}“.</div>`;
          } else {
            gsResults.innerHTML = results
              .map(
                (r) => `
                <button type="button" class="search-result-item" data-jump-group="${r.group_id}" data-jump-card="${r.id}">
                  <div class="search-result-meta">
                    <span class="pill accent accent-${esc(r.subject_color)}">${esc(r.subject_name)}</span>
                    <span>${esc(r.group_name)}</span>
                    <span>• ${esc(r.subtopic || "Opšte")}</span>
                    ${!r.is_owner ? `<span>(@${esc(r.owner_username)})</span>` : ""}
                  </div>
                  <div class="search-result-q">${esc(r.question || (r.has_image ? "[Slikovna kartica]" : ""))}</div>
                  <div class="search-result-a">${esc(r.answer || "")}</div>
                </button>
              `
              )
              .join("");
            gsResults.querySelectorAll("[data-jump-group]").forEach((btn) => {
              btn.addEventListener("click", () => {
                navigate(`/groups/${btn.dataset.jumpGroup}?card=${btn.dataset.jumpCard}`);
              });
            });
          }
          gsResults.hidden = false;
        } catch (_) {}
      }, 220);
    });

    appRoot.querySelectorAll("[data-open-group]").forEach((el) => {
      el.addEventListener("click", () => navigate(`/groups/${el.dataset.openGroup}`));
    });

    appRoot.querySelectorAll("[data-open-subject]").forEach((el) => {
      el.addEventListener("click", (e) => {
        if (e.target.closest("button")) return;
        navigate(`/subjects/${el.dataset.openSubject}`);
      });
    });

    appRoot.querySelectorAll("[data-share-subject]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const subj = subjects.find((x) => x.id === Number(btn.dataset.shareSubject));
        if (subj) openShareModal("subject", subj, () => loadDashboardView());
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
          "Obriši predmet",
          `Obrisati „${subj.name}“ zajedno sa svim grupama i karticama? Ova radnja se ne može poništiti.`,
          "Obriši",
          async () => {
            await api(`/api/subjects/${subj.id}`, { method: "DELETE" });
            toast("Predmet je obrisan");
            await loadDashboardView();
          }
        );
      });
    });

    appRoot.querySelectorAll("[data-clone-subject]").forEach((btn) => {
      btn.addEventListener("click", async (e) => {
        e.stopPropagation();
        btn.disabled = true;
        try {
          const cloned = await api(`/api/subjects/${btn.dataset.cloneSubject}/clone`, { method: "POST", body: {} });
          toast(`Kopirano u tvoje predmete: ${cloned.name}`);
          await loadDashboardView();
        } catch (err) {
          toast(err.message, true);
          btn.disabled = false;
        }
      });
    });
  }

  function openSubjectModal(existing = null, onSaved = null) {
    let selectedColor = existing?.color || "primary";
    openModal(
      existing ? "Uredi predmet" : "Novi predmet",
      `
      <div id="subjErr" class="form-error" hidden></div>
      <form id="subjForm">
        <div class="form-group">
          <label class="form-label">Naziv predmeta</label>
          <input class="form-input" name="name" required maxlength="120" value="${esc(existing?.name || "")}" placeholder="npr. Mikrobiologija, Patologija…" />
        </div>
        <div class="form-group">
          <label class="form-label">Opis (opcionalno)</label>
          <input class="form-input" name="description" maxlength="400" value="${esc(existing?.description || "")}" placeholder="npr. 4. semestar" />
        </div>
        <div class="form-group">
          <label class="form-label">Boja predmeta</label>
          <div class="color-swatches">
            ${COLORS.map(
              (c) => `<button type="button" class="color-swatch accent-${c.key} ${selectedColor === c.key ? "selected" : ""}" data-color="${c.key}" title="${c.label}" aria-label="${c.label}"></button>`
            ).join("")}
          </div>
        </div>
        <div class="form-group">
          <label class="toggle-row">
            <div>
              <strong style="display:block;font-size:.9rem">Javno (podijeli sa kolegama)</strong>
              <span class="form-hint" style="margin:0">Ostali korisnici mogu učiti ili kopirati ovaj predmet</span>
            </div>
            <input type="checkbox" name="is_public" ${existing?.is_public ? "checked" : ""} />
          </label>
        </div>
        <div class="form-actions">
          <button type="button" class="icon-btn" id="subjCancel">Otkaži</button>
          <button type="submit" class="icon-btn primary">${existing ? "Sačuvaj izmjene" : "Kreiraj predmet"}</button>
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
            is_public: e.target.is_public.checked,
          };
          try {
            if (existing) {
              await api(`/api/subjects/${existing.id}`, { method: "PUT", body: payload });
              toast("Predmet je ažuriran");
            } else {
              await api("/api/subjects", { method: "POST", body: payload });
              toast("Predmet je kreiran");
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

  // --- Subject View ---
  async function loadSubjectView(subjectId) {
    state.view = "subject";
    try {
      state.subject = await api(`/api/subjects/${subjectId}`);
      document.title = `${state.subject.name} • Kartice`;
      renderSubject();
    } catch (err) {
      toast(err.message, true);
      navigate("/", true);
    }
  }

  function renderSubject() {
    const subj = state.subject;
    const isOwner = Boolean(subj.is_owner);
    const groups = subj.groups || [];
    const totalCards = groups.reduce((acc, g) => acc + g.card_count, 0);
    const knownCards = groups.reduce((acc, g) => acc + g.known_count, 0);
    const dueCards = groups.reduce((acc, g) => acc + (g.due_count || g.review_count || 0), 0);
    const p = pct(knownCards, totalCards);

    appRoot.innerHTML = `
      <header class="topbar">
        <div class="topbar-inner">
          <div class="brand-row">
            <div class="brand-left">
              <button type="button" class="icon-btn icon-only" id="backDashBtn" title="Nazad na pregled" aria-label="Nazad">${ic("back")}</button>
              <div class="brand-text">
                <h1 class="brand-title">${esc(subj.name)}</h1>
                <div class="brand-sub">
                  ${isOwner ? esc(subj.description || `${bsPlural(groups.length, "grupa", "grupe", "grupa")} • ${bsPlural(totalCards, "kartica", "kartice", "kartica")}`) : `Podijeljeno od @${esc(subj.owner_username)}`}
                </div>
              </div>
            </div>
            <div class="top-actions">
              ${
                isOwner
                  ? `
                <button type="button" class="icon-btn primary" id="newGroupTopBtn">${ic("plus")} Grupa</button>
                <button type="button" class="icon-btn ${subj.is_public ? "active" : ""}" id="shareSubjBtn">${subj.is_public ? ic("globe") : ic("share")} ${subj.is_public ? "Javno" : "Podijeli"}</button>
                <button type="button" class="icon-btn icon-only" id="editSubjBtn" title="Uredi predmet" aria-label="Uredi predmet">${ic("edit")}</button>
              `
                  : `
                <button type="button" class="icon-btn primary" id="cloneSubjTopBtn">${ic("copy")} Kopiraj sebi</button>
              `
              }
              <button type="button" class="icon-btn icon-only" data-theme-toggle aria-label="Promijeni temu">${themeIconHtml()}</button>
            </div>
          </div>
        </div>
      </header>

      <main class="container">
        <section class="summary-banner accent-${esc(subj.color)}">
          <div class="summary-row">
            <div class="entity-meta">
              <span class="pill accent">${bsPlural(groups.length, "grupa", "grupe", "grupa")}</span>
              <span class="pill">${bsPlural(totalCards, "kartica", "kartice", "kartica")}</span>
              <span class="pill success">${knownCards} naučeno</span>
              ${subj.is_public ? `<span class="pill public">Javno</span>` : ""}
              ${!isOwner ? `<span class="pill public">@${esc(subj.owner_username)}</span>` : ""}
            </div>
            <div style="display:flex;align-items:center;gap:.65rem">
              ${dueCards ? `<button type="button" class="icon-btn small" id="subjectReviewBtn">${ic("repeat", "ic ic-sm")} Ponovi (${dueCards})</button>` : ""}
              <strong class="tabular" style="font-size:.86rem;color:var(--text-muted)">${p}%</strong>
            </div>
          </div>
          <div class="progress-bar"><div class="progress-fill" style="inline-size:${p}%"></div></div>
        </section>

        <div class="section-header">
          <h2 class="section-title">Grupe kartica</h2>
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
                        ${
                          isOwner
                            ? `
                          <button type="button" class="card-mini-btn" data-share-group="${g.id}" title="Dijeljenje" aria-label="Dijeljenje">${g.effective_public ? ic("globe") : ic("share")}</button>
                          <button type="button" class="card-mini-btn" data-edit-group="${g.id}" title="Uredi grupu" aria-label="Uredi grupu">${ic("edit")}</button>
                          <button type="button" class="card-mini-btn danger" data-delete-group="${g.id}" title="Obriši grupu" aria-label="Obriši grupu">${ic("trash")}</button>
                        `
                            : `
                          <button type="button" class="icon-btn small" data-clone-group="${g.id}">${ic("copy", "ic ic-sm")} Kopiraj</button>
                        `
                        }
                      </div>
                    </div>
                    <div class="entity-meta">
                      <span class="pill">${bsPlural(g.card_count, "kartica", "kartice", "kartica")}</span>
                      <span class="pill">${bsPlural(g.subtopic_count, "podtema", "podteme", "podtema")}</span>
                      ${g.effective_public ? `<span class="pill public">Javno</span>` : ""}
                      ${g.due_count ? `<span class="pill warn">${g.due_count} za ponoviti</span>` : ""}
                    </div>
                    <div class="mini-progress">
                      <div class="progress-bar"><div class="progress-fill" style="inline-size:${gp}%"></div></div>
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
            <h3>Još nema grupa u predmetu ${esc(subj.name)}</h3>
            <p>${isOwner ? 'Kreiraj grupe kao što su „Ispit 1“, „Ispit 2“ ili „Parcijala“ da organizuješ kartice.' : "Vlasnik još nije dodao javne grupe u ovaj predmet."}</p>
            ${isOwner ? `<button type="button" class="icon-btn primary" id="emptyNewGroupBtn">${ic("plus")} Kreiraj prvu grupu</button>` : ""}
          </div>
        `
        }
      </main>
    `;

    appRoot.querySelector("[data-theme-toggle]").addEventListener("click", toggleTheme);
    syncSchemeUI();
    document.getElementById("backDashBtn").addEventListener("click", () => navigate("/"));
    document.getElementById("subjectReviewBtn")?.addEventListener("click", () => navigate(`/due?subject=${subj.id}`));

    if (isOwner) {
      document.getElementById("editSubjBtn").addEventListener("click", () =>
        openSubjectModal(subj, () => loadSubjectView(subj.id))
      );
      document.getElementById("shareSubjBtn").addEventListener("click", () =>
        openShareModal("subject", subj, () => loadSubjectView(subj.id))
      );
      document.getElementById("newGroupTopBtn").addEventListener("click", () => openGroupModal(subj.id));
      document.getElementById("emptyNewGroupBtn")?.addEventListener("click", () => openGroupModal(subj.id));
    } else {
      document.getElementById("cloneSubjTopBtn").addEventListener("click", async (e) => {
        e.target.disabled = true;
        try {
          const cloned = await api(`/api/subjects/${subj.id}/clone`, { method: "POST", body: {} });
          toast(`Kopirano na tvoj račun: ${cloned.name}`);
          navigate(`/subjects/${cloned.id}`);
        } catch (err) {
          toast(err.message, true);
          e.target.disabled = false;
        }
      });
    }

    appRoot.querySelectorAll("[data-open-group]").forEach((el) => {
      el.addEventListener("click", (e) => {
        if (e.target.closest("button")) return;
        navigate(`/groups/${el.dataset.openGroup}`);
      });
    });

    appRoot.querySelectorAll("[data-share-group]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const grp = groups.find((x) => x.id === Number(btn.dataset.shareGroup));
        if (grp) openShareModal("group", grp, () => loadSubjectView(subj.id));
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
          "Obriši grupu",
          `Obrisati „${grp.name}“ i sve njene kartice (${grp.card_count})?`,
          "Obriši",
          async () => {
            await api(`/api/groups/${grp.id}`, { method: "DELETE" });
            toast("Grupa je obrisana");
            await loadSubjectView(subj.id);
          }
        );
      });
    });

    appRoot.querySelectorAll("[data-clone-group]").forEach((btn) => {
      btn.addEventListener("click", async (e) => {
        e.stopPropagation();
        btn.disabled = true;
        try {
          const cloned = await api(`/api/groups/${btn.dataset.cloneGroup}/clone`, { method: "POST", body: {} });
          toast(`Grupa kopirana na tvoj račun: ${cloned.name}`);
          navigate(`/groups/${cloned.id}`);
        } catch (err) {
          toast(err.message, true);
          btn.disabled = false;
        }
      });
    });
  }

  function openGroupModal(subjectId, existing = null, onSaved = null) {
    openModal(
      existing ? "Uredi grupu" : "Nova grupa",
      `
      <div id="grpErr" class="form-error" hidden></div>
      <form id="grpForm">
        <div class="form-group">
          <label class="form-label">Naziv grupe</label>
          <input class="form-input" name="name" required maxlength="120" value="${esc(existing?.name || "")}" placeholder="npr. Ispit 1, Ispit 2, Gljive…" />
        </div>
        <div class="form-group">
          <label class="form-label">Opis (opcionalno)</label>
          <input class="form-input" name="description" maxlength="400" value="${esc(existing?.description || "")}" placeholder="npr. Poglavlja 1–4" />
        </div>
        <div class="form-group">
          <label class="toggle-row">
            <div>
              <strong style="display:block;font-size:.9rem">Javno (podijeli ovu grupu)</strong>
              <span class="form-hint" style="margin:0">Ostali korisnici mogu učiti ili kopirati ovu grupu</span>
            </div>
            <input type="checkbox" name="is_public" ${existing?.is_public ? "checked" : ""} />
          </label>
        </div>
        <div class="form-actions">
          <button type="button" class="icon-btn" id="grpCancel">Otkaži</button>
          <button type="submit" class="icon-btn primary">${existing ? "Sačuvaj izmjene" : "Kreiraj grupu"}</button>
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
            is_public: e.target.is_public.checked,
          };
          try {
            if (existing) {
              await api(`/api/groups/${existing.id}`, { method: "PUT", body: payload });
              toast("Grupa je ažurirana");
            } else {
              await api(`/api/subjects/${subjectId}/groups`, { method: "POST", body: payload });
              toast("Grupa je kreirana");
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

  // --- Quick Review / Due Queue View (/review, /due) ---
  async function loadQueueView(mode = "due", subjectId = null) {
    state.view = "queue";
    state.study = {
      mode: "study",
      statusFilter: "all",
      subtopic: "all",
      search: "",
      reversed: false,
      currentIndex: 0,
      flippedIds: new Set(),
      quizPicks: new Map(),
      shuffledOrder: null,
    };
    try {
      const url = `/api/study/${mode}${subjectId ? `?subject_id=${subjectId}` : ""}`;
      state.queue = await api(url);
      const title = state.queue.subject_name
        ? `Ponavljanje — ${state.queue.subject_name}`
        : mode === "due"
        ? "Danas za ponoviti"
        : "Označeno za ponoviti";
      document.title = `${title} • Kartice`;
      renderQueueShell(title);
      updateQueueView();
    } catch (err) {
      toast(err.message, true);
      navigate("/", true);
    }
  }

  function renderQueueShell(title) {
    document.body.dataset.mode = "study";
    const backUrl = state.queue.subject_id ? `/subjects/${state.queue.subject_id}` : "/";

    appRoot.innerHTML = `
      <header class="topbar">
        <div class="topbar-inner">
          <div class="brand-row">
            <div class="brand-left">
              <button type="button" class="icon-btn icon-only" id="queueBackBtn" title="Nazad" aria-label="Nazad">${ic("back")}</button>
              <div class="brand-text">
                <h1 class="brand-title">${esc(title)}</h1>
                <div class="brand-sub" id="queueSubtitle">Brza sesija ponavljanja</div>
              </div>
            </div>
            <div class="top-actions">
              <button type="button" class="icon-btn icon-only" id="queueSwapBtn" title="Obrni strane (R)" aria-label="Obrni strane">${ic("swap")}</button>
              <button type="button" class="icon-btn icon-only" id="queueShuffleBtn" title="Izmiješaj" aria-label="Izmiješaj">${ic("shuffle")}</button>
              <button type="button" class="icon-btn icon-only" data-theme-toggle aria-label="Promijeni temu">${themeIconHtml()}</button>
            </div>
          </div>
        </div>
      </header>

      <main class="container study-container">
        <div id="studyFlags" class="study-flags-row" hidden></div>
        <div class="progress-wrap">
          <span id="positionLabel">0 kartica</span>
          <div class="progress-bar"><div class="progress-fill" id="progressFill"></div></div>
          <span id="knownCountLabel">Preostalo: 0</span>
        </div>

        <div id="emptyState" class="empty-state" hidden></div>
        <section class="cards-list" id="cardsContainer"></section>

        <nav class="study-nav" id="studyNav">
          <button type="button" class="nav-btn" id="prevBtn">← Prethodna</button>
          <button type="button" class="nav-btn primary" id="flipBtn">Okreni</button>
          <button type="button" class="nav-btn" id="nextBtn">Sljedeća →</button>
        </nav>
      </main>
    `;

    appRoot.querySelector("[data-theme-toggle]").addEventListener("click", toggleTheme);
    syncSchemeUI();
    document.getElementById("queueBackBtn").addEventListener("click", () => navigate(backUrl));
    document.getElementById("queueSwapBtn").addEventListener("click", () => {
      state.study.reversed = !state.study.reversed;
      document.getElementById("queueSwapBtn").classList.toggle("active", state.study.reversed);
      updateQueueView();
    });
    document.getElementById("queueShuffleBtn").addEventListener("click", () => {
      const cards = state.queue.cards;
      for (let i = cards.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [cards[i], cards[j]] = [cards[j], cards[i]];
      }
      state.study.currentIndex = 0;
      state.study.flippedIds.clear();
      toast("Kartice su izmiješane");
      updateQueueView();
    });
    document.getElementById("prevBtn").addEventListener("click", () => stepCard(-1));
    document.getElementById("nextBtn").addEventListener("click", () => stepCard(1));
    document.getElementById("flipBtn").addEventListener("click", () => flipCurrentCard());
    bindSwipe(document.getElementById("cardsContainer"));
  }

  function updateQueueView() {
    if (state.view !== "queue" || !state.queue) return;
    const cards = state.queue.cards || [];
    const container = document.getElementById("cardsContainer");
    const emptyEl = document.getElementById("emptyState");
    const posLabel = document.getElementById("positionLabel");
    const progressFill = document.getElementById("progressFill");
    const knownLabel = document.getElementById("knownCountLabel");
    const flagsEl = document.getElementById("studyFlags");

    flagsEl.hidden = !state.study.reversed;
    flagsEl.innerHTML = state.study.reversed ? `<span class="flag-pill">${ic("swap", "ic ic-sm")} Obrnute strane (Odgovor → Pitanje)</span>` : "";

    if (!cards.length) {
      container.innerHTML = "";
      emptyEl.hidden = false;
      emptyEl.innerHTML = `
        <h3>Sve je ponovljeno</h3>
        <p>Nema više kartica koje čekaju ponavljanje u ovoj sesiji.</p>
        <button type="button" class="icon-btn primary" id="queueDoneBtn">Nazad na pregled</button>
      `;
      document.getElementById("queueDoneBtn").addEventListener("click", () => navigate("/"));
      posLabel.textContent = "0 kartica";
      knownLabel.textContent = "Preostalo: 0";
      progressFill.style.inlineSize = "100%";
      document.getElementById("prevBtn").disabled = true;
      document.getElementById("nextBtn").disabled = true;
      document.getElementById("flipBtn").disabled = true;
      return;
    }

    if (state.study.currentIndex >= cards.length) {
      state.study.currentIndex = cards.length - 1;
    }
    emptyEl.hidden = true;
    const cur = cards[state.study.currentIndex];
    document.getElementById("queueSubtitle").textContent = `${cur.subject_name} • ${cur.group_name}`;
    container.innerHTML = buildCardHTML(cur, state.study.currentIndex + 1, cur.subject_color || "primary", true, false);
    posLabel.textContent = `Kartica ${state.study.currentIndex + 1} / ${cards.length}`;
    knownLabel.textContent = `Preostalo: ${cards.length}`;
    progressFill.style.inlineSize = `${(((state.study.currentIndex + 1) / cards.length) * 100).toFixed(1)}%`;
    document.getElementById("prevBtn").disabled = state.study.currentIndex === 0;
    document.getElementById("nextBtn").disabled = state.study.currentIndex === cards.length - 1;
    document.getElementById("flipBtn").disabled = false;

    bindCardEvents(container, cards);
  }

  // --- Group Study View ---
  async function loadGroupView(groupId, preserveStudyState = false, focusCardId = null) {
    state.view = "group";
    if (!preserveStudyState) {
      const saved = loadGroupPosition(groupId);
      state.study = {
        mode: saved?.mode || "study",
        statusFilter: focusCardId ? "all" : saved?.statusFilter || "all",
        subtopic: focusCardId ? "all" : saved?.subtopic || "all",
        search: "",
        reversed: Boolean(saved?.reversed),
        currentIndex: focusCardId ? 0 : saved?.currentIndex || 0,
        flippedIds: new Set(),
        quizPicks: new Map(),
        shuffledOrder: null,
      };
    }
    try {
      state.group = await api(`/api/groups/${groupId}`);
      if (focusCardId) {
        const idx = (state.group.cards || []).findIndex((c) => c.id === focusCardId);
        if (idx >= 0) {
          state.study.currentIndex = idx;
          state.study.mode = "study";
        }
      }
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
      const s = c.subtopic || "Opšte";
      if (!subs.includes(s)) subs.push(s);
    }
    return subs;
  }

  function getFilteredCards() {
    if (state.view === "queue") return state.queue?.cards || [];
    const q = state.study.search.trim().toLowerCase();
    return orderedCards().filter((c) => {
      if (state.study.statusFilter === "due" && !isCardDue(c)) return false;
      if (state.study.statusFilter === "review" && c.status !== "review") return false;
      if (state.study.statusFilter === "known" && c.status !== "known") return false;
      if (state.study.statusFilter === "unmarked" && c.status !== "unmarked") return false;
      if (state.study.subtopic !== "all" && (c.subtopic || "Opšte") !== state.study.subtopic) return false;
      if (q) {
        const haystack = [c.subtopic, c.question, ...(c.options || []), c.answer, c.source].join(" ").toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }

  function renderGroupShell() {
    const grp = state.group;
    const isOwner = Boolean(grp.is_owner);
    document.body.dataset.mode = state.study.mode;

    appRoot.innerHTML = `
      <header class="topbar">
        <div class="topbar-inner">
          <div class="brand-row">
            <div class="brand-left">
              <button type="button" class="icon-btn icon-only" id="backSubjectBtn" title="Nazad na ${esc(grp.subject_name)}" aria-label="Nazad">${ic("back")}</button>
              <div class="brand-text">
                <h1 class="brand-title" id="groupTitle">${esc(grp.name)}</h1>
                <div class="brand-sub" id="groupSubtitle">${esc(grp.subject_name)}</div>
              </div>
            </div>
            <div class="top-actions">
              ${
                isOwner
                  ? `<button type="button" class="icon-btn primary" id="addCardTopBtn">${ic("plus")} Kartica</button>`
                  : `<button type="button" class="icon-btn primary" id="cloneGroupTopBtn">${ic("copy")} Kopiraj sebi</button>`
              }
              <button type="button" class="icon-btn ${state.study.mode === "list" ? "active" : ""}" id="modeToggleBtn" title="Promijeni prikaz">
                <span id="modeToggleIcon">${state.study.mode === "study" ? ic("list") : ic("cards")}</span>
                <span id="modeToggleText">${state.study.mode === "study" ? "Lista" : "1-po-1"}</span>
              </button>
              <button type="button" class="icon-btn icon-only" id="shuffleBtn" title="Izmiješaj kartice" aria-label="Izmiješaj">${ic("shuffle")}</button>
              <button type="button" class="icon-btn icon-only" data-theme-toggle aria-label="Promijeni temu">${themeIconHtml()}</button>
              <div class="menu-wrap">
                <button type="button" class="icon-btn icon-only" id="groupMoreBtn" title="Više opcija" aria-label="Više opcija">${ic("more")}</button>
                <div class="dropdown-menu" id="groupMoreMenu" hidden>
                  <button type="button" class="dropdown-item" id="toggleReverseMenuBtn">
                    <span class="dropdown-item-left">${ic("swap")} Obrni strane</span>
                    <span class="pill" id="reverseStatePill">${state.study.reversed ? "Da" : "Ne"}</span>
                  </button>
                  <button type="button" class="dropdown-item" id="toggleAutoAdvBtn">
                    <span class="dropdown-item-left">${ic("arrowRight")} Auto-sljedeća</span>
                    <span class="pill" id="autoAdvStatePill">${state.autoAdvance ? "Da" : "Ne"}</span>
                  </button>
                  <div class="dropdown-sep"></div>
                  ${
                    isOwner
                      ? `<button type="button" class="dropdown-item" id="shareGroupMenuBtn"><span class="dropdown-item-left">${grp.effective_public ? ic("globe") : ic("share")} ${grp.effective_public ? "Dijeljenje (Javno)" : "Podijeli grupu"}</span></button>`
                      : `<button type="button" class="dropdown-item" id="copyGroupLinkBtn"><span class="dropdown-item-left">${ic("share")} Kopiraj link</span></button>`
                  }
                  ${isOwner ? `<button type="button" class="dropdown-item" id="manageSubtopicsBtn"><span class="dropdown-item-left">${ic("tag")} Preimenuj podteme</span></button>` : ""}
                  ${isOwner ? `<button type="button" class="dropdown-item" id="importCardsBtn"><span class="dropdown-item-left">${ic("upload")} Uvezi kartice</span></button>` : ""}
                  <button type="button" class="dropdown-item" id="exportJsonBtn"><span class="dropdown-item-left">${ic("download")} Izvezi JSON (sa slikama)</span></button>
                  <button type="button" class="dropdown-item" id="exportHtmlBtn"><span class="dropdown-item-left">${ic("download")} Izvezi HTML (offline)</span></button>
                  <div class="dropdown-sep"></div>
                  ${isOwner ? `<button type="button" class="dropdown-item" id="editGroupMenuBtn"><span class="dropdown-item-left">${ic("edit")} Uredi grupu</span></button>` : ""}
                  <button type="button" class="dropdown-item danger" id="resetProgressBtn"><span class="dropdown-item-left">${ic("repeat")} Resetuj napredak</span></button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </header>

      <main class="container study-container">
        <div class="study-toolbar">
          <div class="chips" id="statusChips">
            <button class="chip ${state.study.statusFilter === "all" ? "active" : ""}" data-filter="all" type="button" id="chipAll">Sve (0)</button>
            <button class="chip ${state.study.statusFilter === "due" ? "active" : ""}" data-filter="due" type="button" id="chipDue">Danas (0)</button>
            <button class="chip ${state.study.statusFilter === "review" ? "active" : ""}" data-filter="review" type="button" id="chipReview">Ponovi (0)</button>
            <button class="chip ${state.study.statusFilter === "known" ? "active" : ""}" data-filter="known" type="button" id="chipKnown">Znam (0)</button>
            <button class="chip ${state.study.statusFilter === "unmarked" ? "active" : ""}" data-filter="unmarked" type="button" id="chipUnmarked">Novo (0)</button>
          </div>
          <div class="search-field">
            <span class="search-icon">${ic("search")}</span>
            <input type="search" id="searchInput" class="search-input" value="${esc(state.study.search)}" placeholder="Pretraži pitanja, odgovore, podteme…" autocomplete="off" />
          </div>
        </div>

        <div class="subchips" id="subChips"></div>
        <div id="studyFlags" class="study-flags-row" hidden></div>

        <div class="progress-wrap">
          <span id="positionLabel">0 kartica</span>
          <div class="progress-bar">
            <div class="progress-fill" id="progressFill"></div>
          </div>
          <span id="knownCountLabel">Naučeno: 0</span>
        </div>

        <div id="emptyState" class="empty-state" hidden></div>
        <section class="cards-list" id="cardsContainer"></section>

        <nav class="study-nav" id="studyNav">
          <button type="button" class="nav-btn" id="prevBtn">← Prethodna</button>
          <button type="button" class="nav-btn primary" id="flipBtn">Okreni</button>
          <button type="button" class="nav-btn" id="nextBtn">Sljedeća →</button>
        </nav>
      </main>
    `;

    appRoot.querySelector("[data-theme-toggle]").addEventListener("click", toggleTheme);
    syncSchemeUI();
    document.getElementById("backSubjectBtn").addEventListener("click", () => navigate(`/subjects/${grp.subject_id}`));

    if (isOwner) {
      document.getElementById("addCardTopBtn").addEventListener("click", () => openCardModal());
    } else {
      document.getElementById("cloneGroupTopBtn").addEventListener("click", async (e) => {
        e.target.disabled = true;
        try {
          const cloned = await api(`/api/groups/${grp.id}/clone`, { method: "POST", body: {} });
          toast(`Grupa kopirana na tvoj račun: ${cloned.name}`);
          navigate(`/groups/${cloned.id}`);
        } catch (err) {
          toast(err.message, true);
          e.target.disabled = false;
        }
      });
    }

    const moreBtn = document.getElementById("groupMoreBtn");
    const moreMenu = document.getElementById("groupMoreMenu");
    moreBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      moreMenu.hidden = !moreMenu.hidden;
    });

    document.getElementById("toggleReverseMenuBtn").addEventListener("click", () => {
      state.study.reversed = !state.study.reversed;
      document.getElementById("reverseStatePill").textContent = state.study.reversed ? "Da" : "Ne";
      saveGroupPosition(grp.id);
      moreMenu.hidden = true;
      updateGroupView();
    });

    document.getElementById("toggleAutoAdvBtn").addEventListener("click", () => {
      state.autoAdvance = !state.autoAdvance;
      try {
        localStorage.setItem(AUTO_ADVANCE_KEY, String(state.autoAdvance));
      } catch (_) {}
      document.getElementById("autoAdvStatePill").textContent = state.autoAdvance ? "Da" : "Ne";
      toast(state.autoAdvance ? "Automatski prelazak uključen" : "Automatski prelazak isključen");
    });

    document.getElementById("shareGroupMenuBtn")?.addEventListener("click", () => {
      moreMenu.hidden = true;
      openShareModal("group", grp, () => loadGroupView(grp.id, true));
    });
    document.getElementById("copyGroupLinkBtn")?.addEventListener("click", () => {
      moreMenu.hidden = true;
      copyText(`${window.location.origin}/groups/${grp.id}`);
    });
    document.getElementById("manageSubtopicsBtn")?.addEventListener("click", () => {
      moreMenu.hidden = true;
      openSubtopicsModal();
    });
    document.getElementById("importCardsBtn")?.addEventListener("click", () => {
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
    document.getElementById("editGroupMenuBtn")?.addEventListener("click", () => {
      moreMenu.hidden = true;
      openGroupModal(grp.subject_id, grp, () => loadGroupView(grp.id, true));
    });
    document.getElementById("resetProgressBtn").addEventListener("click", () => {
      moreMenu.hidden = true;
      confirmDialog(
        "Resetuj napredak",
        `Poništiti sve oznake Znam i Ponovi za grupu „${grp.name}“?`,
        "Resetuj",
        async () => {
          await api(`/api/groups/${grp.id}/reset-progress`, { method: "POST" });
          state.group.cards.forEach((c) => {
            c.status = "unmarked";
            c.interval_days = 0;
            c.streak = 0;
            c.next_review_at = null;
          });
          toast("Napredak je resetovan");
          updateGroupView();
        }
      );
    });

    document.getElementById("modeToggleBtn").addEventListener("click", () => {
      state.study.mode = state.study.mode === "study" ? "list" : "study";
      document.body.dataset.mode = state.study.mode;
      document.getElementById("modeToggleText").textContent = state.study.mode === "study" ? "Lista" : "1-po-1";
      document.getElementById("modeToggleIcon").innerHTML = state.study.mode === "study" ? ic("list") : ic("cards");
      document.getElementById("modeToggleBtn").classList.toggle("active", state.study.mode === "list");
      saveGroupPosition(grp.id);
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
      toast("Kartice su izmiješane");
      updateGroupView();
    });

    document.getElementById("statusChips").addEventListener("click", (e) => {
      const btn = e.target.closest(".chip");
      if (!btn) return;
      state.study.statusFilter = btn.dataset.filter;
      state.study.currentIndex = 0;
      document.querySelectorAll("#statusChips .chip").forEach((c) => c.classList.remove("active"));
      btn.classList.add("active");
      saveGroupPosition(grp.id);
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
    bindSwipe(document.getElementById("cardsContainer"));
  }

  function bindSwipe(container) {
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
    if (state.view === "group" && state.group) {
      saveGroupPosition(state.group.id);
      updateGroupView();
    } else if (state.view === "queue") {
      updateQueueView();
    }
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

  async function rateCard(card, rating) {
    const prev = {
      status: card.status,
      interval_days: card.interval_days,
      streak: card.streak,
      next_review_at: card.next_review_at,
    };
    const isToggleOff =
      (rating === "again" && card.status === "review" && state.view === "group" && !state.autoAdvance) ||
      (rating === "unmarked");
    const effectiveRating = isToggleOff ? "unmarked" : rating;

    try {
      const updated = await api(`/api/cards/${card.id}/status`, {
        method: "PATCH",
        body: { rating: effectiveRating },
      });
      card.status = updated.status;
      card.interval_days = updated.interval_days;
      card.streak = updated.streak;
      card.next_review_at = updated.next_review_at;

      if (state.view === "queue") {
        if (updated.status === "known") {
          state.queue.cards = state.queue.cards.filter((x) => x.id !== card.id);
          state.study.flippedIds.delete(card.id);
          toast(`Zakazano za ${updated.interval_days}d`);
        } else if (state.autoAdvance && state.study.currentIndex < state.queue.cards.length - 1) {
          state.study.flippedIds.delete(card.id);
          state.study.currentIndex++;
        }
        updateQueueView();
        return;
      }

      if (state.study.mode === "study" && state.autoAdvance) {
        const visibleAfter = getFilteredCards();
        const stillInList = visibleAfter.some((x) => x.id === card.id);
        state.study.flippedIds.delete(card.id);
        if (stillInList && state.study.currentIndex < visibleAfter.length - 1) {
          state.study.currentIndex++;
        }
        saveGroupPosition(state.group.id);
      }
      updateGroupView();
    } catch (err) {
      Object.assign(card, prev);
      toast(err.message, true);
      if (state.view === "queue") updateQueueView();
      else updateGroupView();
    }
  }

  function buildCardHTML(card, num, colorClass, isCurrent, canEdit = true) {
    const isOwner = canEdit && Boolean(state.group?.is_owner);
    const flipped = state.study.flippedIds.has(card.id);
    const rev = state.study.reversed;

    const frontLabel = rev ? "Odgovor" : "Pitanje";
    const backLabel = rev ? "Pitanje" : "Odgovor";
    const frontText = rev ? card.answer : card.question;
    const frontImg = rev ? card.answer_image : card.question_image;
    const backText = rev ? card.question : card.answer;
    const backImg = rev ? card.question_image : card.answer_image;

    const frontTextHtml = frontText
      ? rev
        ? `<div class="answer-text">${formatAnswerHTML(frontText)}</div>`
        : `<p class="question-text">${esc(frontText)}</p>`
      : "";
    const frontImgHtml = frontImg
      ? `<div class="card-image-wrap"><img class="card-image" src="${esc(frontImg)}" alt="Prednja slika" loading="lazy" data-zoom-img="${esc(frontImg)}" data-zoom-label="${frontLabel} — slika" /><span class="img-zoom-hint">${ic("zoom", "ic ic-sm")} Uvećaj</span></div>`
      : "";

    const pickedIdx = state.study.quizPicks.get(card.id);
    const optsHtml =
      !rev && card.options && card.options.length
        ? `<ul class="options-list">${card.options
            .map((o, i) => {
              let cls = "option-btn";
              if (pickedIdx === i) {
                const match = doesOptionMatchAnswer(o, card.answer);
                cls += match === true ? " selected-correct" : match === false ? " selected-wrong" : " selected-neutral";
              } else if (pickedIdx !== undefined && flipped && doesOptionMatchAnswer(o, card.answer) === true) {
                cls += " selected-correct";
              }
              return `<li><button type="button" class="${cls}" data-quiz-opt="${i}">${esc(o)}</button></li>`;
            })
            .join("")}</ul>`
        : "";

    const backTextHtml = backText
      ? rev
        ? `<p class="question-text">${esc(backText)}</p>`
        : `<div class="answer-text">${formatAnswerHTML(backText)}</div>`
      : "";
    const backImgHtml = backImg
      ? `<div class="card-image-wrap"><img class="card-image" src="${esc(backImg)}" alt="Zadnja slika" loading="lazy" data-zoom-img="${esc(backImg)}" data-zoom-label="${backLabel} — slika" /><span class="img-zoom-hint">${ic("zoom", "ic ic-sm")} Uvećaj</span></div>`
      : "";

    const statusBadge =
      card.status === "known"
        ? '<span class="badge badge-status-known">Znam</span>'
        : card.status === "review"
        ? '<span class="badge badge-status-review">Ponovi</span>'
        : "";
    const intBadge = formatIntervalBadge(card);
    const intervalHtml = intBadge ? `<span class="badge badge-interval">${intBadge}</span>` : "";
    const srcHtml = card.source ? `<div class="source-tag">Izvor: ${esc(card.source)}</div>` : "";

    return `
      <article class="flashcard accent-${colorClass} ${flipped ? "is-flipped" : ""} ${isCurrent ? "current-study-card" : ""}" data-id="${card.id}">
        <div class="card-header">
          <div class="badges">
            <span class="badge accent-${colorClass}">${esc(card.subtopic || "Opšte")}</span>
            ${statusBadge}
            ${intervalHtml}
          </div>
          <div class="card-header-right">
            <span class="card-num">#${num}</span>
            ${
              isOwner
                ? `
              <button type="button" class="card-mini-btn" data-edit-card="${card.id}" title="Uredi karticu" aria-label="Uredi karticu">${ic("edit", "ic ic-sm")}</button>
              <button type="button" class="card-mini-btn danger" data-delete-card="${card.id}" title="Obriši karticu" aria-label="Obriši karticu">${ic("trash", "ic ic-sm")}</button>
            `
                : ""
            }
          </div>
        </div>
        <div class="card-face">
          <div class="face-label">${frontLabel}</div>
          ${frontTextHtml}
          ${frontImgHtml}
          ${optsHtml}
        </div>
        <div class="tap-hint">
          <span class="tap-hint-text"></span>
        </div>
        <div class="card-answer">
          <div class="face-label">${backLabel}</div>
          ${backTextHtml}
          ${backImgHtml}
          ${srcHtml}
          <div class="mark-row">
            <button type="button" class="mark-btn review ${card.status === "review" ? "selected" : ""}" data-rate="again">
              <span>Ponovi</span>
              <span class="mark-btn-sub">Odmah</span>
            </button>
            <button type="button" class="mark-btn good ${card.status === "known" && (card.interval_days || 0) < 4 ? "selected" : ""}" data-rate="good">
              <span>Znam</span>
              <span class="mark-btn-sub">Dobro</span>
            </button>
            <button type="button" class="mark-btn easy ${card.status === "known" && (card.interval_days || 0) >= 4 ? "selected" : ""}" data-rate="easy">
              <span>Lako</span>
              <span class="mark-btn-sub">Duži razmak</span>
            </button>
          </div>
        </div>
      </article>
    `;
  }

  function bindCardEvents(container, cardsList) {
    container.querySelectorAll(".flashcard").forEach((cardEl) => {
      const cardId = Number(cardEl.dataset.id);
      cardEl.addEventListener("click", async (e) => {
        const zoomEl = e.target.closest("[data-zoom-img]");
        if (zoomEl) {
          e.stopPropagation();
          openImageLightbox(zoomEl.dataset.zoomImg, zoomEl.dataset.zoomLabel);
          return;
        }
        const quizBtn = e.target.closest("[data-quiz-opt]");
        if (quizBtn) {
          e.stopPropagation();
          state.study.quizPicks.set(cardId, Number(quizBtn.dataset.quizOpt));
          state.study.flippedIds.add(cardId);
          if (state.view === "queue") updateQueueView();
          else updateGroupView();
          return;
        }
        const editBtn = e.target.closest("[data-edit-card]");
        if (editBtn) {
          e.stopPropagation();
          const card = cardsList.find((x) => x.id === cardId);
          if (card) openCardModal(card);
          return;
        }
        const delBtn = e.target.closest("[data-delete-card]");
        if (delBtn) {
          e.stopPropagation();
          confirmDialog("Obriši karticu", "Trajno obrisati ovu karticu?", "Obriši", async () => {
            await api(`/api/cards/${cardId}`, { method: "DELETE" });
            state.group.cards = state.group.cards.filter((x) => x.id !== cardId);
            toast("Kartica je obrisana");
            updateGroupView();
          });
          return;
        }
        const rateBtn = e.target.closest("[data-rate]");
        if (rateBtn) {
          e.stopPropagation();
          const card = cardsList.find((x) => x.id === cardId);
          if (card) await rateCard(card, rateBtn.dataset.rate);
          return;
        }

        if (state.study.flippedIds.has(cardId)) state.study.flippedIds.delete(cardId);
        else state.study.flippedIds.add(cardId);
        cardEl.classList.toggle("is-flipped", state.study.flippedIds.has(cardId));
      });
    });
  }

  function updateGroupView() {
    if (state.view !== "group" || !state.group) return;
    const isOwner = Boolean(state.group.is_owner);
    const allCards = orderedCards();
    const allSubtopics = getSubtopics(state.group.cards || []);

    let known = 0;
    let review = 0;
    let due = 0;
    let unmarked = 0;
    for (const c of allCards) {
      if (c.status === "known") known++;
      else if (c.status === "review") review++;
      else unmarked++;
      if (isCardDue(c)) due++;
    }

    const ownerTag = isOwner
      ? state.group.effective_public
        ? " • Javno"
        : ""
      : ` • @${state.group.owner_username}`;

    document.getElementById("groupSubtitle").textContent =
      `${state.group.subject_name} • ${bsPlural(allCards.length, "kartica", "kartice", "kartica")}${ownerTag}`;
    document.getElementById("chipAll").textContent = `Sve (${allCards.length})`;
    document.getElementById("chipDue").textContent = `Danas (${due})`;
    document.getElementById("chipReview").textContent = `Ponovi (${review})`;
    document.getElementById("chipKnown").textContent = `Znam (${known})`;
    document.getElementById("chipUnmarked").textContent = `Novo (${unmarked})`;
    document.getElementById("knownCountLabel").textContent = `Naučeno: ${known}/${allCards.length}`;

    const flagsEl = document.getElementById("studyFlags");
    flagsEl.hidden = !state.study.reversed;
    flagsEl.innerHTML = state.study.reversed
      ? `<span class="flag-pill">${ic("swap", "ic ic-sm")} Obrnute strane (Odgovor → Pitanje)</span>`
      : "";

    if (state.study.subtopic !== "all" && !allSubtopics.includes(state.study.subtopic)) {
      state.study.subtopic = "all";
    }

    const subChipsEl = document.getElementById("subChips");
    if (allSubtopics.length > 1) {
      subChipsEl.innerHTML = [
        `<button type="button" class="subchip ${state.study.subtopic === "all" ? "active" : ""}" data-sub="all">Sve podteme</button>`,
        ...allSubtopics.map((s) => {
          const count = allCards.filter((c) => (c.subtopic || "Opšte") === s).length;
          return `<button type="button" class="subchip ${state.study.subtopic === s ? "active" : ""}" data-sub="${esc(s)}">${esc(s)} (${count})</button>`;
        }),
      ].join("");
      subChipsEl.querySelectorAll(".subchip").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.study.subtopic = btn.dataset.sub;
          state.study.currentIndex = 0;
          saveGroupPosition(state.group.id);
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
        <h3>Još nema kartica u grupi ${esc(state.group.name)}</h3>
        <p>${isOwner ? "Dodaj kartice jednu po jednu ili uvezi više njih iz teksta, JSON-a ili HTML-a." : "Ova grupa trenutno nema kartica."}</p>
        ${
          isOwner
            ? `<div style="display:flex;gap:.5rem;justify-content:center;flex-wrap:wrap">
                <button type="button" class="icon-btn primary" id="emptyAddCardBtn">${ic("plus")} Dodaj karticu</button>
                <button type="button" class="icon-btn" id="emptyImportBtn">${ic("upload")} Uvezi kartice</button>
              </div>`
            : ""
        }
      `;
      document.getElementById("emptyAddCardBtn")?.addEventListener("click", () => openCardModal());
      document.getElementById("emptyImportBtn")?.addEventListener("click", () => openImportModal());
      posLabel.textContent = "0 kartica";
      progressFill.style.inlineSize = "0%";
      prevBtn.disabled = true;
      nextBtn.disabled = true;
      flipBtn.disabled = true;
      return;
    }

    if (visible.length === 0) {
      container.innerHTML = "";
      emptyEl.hidden = false;
      emptyEl.innerHTML = `
        <h3>Nema pronađenih kartica</h3>
        <p>Promijeni filter, podtemu ili tekst pretrage.</p>
        <button type="button" class="icon-btn" id="clearFiltersBtn">Poništi filtere</button>
      `;
      document.getElementById("clearFiltersBtn").addEventListener("click", () => {
        state.study.statusFilter = "all";
        state.study.subtopic = "all";
        state.study.search = "";
        document.getElementById("searchInput").value = "";
        document.querySelectorAll("#statusChips .chip").forEach((c) => {
          c.classList.toggle("active", c.dataset.filter === "all");
        });
        saveGroupPosition(state.group.id);
        updateGroupView();
      });
      posLabel.textContent = "0 kartica";
      progressFill.style.inlineSize = "0%";
      prevBtn.disabled = true;
      nextBtn.disabled = true;
      flipBtn.disabled = true;
      return;
    }

    emptyEl.hidden = true;

    if (state.study.mode === "list" && !state.study.shuffledOrder) {
      const grouped = new Map();
      for (const c of visible) {
        const key = c.subtopic || "Opšte";
        if (!grouped.has(key)) grouped.set(key, []);
        grouped.get(key).push(c);
      }
      let num = 0;
      const parts = [];
      for (const [sub, cards] of grouped.entries()) {
        const col = subtopicColor(sub, allSubtopics);
        parts.push(
          `<h2 class="group-heading accent-${col}">
            <span>${esc(sub)}</span>
            <span class="group-heading-right">
              <span>${cards.length}</span>
              ${isOwner ? `<button type="button" class="card-mini-btn" data-rename-sub="${esc(sub)}" title="Preimenuj podtemu" aria-label="Preimenuj podtemu">${ic("edit", "ic ic-sm")}</button>` : ""}
            </span>
          </h2>`
        );
        for (const c of cards) {
          num++;
          parts.push(buildCardHTML(c, num, col, false, true));
        }
      }
      container.innerHTML = parts.join("");
      posLabel.textContent = `Prikazano: ${bsPlural(visible.length, "kartica", "kartice", "kartica")}`;
      progressFill.style.inlineSize = "100%";

      container.querySelectorAll("[data-rename-sub]").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          openSubtopicsModal(btn.dataset.renameSub);
        });
      });
    } else {
      const parts = visible.map((c, idx) => {
        const col = subtopicColor(c.subtopic || "Opšte", allSubtopics);
        return buildCardHTML(c, idx + 1, col, state.study.mode === "study" && idx === state.study.currentIndex, true);
      });
      container.innerHTML = parts.join("");

      if (state.study.mode === "study") {
        posLabel.textContent = `Kartica ${state.study.currentIndex + 1} / ${visible.length}`;
        progressFill.style.inlineSize = `${(((state.study.currentIndex + 1) / visible.length) * 100).toFixed(1)}%`;
        prevBtn.disabled = state.study.currentIndex === 0;
        nextBtn.disabled = state.study.currentIndex === visible.length - 1;
        flipBtn.disabled = false;
      } else {
        posLabel.textContent = `Prikazano ${visible.length} kartica (izmiješano)`;
        progressFill.style.inlineSize = "100%";
      }
    }

    bindCardEvents(container, state.group.cards);
  }

  // --- Subtopic Rename Modal ---
  function openSubtopicsModal(focusSub = "") {
    const subs = getSubtopics(state.group.cards || []);
    if (!subs.length) {
      toast("Nema podtema za uređivanje");
      return;
    }
    openModal(
      "Preimenuj podteme",
      `
      <p style="margin:0 0 0.85rem;color:var(--text-muted);font-size:.88rem">
        Izmjena naziva automatski ažurira sve kartice sa tom podtemom.
      </p>
      <div id="subMgrErr" class="form-error" hidden></div>
      <div id="subMgrList">
        ${subs
          .map(
            (s, i) => `
          <form class="subtopic-manage-row" data-old-sub="${esc(s)}">
            <input class="form-input" name="new_name" value="${esc(s)}" required maxlength="120" ${focusSub === s ? "data-focus-me='1'" : ""} />
            <button type="submit" class="icon-btn small primary">Sačuvaj</button>
          </form>
        `
          )
          .join("")}
      </div>
      <div class="form-actions">
        <button type="button" class="icon-btn" id="subMgrClose">Zatvori</button>
      </div>
      `,
      (body) => {
        const err = body.querySelector("#subMgrErr");
        body.querySelector("#subMgrClose").addEventListener("click", closeModal);
        const focusEl = body.querySelector("[data-focus-me='1']");
        if (focusEl) setTimeout(() => focusEl.select(), 25);

        body.querySelectorAll("form.subtopic-manage-row").forEach((form) => {
          form.addEventListener("submit", async (e) => {
            e.preventDefault();
            err.hidden = true;
            const oldName = form.dataset.oldSub;
            const newName = form.new_name.value.trim();
            if (!newName || newName === oldName) return;
            try {
              const res = await api(`/api/groups/${state.group.id}/subtopics/rename`, {
                method: "PATCH",
                body: { old_name: oldName, new_name: newName },
              });
              state.group.cards.forEach((c) => {
                if ((c.subtopic || "Opšte") === oldName) c.subtopic = newName;
              });
              if (state.study.subtopic === oldName) state.study.subtopic = newName;
              form.dataset.oldSub = newName;
              toast(`Ažurirano: ${bsPlural(res.updated, "kartica", "kartice", "kartica")}`);
              updateGroupView();
            } catch (ex) {
              err.textContent = ex.message;
              err.hidden = false;
            }
          });
        });
      },
      { noAutofocus: true }
    );
  }

  // --- Card Create / Edit Modal (with Move-to-Group support) ---
  async function openCardModal(existing = null, defaultSubtopic = "") {
    const grp = state.group;
    const subtopics = getSubtopics(grp.cards || []);
    const initialSub = existing?.subtopic || defaultSubtopic || (state.study.subtopic !== "all" ? state.study.subtopic : "");
    let questionImage = existing?.question_image || "";
    let answerImage = existing?.answer_image || "";
    let uploading = false;

    let userGroups = [];
    if (existing) {
      try {
        const res = await api("/api/groups");
        userGroups = res.groups || [];
      } catch (_) {}
    }

    openModal(
      existing ? "Uredi karticu" : "Dodaj karticu",
      `
      <div id="cardErr" class="form-error" hidden></div>
      <form id="cardForm">
        ${
          existing && userGroups.length > 1
            ? `
          <div class="form-group">
            <label class="form-label">Grupa (premjesti karticu)</label>
            <select class="form-select" name="group_id">
              ${userGroups
                .map(
                  (g) =>
                    `<option value="${g.id}" ${g.id === existing.group_id ? "selected" : ""}>${esc(g.subject_name)} — ${esc(g.name)}</option>`
                )
                .join("")}
            </select>
          </div>
        `
            : ""
        }

        <div class="form-group">
          <label class="form-label">Podtema</label>
          <input class="form-input" name="subtopic" list="subtopicSuggestions" maxlength="120" value="${esc(initialSub)}" placeholder="npr. Kvasnice, Protozoe, Predavanje 1…" />
          <datalist id="subtopicSuggestions">
            ${subtopics.map((s) => `<option value="${esc(s)}"></option>`).join("")}
          </datalist>
        </div>

        <div class="side-box" data-paste-target="question">
          <div class="side-box-title">Prednja strana (Pitanje) — Tekst, slika ili oboje</div>
          <textarea class="form-textarea" name="question" rows="3" placeholder="Unesi tekst pitanja (opcionalno ako dodaješ sliku)…">${esc(existing?.question || "")}</textarea>
          <div class="img-picker-row">
            <label class="icon-btn small" style="margin:0">
              ${ic("camera", "ic ic-sm")} <span id="qImgBtnLabel">${questionImage ? "Promijeni sliku" : "Dodaj sliku"}</span>
              <input type="file" id="qImgInput" accept="image/*" hidden />
            </label>
            <button type="button" class="icon-btn small danger" id="qImgRemove" ${questionImage ? "" : "hidden"}>${ic("x", "ic ic-sm")} Ukloni</button>
            <span class="form-hint" style="margin:0">Ctrl+V za lijepljenje slike</span>
          </div>
          <div id="qImgPreview" class="img-preview-box" ${questionImage ? "" : "hidden"}>
            ${questionImage ? `<img src="${esc(questionImage)}" alt="Pregled prednje slike" />` : ""}
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Ponuđeni odgovori (opcionalno, jedan po redu)</label>
          <textarea class="form-textarea" name="options" rows="2" style="min-block-size:3.5rem" placeholder="a) Opcija 1&#10;b) Opcija 2">${esc((existing?.options || []).join("\n"))}</textarea>
        </div>

        <div class="side-box" data-paste-target="answer">
          <div class="side-box-title">Zadnja strana (Odgovor) — Tekst, slika ili oboje</div>
          <textarea class="form-textarea" name="answer" rows="3" placeholder="Unesi odgovor (opcionalno ako dodaješ sliku; '- ' za listu)…">${esc(existing?.answer || "")}</textarea>
          <div class="img-picker-row">
            <label class="icon-btn small" style="margin:0">
              ${ic("camera", "ic ic-sm")} <span id="aImgBtnLabel">${answerImage ? "Promijeni sliku" : "Dodaj sliku"}</span>
              <input type="file" id="aImgInput" accept="image/*" hidden />
            </label>
            <button type="button" class="icon-btn small danger" id="aImgRemove" ${answerImage ? "" : "hidden"}>${ic("x", "ic ic-sm")} Ukloni</button>
            <span class="form-hint" style="margin:0">Ctrl+V za lijepljenje slike</span>
          </div>
          <div id="aImgPreview" class="img-preview-box" ${answerImage ? "" : "hidden"}>
            ${answerImage ? `<img src="${esc(answerImage)}" alt="Pregled zadnje slike" />` : ""}
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Izvor (opcionalno)</label>
          <input class="form-input" name="source" maxlength="200" value="${esc(existing?.source || "")}" placeholder="npr. Udžbenik str. 42, Predavanje 3" />
        </div>
        <div class="form-actions">
          <button type="button" class="icon-btn" id="cardCancel">Otkaži</button>
          ${!existing ? '<button type="submit" class="icon-btn" data-add-another="1">Sačuvaj i dodaj novu</button>' : ""}
          <button type="submit" class="icon-btn primary">${existing ? "Sačuvaj izmjene" : "Sačuvaj karticu"}</button>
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
            preview.innerHTML = `<img src="${esc(url)}" alt="Pregled" />`;
            preview.hidden = false;
            rmBtn.hidden = false;
            lbl.textContent = "Promijeni sliku";
          } else {
            preview.innerHTML = "";
            preview.hidden = true;
            rmBtn.hidden = true;
            lbl.textContent = "Dodaj sliku";
          }
        }

        async function handleFile(side, file) {
          if (!file) return;
          err.hidden = true;
          uploading = true;
          const lbl = body.querySelector(side === "question" ? "#qImgBtnLabel" : "#aImgBtnLabel");
          const oldText = lbl.textContent;
          lbl.textContent = "Učitavanje…";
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
            err.textContent = "Sačekaj da se slika učita";
            err.hidden = false;
            return;
          }
          err.hidden = true;
          const subtopic = e.target.subtopic.value.trim() || "Opšte";
          const question = e.target.question.value.trim();
          const answer = e.target.answer.value.trim();
          if (!question && !questionImage) {
            err.textContent = "Prednja strana mora imati tekst, sliku ili oboje.";
            err.hidden = false;
            return;
          }
          if (!answer && !answerImage) {
            err.textContent = "Zadnja strana mora imati tekst, sliku ili oboje.";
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
          if (existing && e.target.group_id) {
            payload.group_id = Number(e.target.group_id.value);
          }

          try {
            if (existing) {
              const updated = await api(`/api/cards/${existing.id}`, { method: "PUT", body: payload });
              if (updated.group_id !== state.group.id) {
                state.group.cards = state.group.cards.filter((c) => c.id !== existing.id);
                toast("Kartica je premještena u drugu grupu");
              } else {
                const idx = state.group.cards.findIndex((c) => c.id === existing.id);
                if (idx >= 0) state.group.cards[idx] = updated;
                toast("Kartica je ažurirana");
              }
              closeModal();
              updateGroupView();
            } else {
              const created = await api(`/api/groups/${grp.id}/cards`, { method: "POST", body: payload });
              state.group.cards.push(created);
              toast("Kartica je dodana");
              updateGroupView();
              if (addAnother) openCardModal(null, subtopic);
              else closeModal();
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
            <label class="form-label">Podrazumijevana podtema</label>
            <input class="form-input" id="impDefaultSub" value="Opšte" />
          </div>
          <div class="form-group">
            <label class="form-label">Zalijepi kartice (jedna po redu)</label>
            <textarea class="form-textarea" id="impText" rows="7" placeholder="Podtema | Pitanje | Odgovor&#10;Gljive | Uzročnik soora? | Candida albicans"></textarea>
            <div class="form-hint">Format: <code>Podtema | Pitanje | Odgovor</code> ili <code>Pitanje | Odgovor</code>. Za novi red koristi <code>\\n</code>.</div>
          </div>
        `;
      } else if (mode === "json") {
        container.innerHTML = `
          <div class="form-group">
            <label class="form-label">Učitaj JSON fajl (podržava i ugrađene slike)</label>
            <input type="file" id="impFile" accept=".json,application/json" class="form-input" />
          </div>
          <div class="form-group">
            <label class="form-label">Ili zalijepi JSON</label>
            <textarea class="form-textarea" id="impJson" rows="7" placeholder='[{"subtopic": "Gljive", "question": "…", "answer": "…"}]'></textarea>
          </div>
        `;
        document.getElementById("impFile").addEventListener("change", async (e) => {
          const f = e.target.files[0];
          if (f) document.getElementById("impJson").value = await f.text();
        });
      } else {
        container.innerHTML = `
          <div class="form-group">
            <label class="form-label">Učitaj HTML fajl (format šablona)</label>
            <input type="file" id="impHtmlFile" accept=".html,.htm,text/html" class="form-input" />
          </div>
          <div class="form-group">
            <label class="form-label">Ili zalijepi HTML sa &lt;article class="flashcard"&gt;</label>
            <textarea class="form-textarea" id="impHtml" rows="7" placeholder="Zalijepi HTML fajl ili blokove kartica…"></textarea>
          </div>
        `;
        document.getElementById("impHtmlFile").addEventListener("change", async (e) => {
          const f = e.target.files[0];
          if (f) document.getElementById("impHtml").value = await f.text();
        });
      }
    }

    openModal(
      `Uvoz u grupu ${grp.name}`,
      `
      <div class="import-tabs">
        <button type="button" class="import-tab active" data-imp-tab="text">Brzi tekst</button>
        <button type="button" class="import-tab" data-imp-tab="json">JSON</button>
        <button type="button" class="import-tab" data-imp-tab="html">HTML šablon</button>
      </div>
      <div id="impErr" class="form-error" hidden></div>
      <div id="importTabContent"></div>
      <div class="form-actions">
        <button type="button" class="icon-btn" id="impCancel">Otkaži</button>
        <button type="button" class="icon-btn primary" id="impSubmit">Uvezi kartice</button>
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
              const defSub = (document.getElementById("impDefaultSub").value || "Opšte").trim();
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
              if (!cards.length) throw new Error("Nema validnih redova. Koristi: Podtema | Pitanje | Odgovor");
              payload = { cards };
            } else if (mode === "json") {
              const parsed = JSON.parse(document.getElementById("impJson").value || "[]");
              const cards = Array.isArray(parsed) ? parsed : parsed.cards;
              if (!Array.isArray(cards) || !cards.length) throw new Error("JSON mora biti niz kartica ili { cards: [...] }");
              payload = { cards };
            } else {
              const htmlStr = document.getElementById("impHtml").value.trim();
              if (!htmlStr) throw new Error("Prvo zalijepi ili učitaj HTML fajl");
              payload = { html: htmlStr };
            }

            const res = await api(`/api/groups/${grp.id}/import`, { method: "POST", body: payload });
            state.group.cards.push(...res.cards);
            toast(`Uvezeno: ${bsPlural(res.imported, "kartica", "kartice", "kartica")}`);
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

  // --- Keyboard Shortcuts ---
  document.addEventListener("keydown", (e) => {
    if (modalDialog.open) return; // Native <dialog> handles Esc
    if (state.view !== "group" && state.view !== "queue") return;
    if (state.study.mode !== "study") return;
    const tag = (document.activeElement?.tagName || "").toLowerCase();
    if (tag === "input" || tag === "textarea" || tag === "select") return;

    if (e.key === "ArrowRight") {
      stepCard(1);
    } else if (e.key === "ArrowLeft") {
      stepCard(-1);
    } else if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      flipCurrentCard();
    } else if (e.key.toLowerCase() === "r") {
      state.study.reversed = !state.study.reversed;
      if (state.view === "group") {
        saveGroupPosition(state.group.id);
        updateGroupView();
      } else {
        updateQueueView();
      }
    } else if (e.key === "1" || e.key.toLowerCase() === "z") {
      const cur = getFilteredCards()[state.study.currentIndex];
      if (cur && state.study.flippedIds.has(cur.id)) rateCard(cur, "good");
    } else if (e.key === "2" || e.key.toLowerCase() === "p") {
      const cur = getFilteredCards()[state.study.currentIndex];
      if (cur && state.study.flippedIds.has(cur.id)) rateCard(cur, "again");
    } else if (e.key === "3" || e.key.toLowerCase() === "l") {
      const cur = getFilteredCards()[state.study.currentIndex];
      if (cur && state.study.flippedIds.has(cur.id)) rateCard(cur, "easy");
    }
  });

  // --- Boot ---
  async function boot() {
    syncSchemeUI();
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
