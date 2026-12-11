(function () {
  "use strict";

  const THEME_KEY = "flashcards_app_theme";
  const COLORS = [
    { key: "primary", label: "Indigo" },
    { key: "fungi", label: "Ljubičasta" },
    { key: "parasite", label: "Zelena" },
    { key: "warn", label: "Narandžasta" },
    { key: "rose", label: "Crvena" },
    { key: "cyan", label: "Tirkizna" },
  ];
  const SUBTOPIC_PALETTE = ["primary", "fungi", "parasite", "warn", "cyan", "rose"];

  const state = {
    user: null,
    allowRegistration: true,
    pendingPath: null,
    view: "loading", // auth | dashboard | subject | group
    dashboard: null,
    subject: null,
    group: null,
    study: {
      mode: "study", // study | list
      statusFilter: "all", // all | review | known | unmarked
      subtopic: "all",
      search: "",
      currentIndex: 0,
      flippedIds: new Set(),
      shuffledOrder: null,
    },
  };

  const appRoot = document.getElementById("app");
  const modalRoot = document.getElementById("modalRoot");
  const modalTitle = document.getElementById("modalTitle");
  const modalBody = document.getElementById("modalBody");
  const modalCloseBtn = document.getElementById("modalCloseBtn");
  const toastRoot = document.getElementById("toastRoot");

  // --- Tema ---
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

  // --- Pomoćne funkcije ---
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
    setTimeout(() => el.remove(), 3000);
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      toast("Link je kopiran!");
    } catch (_) {
      const inp = document.createElement("input");
      inp.value = text;
      document.body.appendChild(inp);
      inp.select();
      document.execCommand("copy");
      inp.remove();
      toast("Link je kopiran!");
    }
  }

  // --- Modal ---
  let modalCleanup = null;

  function openModal(title, contentHtml, onMount) {
    modalTitle.textContent = title;
    modalBody.innerHTML = contentHtml;
    modalRoot.hidden = false;
    if (modalCleanup) modalCleanup();
    modalCleanup = typeof onMount === "function" ? onMount(modalBody) || null : null;
    const firstInput = modalBody.querySelector("input:not([type=checkbox]):not([type=file]), textarea, select");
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
        <button type="button" class="icon-btn" id="cancelConfirmBtn">Otkaži</button>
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
      }
    );
  }

  // --- Upload slika (automatska kompresija na klijentu) ---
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
          (blob) => resolve(blob && blob.size < file.size ? blob : file),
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
    if (!res.ok) {
      throw new Error(data.error || `Greška pri učitavanju slike (${res.status})`);
    }
    return data.url;
  }

  function openImageLightbox(url, label) {
    openModal(label || "Slika", `<img class="lightbox-img" src="${esc(url)}" alt="${esc(label || "Slika kartice")}" />`);
  }

  // --- API klijent ---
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
        if (window.location.pathname !== "/login") {
          state.pendingPath = window.location.pathname;
        }
        navigate("/login", true);
      }
      throw new Error(data.error || `Zahtjev nije uspio (${res.status})`);
    }
    return data;
  }

  // --- Ruter ---
  function navigate(path, replace = false) {
    if (window.location.pathname !== path) {
      if (replace) history.replaceState(null, "", path);
      else history.pushState(null, "", path);
    }
    route();
  }

  window.addEventListener("popstate", () => route());

  async function route() {
    closeAllMenus();
    const path = window.location.pathname;

    if (!state.user) {
      if (path !== "/" && path !== "/login") {
        state.pendingPath = path;
      }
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
    if (!e.target.closest(".menu-wrap")) closeAllMenus();
  });

  // --- Prijava / Registracija ---
  function renderAuth(tab = "login") {
    document.title = "Prijava • Kartice";
    const showReg = state.allowRegistration;
    const activeTab = showReg ? tab : "login";

    appRoot.innerHTML = `
      <div class="auth-page">
        <button type="button" class="icon-btn icon-only auth-theme-btn" data-theme-toggle title="Promijeni temu">${themeIcon()}</button>
        <div class="auth-card">
          <div class="auth-logo">
            <div class="auth-logo-mark">🗂️</div>
            <div>
              <h1 class="brand-title">Kartice za učenje</h1>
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
        toast(activeTab === "register" ? "Račun je kreiran!" : `Dobrodošli, ${res.user.username}`);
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

  // --- Korisnički meni ---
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
      "📖 Korisničko uputstvo",
      `
      <div class="guide-content">
        <div class="guide-block">
          <h3>1. Organizacija gradiva</h3>
          <p>Gradivo je podijeljeno u tri jednostavna nivoa:</p>
          <ul>
            <li><strong>Predmet</strong> — npr. <em>Patologija</em>, <em>Mikrobiologija</em>.</li>
            <li><strong>Grupa</strong> — npr. <em>Ispit 1</em>, <em>Ispit 2</em>, <em>Histopatologija</em>.</li>
            <li><strong>Podteme i kartice</strong> — kartice unutar grupe su organizovane po podtemama radi lakšeg filtriranja.</li>
          </ul>
        </div>

        <div class="guide-block">
          <h3>2. Učenje kartica</h3>
          <ul>
            <li>Dodirni karticu bilo gdje da prikažeš ili sakriješ odgovor.</li>
            <li>Na <strong>mobitelu</strong> prevuci karticu prstom lijevo ili desno za sljedeću/prethodnu karticu.</li>
            <li>Na <strong>računaru</strong> koristi <span class="guide-kbd">←</span> <span class="guide-kbd">→</span> za kretanje i <span class="guide-kbd">Space</span> ili <span class="guide-kbd">Enter</span> za okretanje.</li>
            <li>Označi kartice sa <strong>✅ Znam</strong> ili <strong>📌 Ponovi</strong> — napredak se automatski čuva na tvom računu.</li>
            <li>Koristi dugme <strong>Lista / 1-po-1</strong> za pregled svih kartica odjednom po podtemama, <strong>🔀</strong> za miješanje, te filtere i pretragu na vrhu.</li>
          </ul>
        </div>

        <div class="guide-block">
          <h3>3. Dodavanje i uređivanje kartica (tekst i slike)</h3>
          <ul>
            <li>Klikni <strong>+ Kartica</strong> u grupi ili <strong>✏️ Uredi</strong> na bilo kojoj svojoj kartici.</li>
            <li>Na prednjoj i zadnjoj strani možeš staviti <strong>tekst, sliku ili oboje</strong>.</li>
            <li>Sliku možeš uslikati kamerom, izabrati iz galerije ili zalijepiti direktno sa <span class="guide-kbd">Ctrl+V</span>.</li>
            <li>Klikni <strong>🔍</strong> na slici tokom učenja da je otvoriš u punoj veličini.</li>
            <li>U odgovoru možeš praviti liste tako što red započneš sa <code>- </code>.</li>
          </ul>
        </div>

        <div class="guide-block">
          <h3>4. Dijeljenje sa kolegama (🌐 Javno)</h3>
          <ul>
            <li>Klikni <strong>🔗 Podijeli</strong> na predmetu ili grupi i uključi opciju <strong>Javno</strong>.</li>
            <li>Javni špilovi se automatski prikazuju drugim korisnicima na početnoj stranici pod <em>Podijeljeni špilovi drugih korisnika</em>, a možeš im poslati i direktni link.</li>
            <li>Svaki korisnik ima svoj <strong>nezavisan napredak</strong> (Znam/Ponovi) na tuđim javnim karticama.</li>
            <li>Dugme <strong>📋 Kopiraj sebi</strong> pravi tvoju vlastitu kopiju tuđeg špila koju možeš slobodno mijenjati.</li>
          </ul>
        </div>

        <div class="guide-block">
          <h3>5. Uvoz, izvoz i korisni savjeti</h3>
          <ul>
            <li>U meniju <strong>⋯</strong> unutar grupe imaš: masovni uvoz (brzi tekst, JSON, HTML), izvoz u JSON ili <strong>HTML (offline)</strong> fajl, te <strong>Resetuj napredak</strong> prije ponovnog prelaska gradiva.</li>
            <li>Dugme <strong>🌙 / ☀️</strong> mijenja tamnu i svijetlu temu, a u meniju <strong>👤</strong> možeš promijeniti lozinku.</li>
            <li><strong>Savjet za mobitel:</strong> u meniju browsera izaberi <em>Dodaj na početni ekran</em> (Add to Home Screen) da otvaraš kartice jednim dodirom kao aplikaciju.</li>
          </ul>
        </div>
      </div>

      <div class="form-actions">
        <button type="button" class="icon-btn primary" id="guideCloseOk">Razumijem</button>
      </div>
      `,
      (body) => {
        body.querySelector("#guideCloseOk").addEventListener("click", closeModal);
      }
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

  // --- Dijeljenje (Javno / Privatno) Modal ---
  function openShareModal(kind, item, onChanged) {
    const isSubject = kind === "subject";
    const shareUrl = `${window.location.origin}/${isSubject ? "subjects" : "groups"}/${item.id}`;
    let isPublic = Boolean(item.is_public);

    openModal(
      `Dijeljenje — ${item.name}`,
      `
      <p style="margin:0 0 12px;color:var(--text-muted);font-size:.9rem">
        ${
          isSubject
            ? "Kada je predmet javan, svi prijavljeni korisnici mogu učiti njegove grupe sa vlastitim napretkom ili ga kopirati sebi."
            : "Kada je grupa javna, svi prijavljeni korisnici mogu učiti njene kartice sa vlastitim napretkom ili je kopirati sebi."
        }
      </p>
      <label class="toggle-row">
        <div>
          <strong style="display:block;font-size:.95rem" id="shareStateTitle">${isPublic ? "🌐 Javno (podijeljeno)" : "🔒 Privatno (samo za tebe)"}</strong>
          <span class="form-hint" style="margin:0">Vidljivo drugim korisnicima u sekciji Podijeljeni špilovi</span>
        </div>
        <input type="checkbox" id="sharePublicToggle" ${isPublic ? "checked" : ""} />
      </label>

      <div id="shareLinkWrap" ${isPublic ? "" : "hidden"}>
        <div class="form-hint" style="margin-top:12px">Direktni link za dijeljenje:</div>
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
            titleEl.textContent = next ? "🌐 Javno (podijeljeno)" : "🔒 Privatno (samo za tebe)";
            linkWrap.hidden = !next;
            toast(next ? "Sada je javno i podijeljeno!" : "Postavljeno kao privatno");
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
      }
    );
  }

  // --- Kontrolna ploča (Dashboard) ---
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

    appRoot.innerHTML = `
      <header class="topbar">
        <div class="topbar-inner">
          <div class="brand-row">
            <div class="brand-left">
              <div class="brand-text">
                <h1 class="brand-title">Kartice za učenje</h1>
                <div class="brand-sub">Prijavljen/a kao ${esc(state.user.username)}</div>
              </div>
            </div>
            <div class="top-actions">
              <button type="button" class="icon-btn primary" id="newSubjectTopBtn">+ Predmet</button>
              <button type="button" class="icon-btn icon-only" id="guideTopBtn" title="Korisničko uputstvo">❓</button>
              <button type="button" class="icon-btn icon-only" data-theme-toggle title="Promijeni temu">${themeIcon()}</button>
              <div class="menu-wrap">
                <button type="button" class="icon-btn icon-only" id="accountMenuBtn" title="Račun">👤</button>
                <div class="dropdown-menu" id="accountMenu" hidden>
                  <button type="button" class="dropdown-item" id="guideMenuBtn">📖 Korisničko uputstvo</button>
                  <button type="button" class="dropdown-item" id="changePwBtn">🔑 Promijeni lozinku</button>
                  <div class="dropdown-sep"></div>
                  <button type="button" class="dropdown-item danger" id="logoutBtn">🚪 Odjavi se</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </header>

      <main class="container">
        <section class="stats-grid">
          <div class="stat-card">
            <div class="stat-label">Predmeti</div>
            <div class="stat-value">${stats.total_subjects}</div>
            <div class="stat-sub">${bsPlural(stats.total_groups, "grupa", "grupe", "grupa")}</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Kartice</div>
            <div class="stat-value">${stats.total_cards}</div>
            <div class="stat-sub">Ukupno u tvojim grupama</div>
          </div>
          <div class="stat-card success">
            <div class="stat-label">Naučeno</div>
            <div class="stat-value">${mastery}%</div>
            <div class="stat-sub">${stats.known_cards} / ${stats.total_cards} kartica</div>
          </div>
          <div class="stat-card warn">
            <div class="stat-label">Za ponoviti</div>
            <div class="stat-value">${stats.review_cards}</div>
            <div class="stat-sub">Označeno za vježbu</div>
          </div>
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
                    <div class="recent-subject">${esc(g.subject_name)}</div>
                    <h3 class="recent-name">${esc(g.name)}</h3>
                    <div class="entity-meta">
                      <span>${bsPlural(g.card_count, "kartica", "kartice", "kartica")}</span>
                      ${g.is_public ? `<span class="pill public">🌐 Javno</span>` : ""}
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
                  ? `<span class="pill public">🌐 Javno</span>`
                  : s.public_group_count > 0
                  ? `<span class="pill public">🌐 ${bsPlural(s.public_group_count, "javna grupa", "javne grupe", "javnih grupa")}</span>`
                  : "";
                return `
                  <article class="entity-card accent-${esc(s.color)}" data-open-subject="${s.id}">
                    <div class="entity-top">
                      <div>
                        <h3 class="entity-title">${esc(s.name)}</h3>
                        ${s.description ? `<p class="entity-desc">${esc(s.description)}</p>` : ""}
                      </div>
                      <div class="entity-actions">
                        <button type="button" class="card-mini-btn" data-share-subject="${s.id}" title="Dijeljenje">${s.is_public ? "🌐" : "🔗"}</button>
                        <button type="button" class="card-mini-btn" data-edit-subject="${s.id}" title="Uredi predmet">✏️</button>
                        <button type="button" class="card-mini-btn danger" data-delete-subject="${s.id}" title="Obriši predmet">🗑️</button>
                      </div>
                    </div>
                    <div class="entity-meta">
                      <span class="pill accent">${bsPlural(s.group_count, "grupa", "grupe", "grupa")}</span>
                      <span class="pill">${bsPlural(s.card_count, "kartica", "kartice", "kartica")}</span>
                      ${sharedBadge}
                      ${s.review_count ? `<span class="pill warn">📌 ${s.review_count} za ponoviti</span>` : ""}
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
            <h3>Još nema predmeta</h3>
            <p>Kreiraj predmet (npr. Mikrobiologija ili Patologija), pa dodaj ispitne grupe i kartice.</p>
            <button type="button" class="icon-btn primary" id="emptyNewSubjectBtn">+ Kreiraj prvi predmet</button>
          </div>
        `
        }

        <div class="section-header">
          <h2 class="section-title">🌐 Podijeljeni špilovi drugih korisnika</h2>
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
                        <button type="button" class="icon-btn small" data-clone-subject="${s.id}" title="Kopiraj ovaj predmet na svoj račun">📋 Kopiraj</button>
                      </div>
                    </div>
                    <div class="entity-meta">
                      <span class="pill public">od @${esc(s.owner_username)}</span>
                      <span class="pill accent">${bsPlural(s.group_count, "grupa", "grupe", "grupa")}</span>
                      <span class="pill">${bsPlural(s.card_count, "kartica", "kartice", "kartica")}</span>
                      ${s.review_count ? `<span class="pill warn">📌 ${s.review_count}</span>` : ""}
                    </div>
                    <div class="mini-progress">
                      <div class="progress-bar"><div class="progress-fill" style="width:${p}%"></div></div>
                      <span>Tvoj napredak: ${s.known_count}/${s.card_count} (${p}%)</span>
                    </div>
                  </article>
                `;
              })
              .join("")}
          </section>
        `
            : `
          <div class="empty-state" style="padding:22px 18px">
            <p style="margin:0">Trenutno nema javnih predmeta od drugih korisnika. Uključi opciju <strong>Javno</strong> na bilo kojem predmetu ili grupi da ga podijeliš s kolegama.</p>
          </div>
        `
        }
      </main>
    `;

    appRoot.querySelector("[data-theme-toggle]").addEventListener("click", toggleTheme);
    bindAccountMenu();

    document.getElementById("newSubjectTopBtn").addEventListener("click", () => openSubjectModal());
    document.getElementById("guideTopBtn").addEventListener("click", () => openUserGuideModal());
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
          `Obrisati "${subj.name}" zajedno sa svim grupama i karticama? Ova radnja se ne može poništiti.`,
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
          <input class="form-input" name="name" required maxlength="120" value="${esc(existing?.name || "")}" placeholder="npr. Mikrobiologija, Patologija..." />
        </div>
        <div class="form-group">
          <label class="form-label">Opis (opcionalno)</label>
          <input class="form-input" name="description" maxlength="400" value="${esc(existing?.description || "")}" placeholder="npr. 4. semestar" />
        </div>
        <div class="form-group">
          <label class="form-label">Boja predmeta</label>
          <div class="color-swatches">
            ${COLORS.map(
              (c) => `
              <button type="button" class="color-swatch accent-${c.key} ${selectedColor === c.key ? "selected" : ""}" data-color="${c.key}" title="${c.label}"></button>
            `
            ).join("")}
          </div>
        </div>
        <div class="form-group">
          <label class="toggle-row">
            <div>
              <strong style="display:block;font-size:.9rem">🌐 Javno (podijeli sa drugim korisnicima)</strong>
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

  // --- Prikaz predmeta (Grupe / Ispiti) ---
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
    const reviewCards = groups.reduce((acc, g) => acc + g.review_count, 0);
    const p = pct(knownCards, totalCards);

    appRoot.innerHTML = `
      <header class="topbar">
        <div class="topbar-inner">
          <div class="brand-row">
            <div class="brand-left">
              <button type="button" class="icon-btn icon-only" id="backDashBtn" title="Nazad na pregled">←</button>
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
                <button type="button" class="icon-btn primary" id="newGroupTopBtn">+ Grupa</button>
                <button type="button" class="icon-btn ${subj.is_public ? "active" : ""}" id="shareSubjBtn" title="Dijeljenje">${subj.is_public ? "🌐 Javno" : "🔗 Podijeli"}</button>
                <button type="button" class="icon-btn icon-only" id="editSubjBtn" title="Uredi predmet">✏️</button>
              `
                  : `
                <button type="button" class="icon-btn primary" id="cloneSubjTopBtn">📋 Kopiraj sebi</button>
              `
              }
              <button type="button" class="icon-btn icon-only" data-theme-toggle title="Promijeni temu">${themeIcon()}</button>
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
              <span class="pill success">✅ ${knownCards} naučeno</span>
              ${reviewCards ? `<span class="pill warn">📌 ${reviewCards} za ponoviti</span>` : ""}
              ${subj.is_public ? `<span class="pill public">🌐 Javno</span>` : ""}
              ${!isOwner ? `<span class="pill public">od @${esc(subj.owner_username)}</span>` : ""}
            </div>
            <strong style="font-size:.9rem;color:var(--text-muted)">${p}% savladano</strong>
          </div>
          <div class="progress-bar"><div class="progress-fill" style="width:${p}%;background:var(--accent, var(--primary))"></div></div>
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
                          <button type="button" class="card-mini-btn" data-share-group="${g.id}" title="Dijeljenje">${g.effective_public ? "🌐" : "🔗"}</button>
                          <button type="button" class="card-mini-btn" data-edit-group="${g.id}" title="Uredi grupu">✏️</button>
                          <button type="button" class="card-mini-btn danger" data-delete-group="${g.id}" title="Obriši grupu">🗑️</button>
                        `
                            : `
                          <button type="button" class="icon-btn small" data-clone-group="${g.id}" title="Kopiraj ovu grupu sebi">📋 Kopiraj</button>
                        `
                        }
                      </div>
                    </div>
                    <div class="entity-meta">
                      <span class="pill">${bsPlural(g.card_count, "kartica", "kartice", "kartica")}</span>
                      <span class="pill">${bsPlural(g.subtopic_count, "podtema", "podteme", "podtema")}</span>
                      ${g.effective_public ? `<span class="pill public">🌐 Javno</span>` : ""}
                      ${g.review_count ? `<span class="pill warn">📌 ${g.review_count} za ponoviti</span>` : ""}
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
            <h3>Još nema grupa u predmetu ${esc(subj.name)}</h3>
            <p>${isOwner ? 'Kreiraj grupe kao što su "Ispit 1", "Ispit 2" ili "Parcijala" da organizuješ kartice.' : "Vlasnik još nije dodao javne grupe u ovaj predmet."}</p>
            ${isOwner ? '<button type="button" class="icon-btn primary" id="emptyNewGroupBtn">+ Kreiraj prvu grupu</button>' : ""}
          </div>
        `
        }
      </main>
    `;

    appRoot.querySelector("[data-theme-toggle]").addEventListener("click", toggleTheme);
    document.getElementById("backDashBtn").addEventListener("click", () => navigate("/"));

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
          `Obrisati "${grp.name}" i sve njene kartice (${grp.card_count})?`,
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
          <input class="form-input" name="name" required maxlength="120" value="${esc(existing?.name || "")}" placeholder="npr. Ispit 1, Ispit 2, Gljive..." />
        </div>
        <div class="form-group">
          <label class="form-label">Opis (opcionalno)</label>
          <input class="form-input" name="description" maxlength="400" value="${esc(existing?.description || "")}" placeholder="npr. Poglavlja 1–4" />
        </div>
        <div class="form-group">
          <label class="toggle-row">
            <div>
              <strong style="display:block;font-size:.9rem">🌐 Javno (podijeli ovu grupu)</strong>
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

  // --- Prikaz učenja grupe (po template.html) ---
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
      const s = c.subtopic || "Opšte";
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
          <div class="brand-row with-controls">
            <div class="brand-left">
              <button type="button" class="icon-btn icon-only" id="backSubjectBtn" title="Nazad na ${esc(grp.subject_name)}">←</button>
              <div class="brand-text">
                <h1 class="brand-title" id="groupTitle">${esc(grp.name)}</h1>
                <div class="brand-sub" id="groupSubtitle">${esc(grp.subject_name)}</div>
              </div>
            </div>
            <div class="top-actions">
              ${
                isOwner
                  ? `<button type="button" class="icon-btn primary" id="addCardTopBtn">+ Kartica</button>`
                  : `<button type="button" class="icon-btn primary" id="cloneGroupTopBtn">📋 Kopiraj sebi</button>`
              }
              <button type="button" class="icon-btn ${state.study.mode === "list" ? "active" : ""}" id="modeToggleBtn" title="Promijeni prikaz">
                <span id="modeToggleText">${state.study.mode === "study" ? "Lista" : "1-po-1"}</span>
              </button>
              <button type="button" class="icon-btn icon-only" id="shuffleBtn" title="Izmiješaj kartice">🔀</button>
              <button type="button" class="icon-btn icon-only" data-theme-toggle title="Tamna/Svijetla tema">${themeIcon()}</button>
              <div class="menu-wrap">
                <button type="button" class="icon-btn icon-only" id="groupMoreBtn" title="Više opcija">⋯</button>
                <div class="dropdown-menu" id="groupMoreMenu" hidden>
                  ${
                    isOwner
                      ? `<button type="button" class="dropdown-item" id="shareGroupMenuBtn">${grp.effective_public ? "🌐 Dijeljenje (Javno)" : "🔗 Podijeli grupu"}</button>`
                      : `<button type="button" class="dropdown-item" id="copyGroupLinkBtn">🔗 Kopiraj link</button>`
                  }
                  ${isOwner ? `<button type="button" class="dropdown-item" id="importCardsBtn">📥 Uvezi kartice</button>` : ""}
                  <button type="button" class="dropdown-item" id="exportJsonBtn">📤 Izvezi JSON</button>
                  <button type="button" class="dropdown-item" id="exportHtmlBtn">📄 Izvezi HTML (offline)</button>
                  <div class="dropdown-sep"></div>
                  ${isOwner ? `<button type="button" class="dropdown-item" id="editGroupMenuBtn">✏️ Uredi grupu</button>` : ""}
                  <button type="button" class="dropdown-item danger" id="resetProgressBtn">↺ Resetuj napredak</button>
                </div>
              </div>
            </div>
          </div>

          <div class="controls-row">
            <div class="chips" id="statusChips">
              <button class="chip ${state.study.statusFilter === "all" ? "active" : ""}" data-filter="all" type="button" id="chipAll">Sve (0)</button>
              <button class="chip ${state.study.statusFilter === "review" ? "active" : ""}" data-filter="review" type="button" id="chipReview">📌 Za ponoviti (0)</button>
              <button class="chip ${state.study.statusFilter === "known" ? "active" : ""}" data-filter="known" type="button" id="chipKnown">✅ Znam (0)</button>
              <button class="chip ${state.study.statusFilter === "unmarked" ? "active" : ""}" data-filter="unmarked" type="button" id="chipUnmarked">Neoznačeno (0)</button>
            </div>
            <div class="search-row">
              <input
                type="search"
                id="searchInput"
                class="search-input"
                value="${esc(state.study.search)}"
                placeholder="Pretraži pitanja, odgovore, podteme..."
                autocomplete="off"
              />
            </div>
          </div>
        </div>
      </header>

      <main class="container study-container">
        <div class="subchips" id="subChips"></div>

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

    document.getElementById("shareGroupMenuBtn")?.addEventListener("click", () => {
      moreMenu.hidden = true;
      openShareModal("group", grp, () => loadGroupView(grp.id, true));
    });
    document.getElementById("copyGroupLinkBtn")?.addEventListener("click", () => {
      moreMenu.hidden = true;
      copyText(`${window.location.origin}/groups/${grp.id}`);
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
        `Poništiti sve oznake Znam i Ponovi za grupu "${grp.name}"?`,
        "Resetuj",
        async () => {
          await api(`/api/groups/${grp.id}/reset-progress`, { method: "POST" });
          state.group.cards.forEach((c) => (c.status = "unmarked"));
          toast("Napredak je resetovan");
          updateGroupView();
        }
      );
    });

    document.getElementById("modeToggleBtn").addEventListener("click", () => {
      state.study.mode = state.study.mode === "study" ? "list" : "study";
      document.body.dataset.mode = state.study.mode;
      document.getElementById("modeToggleText").textContent = state.study.mode === "study" ? "Lista" : "1-po-1";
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

    // Swipe lijevo/desno na mobitelu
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
    const isOwner = Boolean(state.group?.is_owner);
    const flipped = state.study.flippedIds.has(card.id);
    const qTextHtml = card.question ? `<p class="question-text">${esc(card.question)}</p>` : "";
    const qImgHtml = card.question_image
      ? `<div class="card-image-wrap"><img class="card-image" src="${esc(card.question_image)}" alt="Slika pitanja" loading="lazy" /><button type="button" class="img-zoom-btn" data-zoom-img="${esc(card.question_image)}" data-zoom-label="Prednja slika">🔍</button></div>`
      : "";
    const optsHtml =
      card.options && card.options.length
        ? `<ul class="options-list">${card.options.map((o) => `<li>${esc(o)}</li>`).join("")}</ul>`
        : "";
    const aTextHtml = card.answer ? `<div class="answer-text">${formatAnswerHTML(card.answer)}</div>` : "";
    const aImgHtml = card.answer_image
      ? `<div class="card-image-wrap"><img class="card-image" src="${esc(card.answer_image)}" alt="Slika odgovora" loading="lazy" /><button type="button" class="img-zoom-btn" data-zoom-img="${esc(card.answer_image)}" data-zoom-label="Zadnja slika">🔍</button></div>`
      : "";
    const statusBadge =
      card.status === "known"
        ? '<span class="badge badge-status-known">✅ Znam</span>'
        : card.status === "review"
        ? '<span class="badge badge-status-review">📌 Ponovi</span>'
        : "";
    const srcHtml = card.source ? `<div class="source-tag">Izvor: ${esc(card.source)}</div>` : "";

    return `
      <article class="flashcard ${flipped ? "is-flipped" : ""} ${isCurrent ? "current-study-card" : ""}" data-id="${card.id}">
        <div class="card-header">
          <div class="badges">
            <span class="badge accent-${colorClass}">${esc(card.subtopic || "Opšte")}</span>
            ${statusBadge}
          </div>
          <div class="card-header-right">
            <span class="card-num">#${num}</span>
            ${
              isOwner
                ? `
              <button type="button" class="card-mini-btn" data-edit-card="${card.id}" title="Uredi karticu">✏️ Uredi</button>
              <button type="button" class="card-mini-btn danger" data-delete-card="${card.id}" title="Obriši karticu">🗑️</button>
            `
                : ""
            }
          </div>
        </div>
        <div class="card-face">
          <div class="face-label">Pitanje</div>
          ${qTextHtml}
          ${qImgHtml}
          ${optsHtml}
        </div>
        <div class="tap-hint">
          <span class="tap-hint-text"></span>
        </div>
        <div class="card-answer">
          <div class="face-label">Odgovor</div>
          ${aTextHtml}
          ${aImgHtml}
          ${srcHtml}
          <div class="mark-row">
            <button type="button" class="mark-btn known ${card.status === "known" ? "selected" : ""}" data-mark="known">✅ Znam</button>
            <button type="button" class="mark-btn review ${card.status === "review" ? "selected" : ""}" data-mark="review">📌 Ponovi</button>
          </div>
        </div>
      </article>
    `;
  }

  function updateGroupView() {
    if (state.view !== "group" || !state.group) return;
    const isOwner = Boolean(state.group.is_owner);
    const allCards = orderedCards();
    const allSubtopics = getSubtopics(state.group.cards || []);

    let known = 0;
    let review = 0;
    let unmarked = 0;
    for (const c of allCards) {
      if (c.status === "known") known++;
      else if (c.status === "review") review++;
      else unmarked++;
    }

    const ownerTag = isOwner
      ? state.group.effective_public
        ? " • 🌐 Javno"
        : ""
      : ` • od @${state.group.owner_username}`;

    document.getElementById("groupSubtitle").textContent =
      `${state.group.subject_name} • ${bsPlural(allCards.length, "kartica", "kartice", "kartica")} • ${bsPlural(allSubtopics.length, "podtema", "podteme", "podtema")}${ownerTag}`;
    document.getElementById("chipAll").textContent = `Sve (${allCards.length})`;
    document.getElementById("chipReview").textContent = `📌 Za ponoviti (${review})`;
    document.getElementById("chipKnown").textContent = `✅ Znam (${known})`;
    document.getElementById("chipUnmarked").textContent = `Neoznačeno (${unmarked})`;
    document.getElementById("knownCountLabel").textContent = `Naučeno: ${known} / ${allCards.length}`;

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
            ? `<div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
                <button type="button" class="icon-btn primary" id="emptyAddCardBtn">+ Dodaj karticu</button>
                <button type="button" class="icon-btn" id="emptyImportBtn">📥 Uvezi kartice</button>
              </div>`
            : ""
        }
      `;
      document.getElementById("emptyAddCardBtn")?.addEventListener("click", () => openCardModal());
      document.getElementById("emptyImportBtn")?.addEventListener("click", () => openImportModal());
      posLabel.textContent = "0 kartica";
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
        updateGroupView();
      });
      posLabel.textContent = "0 kartica";
      progressFill.style.width = "0%";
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
          `<h2 class="group-heading accent-${col}"><span>${esc(sub)}</span><span>${cards.length}</span></h2>`
        );
        for (const c of cards) {
          num++;
          parts.push(buildCardHTML(c, num, col, false));
        }
      }
      container.innerHTML = parts.join("");
      posLabel.textContent = `Prikazano: ${bsPlural(visible.length, "kartica", "kartice", "kartica")}`;
      progressFill.style.width = "100%";
    } else {
      const parts = visible.map((c, idx) => {
        const col = subtopicColor(c.subtopic || "Opšte", allSubtopics);
        return buildCardHTML(c, idx + 1, col, state.study.mode === "study" && idx === state.study.currentIndex);
      });
      container.innerHTML = parts.join("");

      if (state.study.mode === "study") {
        posLabel.textContent = `Kartica ${state.study.currentIndex + 1} / ${visible.length}`;
        progressFill.style.width = `${(((state.study.currentIndex + 1) / visible.length) * 100).toFixed(1)}%`;
        prevBtn.disabled = state.study.currentIndex === 0;
        nextBtn.disabled = state.study.currentIndex === visible.length - 1;
        flipBtn.disabled = false;
      } else {
        posLabel.textContent = `Prikazano ${visible.length} kartica (izmiješano)`;
        progressFill.style.width = "100%";
      }
    }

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
          confirmDialog("Obriši karticu", "Trajno obrisati ovu karticu?", "Obriši", async () => {
            await api(`/api/cards/${cardId}`, { method: "DELETE" });
            state.group.cards = state.group.cards.filter((x) => x.id !== cardId);
            toast("Kartica je obrisana");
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

  // --- Dodaj / Uredi karticu Modal ---
  function openCardModal(existing = null, defaultSubtopic = "") {
    const grp = state.group;
    const subtopics = getSubtopics(grp.cards || []);
    const initialSub = existing?.subtopic || defaultSubtopic || (state.study.subtopic !== "all" ? state.study.subtopic : "");
    let questionImage = existing?.question_image || "";
    let answerImage = existing?.answer_image || "";
    let uploading = false;

    openModal(
      existing ? "Uredi karticu" : "Dodaj karticu",
      `
      <div id="cardErr" class="form-error" hidden></div>
      <form id="cardForm">
        <div class="form-group">
          <label class="form-label">Podtema</label>
          <input class="form-input" name="subtopic" list="subtopicSuggestions" maxlength="120" value="${esc(initialSub)}" placeholder="npr. Kvasnice, Protozoe, Predavanje 1..." />
          <datalist id="subtopicSuggestions">
            ${subtopics.map((s) => `<option value="${esc(s)}"></option>`).join("")}
          </datalist>
        </div>

        <div class="side-box" data-paste-target="question">
          <div class="side-box-title">Prednja strana (Pitanje) — Tekst, slika ili oboje</div>
          <textarea class="form-textarea" name="question" rows="3" placeholder="Unesi tekst pitanja (opcionalno ako dodaješ sliku)...">${esc(existing?.question || "")}</textarea>
          <div class="img-picker-row">
            <label class="icon-btn small" style="margin:0">
              📷 <span id="qImgBtnLabel">${questionImage ? "Promijeni sliku" : "Dodaj sliku"}</span>
              <input type="file" id="qImgInput" accept="image/*" hidden />
            </label>
            <button type="button" class="icon-btn small danger" id="qImgRemove" ${questionImage ? "" : "hidden"}>✕ Ukloni</button>
            <span class="form-hint" style="margin:0">Savjet: klikni ovdje i zalijepi (Ctrl+V)</span>
          </div>
          <div id="qImgPreview" class="img-preview-box" ${questionImage ? "" : "hidden"}>
            ${questionImage ? `<img src="${esc(questionImage)}" alt="Pregled prednje slike" />` : ""}
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Ponuđeni odgovori (opcionalno, jedan po redu)</label>
          <textarea class="form-textarea" name="options" rows="2" style="min-height:56px" placeholder="a) Opcija 1&#10;b) Opcija 2">${esc((existing?.options || []).join("\n"))}</textarea>
        </div>

        <div class="side-box" data-paste-target="answer">
          <div class="side-box-title">Zadnja strana (Odgovor) — Tekst, slika ili oboje</div>
          <textarea class="form-textarea" name="answer" rows="3" placeholder="Unesi odgovor (opcionalno ako dodaješ sliku; započni red sa '- ' za listu)...">${esc(existing?.answer || "")}</textarea>
          <div class="img-picker-row">
            <label class="icon-btn small" style="margin:0">
              📷 <span id="aImgBtnLabel">${answerImage ? "Promijeni sliku" : "Dodaj sliku"}</span>
              <input type="file" id="aImgInput" accept="image/*" hidden />
            </label>
            <button type="button" class="icon-btn small danger" id="aImgRemove" ${answerImage ? "" : "hidden"}>✕ Ukloni</button>
            <span class="form-hint" style="margin:0">Savjet: klikni ovdje i zalijepi (Ctrl+V)</span>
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
          lbl.textContent = "Učitavanje...";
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
          try {
            if (existing) {
              const updated = await api(`/api/cards/${existing.id}`, { method: "PUT", body: payload });
              const idx = state.group.cards.findIndex((c) => c.id === existing.id);
              if (idx >= 0) state.group.cards[idx] = updated;
              toast("Kartica je ažurirana");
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

  // --- Masovni uvoz Modal ---
  function openImportModal() {
    const grp = state.group;
    let mode = "text";

    function renderBody() {
      const container = document.getElementById("importTabContent");
      if (!container) return;
      if (mode === "text") {
        container.innerHTML = `
          <div class="form-group">
            <label class="form-label">Podrazumijevana podtema (ako nije navedena u redu)</label>
            <input class="form-input" id="impDefaultSub" value="Opšte" />
          </div>
          <div class="form-group">
            <label class="form-label">Zalijepi kartice (jedna po redu)</label>
            <textarea class="form-textarea" id="impText" rows="7" placeholder="Podtema | Pitanje | Odgovor&#10;Gljive | Uzročnik soora? | Candida albicans&#10;Vektor malarije? | Ženka komarca Anopheles"></textarea>
            <div class="form-hint">Format: <code>Podtema | Pitanje | Odgovor</code> ili <code>Pitanje | Odgovor</code>. Za novi red koristi <code>\\n</code>.</div>
          </div>
        `;
      } else if (mode === "json") {
        container.innerHTML = `
          <div class="form-group">
            <label class="form-label">Učitaj JSON fajl (opcionalno)</label>
            <input type="file" id="impFile" accept=".json,application/json" class="form-input" />
          </div>
          <div class="form-group">
            <label class="form-label">Ili zalijepi JSON</label>
            <textarea class="form-textarea" id="impJson" rows="7" placeholder='[{"subtopic": "Gljive", "question": "...", "options": ["a) ..."], "answer": "...", "source": "..."}]'></textarea>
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
            <textarea class="form-textarea" id="impHtml" rows="7" placeholder="Zalijepi HTML fajl ili blokove kartica..."></textarea>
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

  // --- Prečice na tastaturi ---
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

  // --- Pokretanje ---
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
