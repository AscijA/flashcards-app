export const COLORS = [
  { key: "primary", label: "Plava" },
  { key: "fungi", label: "Ljubičasta" },
  { key: "parasite", label: "Tirkizna" },
  { key: "warn", label: "Žuta" },
  { key: "rose", label: "Crvena" },
  { key: "cyan", label: "Zelena" },
];

export const PALETTE = ["primary", "fungi", "parasite", "warn", "cyan", "rose"];

const OFFLINE_QUEUE_KEY = "fc_offline_queue_v1";

export function colorForKey(key, list) {
  const idx = (list || []).findIndex((x) => x.toLowerCase() === String(key || "").toLowerCase());
  return PALETTE[(idx >= 0 ? idx : 0) % PALETTE.length];
}

export function bsPlural(n, one, few, many) {
  const abs = Math.abs(Number(n) || 0);
  const mod100 = abs % 100;
  const mod10 = abs % 10;
  if (mod100 >= 11 && mod100 <= 19) return `${n} ${many}`;
  if (mod10 === 1) return `${n} ${one}`;
  if (mod10 >= 2 && mod10 <= 4) return `${n} ${few}`;
  return `${n} ${many}`;
}

export function pct(known, total) {
  return total ? Math.round((known / total) * 100) : 0;
}

export function isCardDue(card) {
  if (card.status === "review") return true;
  if (!card.next_review_at) return false;
  const dueMs = Date.parse(card.next_review_at.replace(" ", "T") + "Z");
  return !Number.isNaN(dueMs) && dueMs <= Date.now();
}

export function formatExamCountdown(examDate) {
  if (!examDate) return "";
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(`${examDate}T00:00:00`);
  if (Number.isNaN(target.getTime())) return "";
  const diffDays = Math.round((target.getTime() - today.getTime()) / 86400000);
  if (diffDays < 0) return "";
  if (diffDays === 0) return "Ispit danas";
  if (diffDays === 1) return "Ispit sutra";
  return `Za ${bsPlural(diffDays, "dan", "dana", "dana")}`;
}

export function predictIntervals(card) {
  const prevInterval = card.interval_days || 0;
  const prevStreak = card.streak || 0;
  const prevEase = Number(card.ease) || 2.5;

  const hardDays = prevInterval <= 1 ? 1 : Math.min(60, Math.max(prevInterval + 1, Math.round(prevInterval * 1.2)));
  const goodStreak = prevStreak + 1;
  const goodDays =
    goodStreak === 1 ? 1 : goodStreak === 2 ? 3 : Math.min(120, Math.max(prevInterval + 1, Math.round(prevInterval * prevEase)));
  const easyEase = Math.min(3.0, prevEase + 0.15);
  const easyDays =
    goodStreak === 1 ? 4 : goodStreak === 2 ? 10 : Math.min(180, Math.max(prevInterval + 3, Math.round(prevInterval * easyEase * 1.3)));

  return {
    again: "<10m",
    hard: `${hardDays}d`,
    good: `${goodDays}d`,
    easy: `${easyDays}d`,
  };
}

export function doesOptionMatchAnswer(optionText, answerText) {
  const opt = (optionText || "").trim().toLowerCase();
  const ans = (answerText || "").trim().toLowerCase();
  if (!opt || !ans) return null;
  const optPrefix = opt.match(/^([a-f])[).:]\s*/);
  const ansPrefix = ans.match(/^([a-f])[).:]\s*/);
  if (optPrefix && ansPrefix) return optPrefix[1] === ansPrefix[1];
  const cleanOpt = opt.replace(/^[a-f][).:]\s*/, "").trim();
  if (cleanOpt.length >= 3 && ans.includes(cleanOpt)) return true;
  return false;
}

export async function api(url, options = {}) {
  const headers = { "X-Requested-With": "fetch", ...(options.headers || {}) };
  let body = options.body;
  if (body && typeof body !== "string" && !(body instanceof Blob) && !(body instanceof ArrayBuffer)) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(body);
  }
  const res = await fetch(url, { credentials: "same-origin", ...options, headers, body });
  let data = {};
  try {
    data = await res.json();
  } catch (_) {}
  if (!res.ok) {
    const err = new Error(data.error || `Zahtjev nije uspio (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export async function compressImageIfNeeded(file) {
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

export async function uploadImageFile(file) {
  if (!file || !file.type.startsWith("image/")) {
    throw new Error("Odaberi PNG, JPEG, WebP ili GIF sliku");
  }
  const prepared = await compressImageIfNeeded(file);
  if (prepared.size > 5 * 1024 * 1024) throw new Error("Slika je prevelika (maks. 5 MB)");
  const res = await fetch("/api/uploads", {
    method: "POST",
    credentials: "same-origin",
    headers: {
      "X-Requested-With": "fetch",
      "Content-Type": prepared.type || "application/octet-stream",
    },
    body: prepared,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Greška pri učitavanju slike");
  return data.url;
}

export async function uploadApkgFile(groupId, file) {
  if (!file) throw new Error("Odaberi .apkg fajl");
  if (file.size > 25 * 1024 * 1024) throw new Error("Anki fajl je prevelik (maks. 25 MB)");
  const res = await fetch(`/api/groups/${groupId}/import-apkg`, {
    method: "POST",
    credentials: "same-origin",
    headers: {
      "X-Requested-With": "fetch",
      "Content-Type": "application/octet-stream",
    },
    body: file,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Greška pri uvozu .apkg fajla");
  return data;
}

// Offline rating sync queue
export function queueOfflineRating(cardId, body) {
  try {
    const q = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || "[]");
    q.push({ cardId, body, ts: Date.now() });
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(q.slice(-200)));
  } catch (_) {}
}

export async function flushOfflineRatings() {
  let q = [];
  try {
    q = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || "[]");
  } catch (_) {
    return 0;
  }
  if (!q.length || !navigator.onLine) return 0;
  const remaining = [];
  let synced = 0;
  for (const item of q) {
    try {
      await api(`/api/cards/${item.cardId}/status`, { method: "PATCH", body: item.body });
      synced++;
    } catch (err) {
      if (!err.status) remaining.push(item);
    }
  }
  try {
    if (remaining.length) localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(remaining));
    else localStorage.removeItem(OFFLINE_QUEUE_KEY);
  } catch (_) {}
  return synced;
}

export async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (_) {
    const inp = document.createElement("input");
    inp.value = text;
    document.body.appendChild(inp);
    inp.select();
    document.execCommand("copy");
    inp.remove();
    return true;
  }
}
