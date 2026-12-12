#!/usr/bin/env python3
"""Minimal-footprint Flashcards Web App server (Python 3 stdlib + SQLite)."""

from __future__ import annotations

import base64
import html
import json
import mimetypes
import os
import re
import secrets
import signal
import sqlite3
import sys
import threading
import time
from collections import defaultdict
from html.parser import HTMLParser
from http import HTTPStatus
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import db

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"
UPLOADS_DIR = db.DB_PATH.parent / "uploads"
mimetypes.add_type("application/manifest+json", ".webmanifest")
mimetypes.add_type("image/svg+xml", ".svg")
HOST = os.environ.get("HOST", "0.0.0.0")
PORT = int(os.environ.get("PORT", "8080"))
ALLOW_REGISTRATION = os.environ.get("ALLOW_REGISTRATION", "true").lower() in {"1", "true", "yes", "on"}
SECURE_COOKIES = os.environ.get("SECURE_COOKIES", "false").lower() in {"1", "true", "yes", "on"}
MAX_BODY_BYTES = 2 * 1024 * 1024  # 2 MB for JSON API
MAX_IMAGE_BYTES = 5 * 1024 * 1024  # 5 MB for uploaded images
SESSION_COOKIE = "fc_session"

IMAGE_SIGNATURES = (
    (b"\x89PNG\r\n\x1a\n", ".png", "image/png"),
    (b"\xff\xd8\xff", ".jpg", "image/jpeg"),
    (b"GIF87a", ".gif", "image/gif"),
    (b"GIF89a", ".gif", "image/gif"),
)


def detect_image_type(data: bytes) -> tuple[str, str] | None:
    for sig, ext, mime in IMAGE_SIGNATURES:
        if data.startswith(sig):
            return ext, mime
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return ".webp", "image/webp"
    return None


def validate_user_image_url(user_id: int, url: str) -> str:
    url = (url or "").strip()
    if not url:
        return ""
    if re.fullmatch(rf"/api/uploads/{user_id}/[a-f0-9]{{32}}\.(?:png|jpg|webp|gif)", url):
        return url
    return ""


def resolve_upload_file(user_id: int, image_url: str) -> Path | None:
    if not validate_user_image_url(user_id, image_url):
        return None
    filename = image_url.rsplit("/", 1)[-1]
    target = (UPLOADS_DIR / str(user_id) / filename).resolve()
    base = (UPLOADS_DIR / str(user_id)).resolve()
    if not str(target).startswith(str(base)):
        return None
    return target


def cleanup_orphan_images(user_id: int, image_urls: list[str]) -> None:
    for url in set(image_urls):
        if not url or db.is_image_referenced(user_id, url):
            continue
        fpath = resolve_upload_file(user_id, url)
        if fpath and fpath.is_file():
            try:
                fpath.unlink()
            except OSError:
                pass


def decode_data_uri_to_upload(user_id: int, data_uri: str) -> str:
    """Save a validated data:image/...;base64,... string into the user's uploads folder."""
    if not data_uri or not isinstance(data_uri, str):
        return ""
    m = re.match(r"^data:image/[a-zA-Z0-9+.-]+;base64,([A-Za-z0-9+/=\s]+)$", data_uri.strip())
    if not m:
        return ""
    try:
        raw = base64.b64decode(m.group(1), validate=True)
    except Exception:
        return ""
    if not raw or len(raw) > MAX_IMAGE_BYTES:
        return ""
    detected = detect_image_type(raw)
    if not detected:
        return ""
    ext, _ = detected
    filename = f"{secrets.token_hex(16)}{ext}"
    user_dir = UPLOADS_DIR / str(user_id)
    user_dir.mkdir(parents=True, exist_ok=True)
    (user_dir / filename).write_bytes(raw)
    return f"/api/uploads/{user_id}/{filename}"


def image_to_data_uri(user_id: int, image_url: str) -> str:
    fpath = resolve_upload_file(user_id, image_url)
    if not fpath or not fpath.is_file():
        return ""
    try:
        raw = fpath.read_bytes()
        detected = detect_image_type(raw)
        if not detected:
            return ""
        _, mime = detected
        return f"data:{mime};base64,{base64.b64encode(raw).decode('ascii')}"
    except OSError:
        return ""

# Simple in-memory sliding-window rate limiter for auth routes
_rate_lock = threading.Lock()
_rate_buckets: dict[str, list[float]] = defaultdict(list)
RATE_LIMIT_MAX = 25
RATE_LIMIT_WINDOW = 900  # 15 minutes


def is_rate_limited(client_ip: str) -> bool:
    now = time.monotonic()
    cutoff = now - RATE_LIMIT_WINDOW
    with _rate_lock:
        entries = [t for t in _rate_buckets[client_ip] if t > cutoff]
        if len(entries) >= RATE_LIMIT_MAX:
            _rate_buckets[client_ip] = entries
            return True
        entries.append(now)
        _rate_buckets[client_ip] = entries
        # Opportunistic cleanup to keep memory tiny
        if len(_rate_buckets) > 1000:
            stale = [k for k, v in _rate_buckets.items() if not v or v[-1] <= cutoff]
            for k in stale:
                del _rate_buckets[k]
    return False


class TemplateFlashcardHTMLParser(HTMLParser):
    """Extracts flashcards from HTML matching template.html's <article class='flashcard'> structure."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.cards: list[dict] = []
        self._in_card = False
        self._card_depth = 0
        self._cur: dict | None = None
        self._capture: str | None = None
        self._capture_depth = 0
        self._buf: list[str] = []
        self._in_options = False
        self._options_depth = 0
        self._in_opt_li = False
        self._in_ans_li = False

    @staticmethod
    def _classes(attrs: list[tuple[str, str | None]]) -> set[str]:
        for k, v in attrs:
            if k == "class" and v:
                return set(v.split())
        return set()

    @staticmethod
    def _attr(attrs: list[tuple[str, str | None]], name: str) -> str:
        for k, v in attrs:
            if k == name and v is not None:
                return v
        return ""

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        classes = self._classes(attrs)
        if not self._in_card and tag == "article" and "flashcard" in classes:
            self._in_card = True
            self._card_depth = 1
            sub = self._attr(attrs, "data-sub").strip() or db.DEFAULT_SUBTOPIC
            raw_tags = self._attr(attrs, "data-tags").strip()
            grp_attr = self._attr(attrs, "data-group").strip()
            tags = db.normalize_tags(raw_tags) if raw_tags else ([grp_attr.capitalize()] if grp_attr else [])
            self._cur = {"subtopic": sub, "tags": tags, "question": "", "options": [], "answer": "", "source": ""}
            return

        if not self._in_card:
            return

        self._card_depth += 1

        if self._capture:
            self._capture_depth += 1
            if self._capture == "answer":
                if tag == "br":
                    self._buf.append("\n")
                elif tag == "li":
                    self._in_ans_li = True
                    self._buf.append("\n- ")
                elif tag in {"p", "div"} and self._buf:
                    self._buf.append("\n")
            return

        if "question-text" in classes:
            self._capture = "question"
            self._capture_depth = 1
            self._buf = []
        elif "answer-text" in classes:
            self._capture = "answer"
            self._capture_depth = 1
            self._buf = []
        elif "source-tag" in classes:
            self._capture = "source"
            self._capture_depth = 1
            self._buf = []
        elif "options-list" in classes:
            self._in_options = True
            self._options_depth = 1
        elif self._in_options:
            self._options_depth += 1
            if tag == "li":
                self._in_opt_li = True
                self._buf = []

    def handle_endtag(self, tag: str) -> None:
        if not self._in_card:
            return

        if self._capture:
            self._capture_depth -= 1
            if self._capture == "answer" and tag == "li":
                self._in_ans_li = False
            if self._capture_depth == 0:
                text = "".join(self._buf).strip()
                if self._cur is not None:
                    if self._capture == "source":
                        text = re.sub(r"^(Izvor|Source)\s*:\s*", "", text, flags=re.IGNORECASE).strip()
                    elif self._capture == "answer":
                        lines = [ln.rstrip() for ln in text.splitlines()]
                        text = "\n".join(lines).strip()
                    self._cur[self._capture] = text
                self._capture = None
                self._buf = []
        elif self._in_options:
            if tag == "li" and self._in_opt_li:
                opt = "".join(self._buf).strip()
                if opt and self._cur is not None:
                    self._cur["options"].append(opt)
                self._in_opt_li = False
                self._buf = []
            self._options_depth -= 1
            if self._options_depth == 0:
                self._in_options = False

        self._card_depth -= 1
        if self._card_depth == 0:
            if self._cur and self._cur["question"] and self._cur["answer"]:
                self.cards.append(self._cur)
            self._in_card = False
            self._cur = None

    def handle_data(self, data: str) -> None:
        if self._capture or self._in_opt_li:
            self._buf.append(data)


def parse_template_html(raw_html: str) -> list[dict]:
    parser = TemplateFlashcardHTMLParser()
    parser.feed(raw_html)
    return parser.cards


def format_answer_html(answer: str) -> str:
    """Safely render plain-text answer with newlines and bullet points for HTML export."""
    lines = answer.splitlines()
    out: list[str] = []
    in_list = False
    for line in lines:
        stripped = line.strip()
        if stripped.startswith(("- ", "• ", "* ")):
            if not in_list:
                out.append("<ul>")
                in_list = True
            out.append(f"<li>{html.escape(stripped[2:].strip())}</li>")
        else:
            if in_list:
                out.append("</ul>")
                in_list = False
            if stripped:
                out.append(f"<p style='margin:0 0 6px'>{html.escape(stripped)}</p>")
    if in_list:
        out.append("</ul>")
    return "".join(out) or html.escape(answer)


def export_group_standalone_html(user_id: int, group: dict) -> str:
    """Export a group as a clean standalone HTML file matching template.html."""
    cards = group.get("cards", [])
    title = f"{group['subject_name']} — {group['name']}"
    subtopics: list[str] = []
    for c in cards:
        st = c["subtopic"] or db.DEFAULT_SUBTOPIC
        if st not in subtopics:
            subtopics.append(st)

    cards_html_parts: list[str] = []
    num = 0
    for st in subtopics:
        st_cards = [c for c in cards if (c["subtopic"] or db.DEFAULT_SUBTOPIC) == st]
        cards_html_parts.append(
            f'<h2 class="group-heading" data-heading-sub="{html.escape(st)}">'
            f'<span>{html.escape(st)}</span><span>{len(st_cards)}</span></h2>'
        )
        for c in st_cards:
            num += 1
            q_text_html = f'<p class="question-text">{html.escape(c["question"])}</p>' if c.get("question") else ""
            q_img_uri = image_to_data_uri(user_id, c.get("question_image", ""))
            q_img_html = f'<img class="card-img" src="{q_img_uri}" alt="Question image" />' if q_img_uri else ""
            opts_html = ""
            if c.get("options"):
                items = "".join(f"<li>{html.escape(o)}</li>" for o in c["options"])
                opts_html = f'<ul class="options-list">{items}</ul>'
            a_text_html = f'<div class="answer-text">{format_answer_html(c["answer"])}</div>' if c.get("answer") else ""
            a_img_uri = image_to_data_uri(user_id, c.get("answer_image", ""))
            a_img_html = f'<img class="card-img" src="{a_img_uri}" alt="Answer image" />' if a_img_uri else ""
            src_html = (
                f'<div class="source-tag">Izvor: {html.escape(c["source"])}</div>'
                if c.get("source")
                else ""
            )
            tags_attr = ";".join(c.get("tags") or [])
            tags_badges = "".join(
                f'<span class="badge badge-tag">{html.escape(t)}</span>' for t in (c.get("tags") or [])
            )
            cards_html_parts.append(
                f"""
      <article class="flashcard" data-id="c{c['id']}" data-sub="{html.escape(st)}" data-tags="{html.escape(tags_attr)}">
        <div class="card-header">
          <div class="badges">{tags_badges}<span class="badge badge-sub">{html.escape(st)}</span></div>
          <span class="card-num">#{num}</span>
        </div>
        <div class="card-face">
          <div class="face-label">Pitanje</div>
          {q_text_html}
          {q_img_html}
          {opts_html}
        </div>
        <div class="tap-hint"><span class="tap-hint-text"></span></div>
        <div class="card-answer">
          <div class="face-label">Odgovor</div>
          {a_text_html}
          {a_img_html}
          {src_html}
          <div class="mark-row">
            <button type="button" class="mark-btn known" data-mark="known">✅ Znam</button>
            <button type="button" class="mark-btn review" data-mark="review">📌 Ponovi</button>
          </div>
        </div>
      </article>"""
            )

    cards_html = "\n".join(cards_html_parts)
    safe_title = html.escape(title)
    safe_group_name = html.escape(group["name"])
    safe_subject_name = html.escape(group["subject_name"])
    storage_key = f"fc_export_{group['id']}_v1"

    return f"""<!DOCTYPE html>
<html lang="bs" data-theme="light">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <title>{safe_title}</title>
  <style>
    :root {{ --bg:#f4f6fb; --surface:#fff; --surface-back:#f0fdf4; --text:#182033; --text-muted:#5b667d; --border:#dce2ef; --primary:#3b5bdb; --primary-soft:rgba(59,91,219,.12); --warn:#e67700; --success:#2b8a3e; --shadow:0 8px 24px rgba(20,30,55,.08); --radius:18px; }}
    [data-theme="dark"] {{ --bg:#0f1420; --surface:#182032; --surface-back:#142923; --text:#edf2ff; --text-muted:#9aa6c1; --border:#2a3652; --primary:#748ffc; --primary-soft:rgba(116,143,252,.16); --warn:#fcc419; --success:#51cf66; --shadow:0 10px 28px rgba(0,0,0,.35); }}
    * {{ box-sizing:border-box; }}
    body {{ margin:0; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif; background:var(--bg); color:var(--text); line-height:1.55; padding-bottom:28px; }}
    .topbar {{ position:sticky; top:0; z-index:20; background:var(--surface); border-bottom:1px solid var(--border); padding:12px 16px; }}
    .topbar-inner,.container {{ max-width:820px; margin:0 auto; }}
    .container {{ padding:16px; }}
    .brand-row {{ display:flex; align-items:center; justify-content:space-between; gap:10px; margin-bottom:10px; }}
    .brand-title {{ font-size:1.15rem; font-weight:800; margin:0; }}
    .brand-sub {{ font-size:.8rem; color:var(--text-muted); }}
    .top-actions {{ display:flex; gap:8px; }}
    .icon-btn,.chip,.subchip,.nav-btn,.mark-btn {{ cursor:pointer; font-family:inherit; }}
    .icon-btn {{ border:1px solid var(--border); background:var(--surface); color:var(--text); border-radius:12px; padding:8px 12px; font-weight:600; min-height:40px; }}
    .icon-btn.active,.chip.active {{ background:var(--primary); color:#fff; border-color:var(--primary); }}
    .chips,.subchips {{ display:flex; gap:6px; overflow-x:auto; padding-bottom:4px; }}
    .chip {{ border:1px solid var(--border); background:var(--surface); color:var(--text-muted); padding:7px 13px; border-radius:999px; font-size:.84rem; font-weight:600; white-space:nowrap; }}
    .subchip {{ border:1px dashed var(--border); background:transparent; color:var(--text-muted); padding:5px 11px; border-radius:999px; font-size:.78rem; font-weight:600; white-space:nowrap; }}
    .subchip.active {{ border-style:solid; border-color:var(--primary); background:var(--primary-soft); color:var(--primary); }}
    .search-input {{ width:100%; margin-top:8px; border:1px solid var(--border); background:var(--bg); color:var(--text); border-radius:12px; padding:9px 14px; font-size:.95rem; }}
    .progress-wrap {{ display:flex; align-items:center; gap:12px; margin:12px 0; font-size:.85rem; color:var(--text-muted); font-weight:600; }}
    .progress-bar {{ flex:1; height:8px; background:var(--border); border-radius:999px; overflow:hidden; }}
    .progress-fill {{ height:100%; background:var(--primary); width:0; transition:width .2s; }}
    body[data-mode="study"] .group-heading,body[data-mode="study"] .flashcard {{ display:none; }}
    body[data-mode="study"] .flashcard.current-study-card {{ display:block; min-height:300px; }}
    body[data-mode="list"] .study-nav {{ display:none; }}
    body[data-mode="list"] .cards-list {{ display:flex; flex-direction:column; gap:14px; }}
    .group-heading {{ margin:18px 0 8px; padding:10px 14px; border-radius:14px; font-size:1rem; font-weight:800; display:flex; justify-content:space-between; background:var(--primary-soft); color:var(--primary); }}
    .flashcard {{ background:var(--surface); border:1px solid var(--border); border-radius:var(--radius); box-shadow:var(--shadow); overflow:hidden; cursor:pointer; }}
    .flashcard.hidden-by-filter {{ display:none !important; }}
    .flashcard.is-flipped {{ border-color:var(--primary); }}
    .card-header {{ display:flex; justify-content:space-between; padding:14px 18px 0; }}
    .badge-sub {{ background:var(--primary-soft); color:var(--primary); padding:4px 9px; border-radius:8px; font-size:.75rem; font-weight:600; }}
    .card-num,.face-label,.source-tag,.tap-hint {{ font-size:.78rem; color:var(--text-muted); }}
    .card-face {{ padding:18px 20px; }}
    .question-text {{ font-size:1.15rem; font-weight:700; margin:6px 0 0; }}
    .card-img {{ display:block; max-width:100%; max-height:360px; object-fit:contain; border-radius:12px; margin-top:10px; border:1px solid var(--border); }}
    .options-list {{ margin:12px 0 0; padding:0; list-style:none; display:flex; flex-direction:column; gap:7px; }}
    .options-list li {{ padding:9px 12px; border-radius:10px; background:var(--bg); border:1px solid var(--border); }}
    .tap-hint {{ padding:0 20px 14px; }}
    .flashcard:not(.is-flipped) .tap-hint-text::after {{ content:"Dodirni karticu za odgovor"; }}
    .flashcard.is-flipped .tap-hint-text::after {{ content:"Dodirni da sakriješ odgovor"; }}
    .card-answer {{ display:none; background:var(--surface-back); border-top:1px dashed var(--border); padding:18px 20px; }}
    .flashcard.is-flipped .card-answer {{ display:block; }}
    .mark-row {{ display:flex; gap:8px; margin-top:14px; }}
    .mark-btn {{ flex:1; padding:10px; border-radius:11px; border:1px solid var(--border); background:var(--surface); color:var(--text); font-weight:700; }}
    .mark-btn.known.selected {{ background:var(--success); color:#fff; border-color:var(--success); }}
    .mark-btn.review.selected {{ background:var(--warn); color:#fff; border-color:var(--warn); }}
    .study-nav {{ margin-top:16px; display:grid; grid-template-columns:1fr 1.2fr 1fr; gap:10px; }}
    .nav-btn {{ min-height:50px; border-radius:14px; border:1px solid var(--border); background:var(--surface); color:var(--text); font-weight:700; }}
    .nav-btn.primary {{ background:var(--primary); color:#fff; border-color:var(--primary); }}
  </style>
</head>
<body data-mode="study">
  <header class="topbar"><div class="topbar-inner">
    <div class="brand-row">
      <div><h1 class="brand-title">{safe_group_name}</h1><div class="brand-sub">{safe_subject_name} • Offline izvoz</div></div>
      <div class="top-actions">
        <button class="icon-btn" id="modeBtn" type="button">Lista</button>
        <button class="icon-btn" id="shuffleBtn" type="button">🔀</button>
        <button class="icon-btn" id="themeBtn" type="button">🌙</button>
      </div>
    </div>
    <div class="chips" id="statusChips">
      <button class="chip active" data-filter="all" type="button">Sve ({len(cards)})</button>
      <button class="chip" data-filter="review" type="button" id="reviewChip">📌 Za ponoviti (0)</button>
    </div>
    <input type="search" id="searchInput" class="search-input" placeholder="Pretraži pitanja, odgovore, podteme..." />
  </div></header>
  <main class="container">
    <div class="subchips" id="subChips"></div>
    <div class="progress-wrap"><span id="posLabel"></span><div class="progress-bar"><div class="progress-fill" id="progressFill"></div></div><span id="knownLabel"></span></div>
    <section class="cards-list" id="cardsContainer">{cards_html}</section>
    <nav class="study-nav"><button class="nav-btn" id="prevBtn" type="button">← Prethodna</button><button class="nav-btn primary" id="flipBtn" type="button">Okreni</button><button class="nav-btn" id="nextBtn" type="button">Sljedeća →</button></nav>
  </main>
  <script>
    (function(){{
      const KEY = {json.dumps(storage_key)};
      let progress = JSON.parse(localStorage.getItem(KEY) || "{{}}");
      const allCards = Array.from(document.querySelectorAll(".flashcard"));
      let filter = "all", sub = "all", q = "", idx = 0, visible = [...allCards];
      const sync = (c) => {{ const st = progress[c.dataset.id]; c.querySelector(".known")?.classList.toggle("selected", st==="known"); c.querySelector(".review")?.classList.toggle("selected", st==="review"); }};
      allCards.forEach(c => {{ sync(c); c.addEventListener("click", e => {{ const b = e.target.closest(".mark-btn"); if(b){{ e.stopPropagation(); const id=c.dataset.id, m=b.dataset.mark; progress[id] = progress[id]===m ? null : m; localStorage.setItem(KEY, JSON.stringify(progress)); sync(c); updateCounts(); apply(); return; }} c.classList.toggle("is-flipped"); }}); }});
      function updateCounts(){{ let k=0,r=0; allCards.forEach(c=>{{ if(progress[c.dataset.id]==="known")k++; if(progress[c.dataset.id]==="review")r++; }}); document.getElementById("knownLabel").textContent="Naučeno: "+k+" / "+allCards.length; document.getElementById("reviewChip").textContent="📌 Za ponoviti ("+r+")"; }}
      function buildSubs(){{ const subs=[...new Set(allCards.map(c=>c.dataset.sub))]; const el=document.getElementById("subChips"); el.innerHTML=""; if(subs.length<=1) return; ["all",...subs].forEach(s=>{{ const b=document.createElement("button"); b.type="button"; b.className="subchip"+(sub===s?" active":""); b.textContent=s==="all"?"Sve podteme":s; b.onclick=()=>{{ sub=s; buildSubs(); apply(); }}; el.appendChild(b); }}); }}
      function render(){{ allCards.forEach(c=>c.classList.remove("current-study-card")); const t=visible.length; const p=document.getElementById("posLabel"), f=document.getElementById("progressFill"); if(!t){{ p.textContent="0 kartica"; f.style.width="0%"; return; }} if(document.body.dataset.mode==="study"){{ visible[idx].classList.add("current-study-card"); p.textContent="Kartica "+(idx+1)+" / "+t; f.style.width=(((idx+1)/t)*100)+"%"; }} else {{ p.textContent="Prikazano "+t+" kartica"; f.style.width="100%"; }} }}
      function apply(){{ visible=allCards.filter(c=>{{ if(filter==="review"&&progress[c.dataset.id]!=="review")return false; if(sub!=="all"&&c.dataset.sub!==sub)return false; if(q&&!c.textContent.toLowerCase().includes(q))return false; return true; }}); allCards.forEach(c=>c.classList.toggle("hidden-by-filter",!visible.includes(c))); document.querySelectorAll(".group-heading").forEach(h=>{{ h.style.display=document.body.dataset.mode==="list"&&visible.some(c=>c.dataset.sub===h.dataset.headingSub)?"flex":"none"; }}); if(idx>=visible.length)idx=0; render(); }}
      document.getElementById("statusChips").onclick=e=>{{ const b=e.target.closest(".chip"); if(!b)return; document.querySelectorAll(".chip").forEach(x=>x.classList.remove("active")); b.classList.add("active"); filter=b.dataset.filter; idx=0; apply(); }};
      document.getElementById("searchInput").oninput=e=>{{ q=e.target.value.trim().toLowerCase(); idx=0; apply(); }};
      document.getElementById("prevBtn").onclick=()=>{{ if(idx>0){{ visible[idx].classList.remove("is-flipped"); idx--; render(); }} }};
      document.getElementById("nextBtn").onclick=()=>{{ if(idx<visible.length-1){{ visible[idx].classList.remove("is-flipped"); idx++; render(); }} }};
      document.getElementById("flipBtn").onclick=()=>visible[idx]?.classList.toggle("is-flipped");
      document.getElementById("modeBtn").onclick=e=>{{ const m=document.body.dataset.mode==="study"?"list":"study"; document.body.dataset.mode=m; e.target.textContent=m==="study"?"Lista":"1-po-1"; apply(); }};
      document.getElementById("shuffleBtn").onclick=()=>{{ for(let i=visible.length-1;i>0;i--){{ const j=Math.floor(Math.random()*(i+1)); [visible[i],visible[j]]=[visible[j],visible[i]]; }} visible.forEach(c=>document.getElementById("cardsContainer").appendChild(c)); idx=0; render(); }};
      document.getElementById("themeBtn").onclick=e=>{{ const n=document.documentElement.dataset.theme==="dark"?"light":"dark"; document.documentElement.dataset.theme=n; e.target.textContent=n==="dark"?"☀️":"🌙"; }};
      updateCounts(); buildSubs(); apply();
    }})();
  </script>
</body>
</html>"""


class AppHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args) -> None:  # noqa: A002
        if os.environ.get("QUIET_LOGS") != "1":
            super().log_message(format, *args)

    def _client_ip(self) -> str:
        xff = self.headers.get("X-Forwarded-For", "")
        if xff:
            return xff.split(",")[0].strip()
        return self.client_address[0] if self.client_address else "unknown"

    def _is_https(self) -> bool:
        return SECURE_COOKIES or self.headers.get("X-Forwarded-Proto", "").lower() == "https"

    def _send_security_headers(self) -> None:
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "same-origin")

    def _send_json(
        self,
        payload: dict | list,
        status: int = HTTPStatus.OK,
        extra_headers: list[tuple[str, str]] | None = None,
    ) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self._send_security_headers()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        if status >= 400:
            self.close_connection = True
            self.send_header("Connection", "close")
        for k, v in extra_headers or []:
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _send_bytes(
        self,
        body: bytes,
        content_type: str,
        status: int = HTTPStatus.OK,
        cache_control: str = "no-cache",
        extra_headers: list[tuple[str, str]] | None = None,
    ) -> None:
        self.send_response(status)
        self._send_security_headers()
        self.send_header("Content-Type", content_type)
        self.send_header("Cache-Control", cache_control)
        self.send_header("Content-Length", str(len(body)))
        for k, v in extra_headers or []:
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def do_HEAD(self) -> None:
        self.do_GET()

    def _read_json(self) -> dict | None:
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self._send_json({"error": "Invalid Content-Length"}, HTTPStatus.BAD_REQUEST)
            return None
        if length < 0 or length > MAX_BODY_BYTES:
            self._send_json({"error": "Request body too large (max 2MB)"}, HTTPStatus.REQUEST_ENTITY_TOO_LARGE)
            return None
        raw = self.rfile.read(length) if length else b"{}"
        try:
            data = json.loads(raw.decode("utf-8") or "{}")
            if not isinstance(data, dict):
                self._send_json({"error": "Expected JSON object"}, HTTPStatus.BAD_REQUEST)
                return None
            return data
        except Exception:
            self._send_json({"error": "Invalid JSON body"}, HTTPStatus.BAD_REQUEST)
            return None

    def _get_session_token(self) -> str:
        cookie_hdr = self.headers.get("Cookie", "")
        if not cookie_hdr:
            return ""
        cookie = SimpleCookie()
        try:
            cookie.load(cookie_hdr)
        except Exception:
            return ""
        morsel = cookie.get(SESSION_COOKIE)
        return morsel.value if morsel else ""

    def _session_cookie_header(self, token: str, clear: bool = False) -> tuple[str, str]:
        parts = [f"{SESSION_COOKIE}={'deleted' if clear else token}", "Path=/", "HttpOnly", "SameSite=Lax"]
        if clear:
            parts.append("Max-Age=0")
        else:
            parts.append(f"Max-Age={db.SESSION_DAYS * 86400}")
        if self._is_https():
            parts.append("Secure")
        return ("Set-Cookie", "; ".join(parts))

    def _require_csrf_header(self) -> bool:
        if self.headers.get("X-Requested-With") != "fetch":
            self._send_json({"error": "Missing required X-Requested-With header"}, HTTPStatus.FORBIDDEN)
            return False
        return True

    def _current_user(self) -> dict | None:
        return db.get_user_by_session(self._get_session_token())

    def _require_auth(self) -> dict | None:
        user = self._current_user()
        if not user:
            self._send_json({"error": "Authentication required"}, HTTPStatus.UNAUTHORIZED)
            return None
        return user

    # --- Static & SPA Serving ---

    def _serve_static(self, rel_path: str) -> None:
        clean = rel_path.lstrip("/")
        target = (STATIC_DIR / clean).resolve()
        if not str(target).startswith(str(STATIC_DIR.resolve())) or not target.is_file():
            self._send_json({"error": "Not found"}, HTTPStatus.NOT_FOUND)
            return
        ctype, _ = mimetypes.guess_type(str(target))
        if not ctype:
            ctype = "application/octet-stream"
        if ctype.startswith("text/") or ctype in {"application/javascript", "application/json"}:
            ctype += "; charset=utf-8"
        cache = "public, max-age=3600" if clean != "index.html" else "no-cache"
        self._send_bytes(target.read_bytes(), ctype, cache_control=cache)

    # --- HTTP Verbs ---

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path

        if path == "/api/health":
            self._send_json({"status": "ok"})
            return

        if path == "/api/auth/me":
            user = self._current_user()
            self._send_json({"user": user, "allow_registration": ALLOW_REGISTRATION})
            return

        if path == "/api/dashboard":
            user = self._require_auth()
            if not user:
                return
            self._send_json(db.get_dashboard(user["id"]))
            return

        if path == "/api/groups":
            user = self._require_auth()
            if not user:
                return
            self._send_json({"groups": db.list_user_groups(user["id"])})
            return

        if path == "/api/search":
            user = self._require_auth()
            if not user:
                return
            q = (parse_qs(parsed.query).get("q") or [""])[0].strip()
            if len(q) < 2:
                self._send_json({"results": []})
                return
            self._send_json({"results": db.search_cards(user["id"], q)})
            return

        if path in {"/api/study/review", "/api/study/due"}:
            user = self._require_auth()
            if not user:
                return
            mode = "due" if path.endswith("/due") else "review"
            raw_sid = (parse_qs(parsed.query).get("subject_id") or [""])[0].strip()
            subject_id = int(raw_sid) if raw_sid.isdigit() else None
            self._send_json(db.get_study_queue(user["id"], mode=mode, subject_id=subject_id))
            return

        m = re.fullmatch(r"/api/subjects/(\d+)", path)
        if m:
            user = self._require_auth()
            if not user:
                return
            detail = db.get_subject_detail(user["id"], int(m.group(1)))
            if not detail:
                self._send_json({"error": "Subject not found"}, HTTPStatus.NOT_FOUND)
                return
            self._send_json(detail)
            return

        m = re.fullmatch(r"/api/groups/(\d+)", path)
        if m:
            user = self._require_auth()
            if not user:
                return
            detail = db.get_group_detail(user["id"], int(m.group(1)), touch_studied=True)
            if not detail:
                self._send_json({"error": "Group not found"}, HTTPStatus.NOT_FOUND)
                return
            self._send_json(detail)
            return

        m = re.fullmatch(r"/api/uploads/(\d+)/([a-f0-9]{32}\.(?:png|jpg|webp|gif))", path)
        if m:
            user = self._require_auth()
            if not user:
                return
            owner_id = int(m.group(1))
            if owner_id != user["id"] and not db.is_image_public(path):
                self._send_json({"error": "Forbidden"}, HTTPStatus.FORBIDDEN)
                return
            fpath = resolve_upload_file(owner_id, path)
            if not fpath or not fpath.is_file():
                self._send_json({"error": "Image not found"}, HTTPStatus.NOT_FOUND)
                return
            raw = fpath.read_bytes()
            detected = detect_image_type(raw)
            mime = detected[1] if detected else "application/octet-stream"
            self._send_bytes(raw, mime, cache_control="private, max-age=86400")
            return

        m = re.fullmatch(r"/api/groups/(\d+)/export", path)
        if m:
            user = self._require_auth()
            if not user:
                return
            detail = db.get_group_detail(user["id"], int(m.group(1)), touch_studied=False)
            if not detail:
                self._send_json({"error": "Group not found"}, HTTPStatus.NOT_FOUND)
                return
            fmt = (parse_qs(parsed.query).get("format") or ["json"])[0].lower()
            slug = re.sub(r"[^a-zA-Z0-9_-]+", "-", detail["name"]).strip("-").lower() or "flashcards"
            if fmt == "html":
                doc = export_group_standalone_html(detail["user_id"], detail).encode("utf-8")
                self._send_bytes(
                    doc,
                    "text/html; charset=utf-8",
                    cache_control="no-store",
                    extra_headers=[("Content-Disposition", f'attachment; filename="{slug}.html"')],
                )
            else:
                export_payload = {
                    "subject": detail["subject_name"],
                    "group": detail["name"],
                    "description": detail["description"],
                    "tags": detail.get("tags", []),
                    "cards": [
                        {
                            "subtopic": c["subtopic"],
                            "tags": c.get("tags", []),
                            "question": c["question"],
                            "question_image_data": image_to_data_uri(detail["user_id"], c.get("question_image", "")),
                            "options": c["options"],
                            "answer": c["answer"],
                            "answer_image_data": image_to_data_uri(detail["user_id"], c.get("answer_image", "")),
                            "source": c["source"],
                        }
                        for c in detail["cards"]
                    ],
                }
                raw = json.dumps(export_payload, ensure_ascii=False, indent=2).encode("utf-8")
                self._send_bytes(
                    raw,
                    "application/json; charset=utf-8",
                    cache_control="no-store",
                    extra_headers=[("Content-Disposition", f'attachment; filename="{slug}.json"')],
                )
            return

        if path.startswith("/api/"):
            self._send_json({"error": "Endpoint not found"}, HTTPStatus.NOT_FOUND)
            return

        if path in {"/favicon.ico", "/favicon.svg", "/manifest.webmanifest", "/apple-touch-icon.png"}:
            mapped = {
                "/favicon.ico": "favicon.svg",
                "/favicon.svg": "favicon.svg",
                "/manifest.webmanifest": "manifest.webmanifest",
                "/apple-touch-icon.png": "icon-192.png",
            }[path]
            self._serve_static(mapped)
            return

        if path.startswith("/static/"):
            self._serve_static(path[len("/static/"):])
            return

        # SPA fallback
        self._serve_static("index.html")

    def do_POST(self) -> None:
        if not self._require_csrf_header():
            return
        path = urlparse(self.path).path

        if path == "/api/auth/register":
            if not ALLOW_REGISTRATION:
                self._send_json({"error": "Registracija novih računa je isključena"}, HTTPStatus.FORBIDDEN)
                return
            if is_rate_limited(self._client_ip()):
                self._send_json({"error": "Previše pokušaja. Sačekaj nekoliko minuta."}, HTTPStatus.TOO_MANY_REQUESTS)
                return
            data = self._read_json()
            if data is None:
                return
            username = str(data.get("username", "")).strip()
            password = str(data.get("password", ""))
            if not re.fullmatch(r"[A-Za-z0-9_.-]{3,32}", username):
                self._send_json(
                    {"error": "Korisničko ime mora imati 3–32 karaktera (slova, brojevi, _, ., -)"},
                    HTTPStatus.BAD_REQUEST,
                )
                return
            if len(password) < 6 or len(password) > 128:
                self._send_json({"error": "Lozinka mora imati najmanje 6 karaktera"}, HTTPStatus.BAD_REQUEST)
                return
            try:
                user = db.create_user(username, password)
            except sqlite3.IntegrityError:
                self._send_json({"error": "Korisničko ime je već zauzeto"}, HTTPStatus.CONFLICT)
                return
            token, _ = db.create_session(user["id"])
            self._send_json(
                {"user": user},
                HTTPStatus.CREATED,
                extra_headers=[self._session_cookie_header(token)],
            )
            return

        if path == "/api/auth/login":
            if is_rate_limited(self._client_ip()):
                self._send_json({"error": "Previše pokušaja. Sačekaj nekoliko minuta."}, HTTPStatus.TOO_MANY_REQUESTS)
                return
            data = self._read_json()
            if data is None:
                return
            username = str(data.get("username", "")).strip()
            password = str(data.get("password", ""))
            user = db.authenticate_user(username, password)
            if not user:
                self._send_json({"error": "Pogrešno korisničko ime ili lozinka"}, HTTPStatus.UNAUTHORIZED)
                return
            token, _ = db.create_session(user["id"])
            self._send_json({"user": user}, extra_headers=[self._session_cookie_header(token)])
            return

        if path == "/api/auth/logout":
            db.delete_session(self._get_session_token())
            self._send_json({"ok": True}, extra_headers=[self._session_cookie_header("", clear=True)])
            return

        if path == "/api/auth/password":
            user = self._require_auth()
            if not user:
                return
            data = self._read_json()
            if data is None:
                return
            current_pw = str(data.get("current_password", ""))
            new_pw = str(data.get("new_password", ""))
            if len(new_pw) < 6 or len(new_pw) > 128:
                self._send_json({"error": "Nova lozinka mora imati najmanje 6 karaktera"}, HTTPStatus.BAD_REQUEST)
                return
            if not db.change_password(user["id"], current_pw, new_pw):
                self._send_json({"error": "Trenutna lozinka nije tačna"}, HTTPStatus.BAD_REQUEST)
                return
            self._send_json({"ok": True})
            return

        if path == "/api/subjects":
            user = self._require_auth()
            if not user:
                return
            data = self._read_json()
            if data is None:
                return
            name = str(data.get("name", "")).strip()
            description = str(data.get("description", "")).strip()
            color = str(data.get("color", "primary")).strip()
            is_public = bool(data.get("is_public", False))
            if not name or len(name) > 120:
                self._send_json({"error": "Subject name is required (max 120 chars)"}, HTTPStatus.BAD_REQUEST)
                return
            subj = db.create_subject(user["id"], name, description[:400], color, is_public=is_public)
            self._send_json(subj, HTTPStatus.CREATED)
            return

        m = re.fullmatch(r"/api/subjects/(\d+)/clone", path)
        if m:
            user = self._require_auth()
            if not user:
                return
            cloned = db.clone_subject(user["id"], int(m.group(1)), UPLOADS_DIR)
            if not cloned:
                self._send_json({"error": "Subject not found or not shared"}, HTTPStatus.NOT_FOUND)
                return
            self._send_json(cloned, HTTPStatus.CREATED)
            return

        m = re.fullmatch(r"/api/subjects/(\d+)/groups", path)
        if m:
            user = self._require_auth()
            if not user:
                return
            data = self._read_json()
            if data is None:
                return
            name = str(data.get("name", "")).strip()
            description = str(data.get("description", "")).strip()
            is_public = bool(data.get("is_public", False))
            tags = data.get("tags")
            if not name or len(name) > 120:
                self._send_json({"error": "Group name is required (max 120 chars)"}, HTTPStatus.BAD_REQUEST)
                return
            grp = db.create_group(user["id"], int(m.group(1)), name, description[:400], is_public=is_public, tags=tags)
            if not grp:
                self._send_json({"error": "Subject not found"}, HTTPStatus.NOT_FOUND)
                return
            self._send_json(grp, HTTPStatus.CREATED)
            return

        m = re.fullmatch(r"/api/groups/(\d+)/clone", path)
        if m:
            user = self._require_auth()
            if not user:
                return
            data = self._read_json()
            if data is None:
                return
            target_subj = data.get("subject_id")
            target_subj_id = int(target_subj) if isinstance(target_subj, int) else None
            cloned = db.clone_group(user["id"], int(m.group(1)), target_subj_id, UPLOADS_DIR)
            if not cloned:
                self._send_json({"error": "Group not found or not shared"}, HTTPStatus.NOT_FOUND)
                return
            self._send_json(cloned, HTTPStatus.CREATED)
            return

        if path == "/api/uploads":
            user = self._require_auth()
            if not user:
                return
            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                self._send_json({"error": "Invalid Content-Length"}, HTTPStatus.BAD_REQUEST)
                return
            if length <= 0 or length > MAX_IMAGE_BYTES:
                self._send_json({"error": "Image must be between 1 byte and 5 MB"}, HTTPStatus.REQUEST_ENTITY_TOO_LARGE)
                return
            raw = self.rfile.read(length)
            detected = detect_image_type(raw)
            if not detected:
                self._send_json({"error": "Unsupported image format (use PNG, JPEG, WebP, or GIF)"}, HTTPStatus.BAD_REQUEST)
                return
            ext, _ = detected
            filename = f"{secrets.token_hex(16)}{ext}"
            user_dir = UPLOADS_DIR / str(user["id"])
            user_dir.mkdir(parents=True, exist_ok=True)
            (user_dir / filename).write_bytes(raw)
            self._send_json({"url": f"/api/uploads/{user['id']}/{filename}"}, HTTPStatus.CREATED)
            return

        m = re.fullmatch(r"/api/groups/(\d+)/cards", path)
        if m:
            user = self._require_auth()
            if not user:
                return
            data = self._read_json()
            if data is None:
                return
            question = str(data.get("question", "")).strip()
            question_image = validate_user_image_url(user["id"], str(data.get("question_image", "")))
            answer = str(data.get("answer", "")).strip()
            answer_image = validate_user_image_url(user["id"], str(data.get("answer_image", "")))
            subtopic = str(data.get("subtopic", "")).strip() or db.DEFAULT_SUBTOPIC
            source = str(data.get("source", "")).strip()
            options = data.get("options") if isinstance(data.get("options"), list) else []
            if not question and not question_image:
                self._send_json({"error": "Prednja strana mora imati tekst, sliku ili oboje"}, HTTPStatus.BAD_REQUEST)
                return
            if not answer and not answer_image:
                self._send_json({"error": "Zadnja strana mora imati tekst, sliku ili oboje"}, HTTPStatus.BAD_REQUEST)
                return
            card = db.create_card(
                user["id"],
                int(m.group(1)),
                subtopic[:120],
                question[:4000],
                answer[:8000],
                [str(o)[:500] for o in options[:12]],
                source[:200],
                question_image=question_image,
                answer_image=answer_image,
                tags=data.get("tags"),
            )
            if not card:
                self._send_json({"error": "Group not found"}, HTTPStatus.NOT_FOUND)
                return
            self._send_json(card, HTTPStatus.CREATED)
            return

        m = re.fullmatch(r"/api/groups/(\d+)/import", path)
        if m:
            user = self._require_auth()
            if not user:
                return
            data = self._read_json()
            if data is None:
                return
            cards_in: list[dict] = []
            if isinstance(data.get("html"), str) and data["html"].strip():
                cards_in = parse_template_html(data["html"])
            elif isinstance(data.get("cards"), list):
                cards_in = data["cards"]
            else:
                self._send_json({"error": "Provide 'cards' array or 'html' string"}, HTTPStatus.BAD_REQUEST)
                return
            if not cards_in:
                self._send_json({"error": "Nisu pronađene ispravne kartice za uvoz"}, HTTPStatus.BAD_REQUEST)
                return
            prepared_cards = []
            for item in cards_in[:1000]:
                if not isinstance(item, dict):
                    continue
                q_img = validate_user_image_url(user["id"], str(item.get("question_image", "")))
                if not q_img and item.get("question_image_data"):
                    q_img = decode_data_uri_to_upload(user["id"], str(item.get("question_image_data", "")))
                a_img = validate_user_image_url(user["id"], str(item.get("answer_image", "")))
                if not a_img and item.get("answer_image_data"):
                    a_img = decode_data_uri_to_upload(user["id"], str(item.get("answer_image_data", "")))
                prepared_cards.append(
                    {
                        "subtopic": item.get("subtopic", db.DEFAULT_SUBTOPIC),
                        "tags": item.get("tags"),
                        "question": item.get("question", ""),
                        "question_image": q_img,
                        "options": item.get("options") if isinstance(item.get("options"), list) else [],
                        "answer": item.get("answer", ""),
                        "answer_image": a_img,
                        "source": item.get("source", ""),
                    }
                )
            created = db.bulk_create_cards(user["id"], int(m.group(1)), prepared_cards)
            if created is None:
                self._send_json({"error": "Group not found"}, HTTPStatus.NOT_FOUND)
                return
            self._send_json({"imported": len(created), "cards": created}, HTTPStatus.CREATED)
            return

        m = re.fullmatch(r"/api/groups/(\d+)/reset-progress", path)
        if m:
            user = self._require_auth()
            if not user:
                return
            if not db.reset_group_progress(user["id"], int(m.group(1))):
                self._send_json({"error": "Group not found"}, HTTPStatus.NOT_FOUND)
                return
            self._send_json({"ok": True})
            return

        self._send_json({"error": "Endpoint not found"}, HTTPStatus.NOT_FOUND)

    def do_PUT(self) -> None:
        if not self._require_csrf_header():
            return
        path = urlparse(self.path).path

        m = re.fullmatch(r"/api/subjects/(\d+)", path)
        if m:
            user = self._require_auth()
            if not user:
                return
            data = self._read_json()
            if data is None:
                return
            name = str(data.get("name", "")).strip()
            description = str(data.get("description", "")).strip()
            color = str(data.get("color", "primary")).strip()
            is_public = data.get("is_public") if isinstance(data.get("is_public"), bool) else None
            if not name or len(name) > 120:
                self._send_json({"error": "Subject name is required"}, HTTPStatus.BAD_REQUEST)
                return
            updated = db.update_subject(user["id"], int(m.group(1)), name, description[:400], color, is_public=is_public)
            if not updated:
                self._send_json({"error": "Subject not found"}, HTTPStatus.NOT_FOUND)
                return
            self._send_json(updated)
            return

        m = re.fullmatch(r"/api/groups/(\d+)", path)
        if m:
            user = self._require_auth()
            if not user:
                return
            data = self._read_json()
            if data is None:
                return
            name = str(data.get("name", "")).strip()
            description = str(data.get("description", "")).strip()
            is_public = data.get("is_public") if isinstance(data.get("is_public"), bool) else None
            tags = data.get("tags") if "tags" in data else None
            if not name or len(name) > 120:
                self._send_json({"error": "Group name is required"}, HTTPStatus.BAD_REQUEST)
                return
            updated = db.update_group(user["id"], int(m.group(1)), name, description[:400], is_public=is_public, tags=tags)
            if not updated:
                self._send_json({"error": "Group not found"}, HTTPStatus.NOT_FOUND)
                return
            self._send_json(updated)
            return

        m = re.fullmatch(r"/api/cards/(\d+)", path)
        if m:
            user = self._require_auth()
            if not user:
                return
            data = self._read_json()
            if data is None:
                return
            question = str(data.get("question", "")).strip()
            question_image = validate_user_image_url(user["id"], str(data.get("question_image", "")))
            answer = str(data.get("answer", "")).strip()
            answer_image = validate_user_image_url(user["id"], str(data.get("answer_image", "")))
            subtopic = str(data.get("subtopic", "")).strip() or db.DEFAULT_SUBTOPIC
            source = str(data.get("source", "")).strip()
            options = data.get("options") if isinstance(data.get("options"), list) else []
            raw_gid = data.get("group_id")
            target_group_id = int(raw_gid) if isinstance(raw_gid, int) or (isinstance(raw_gid, str) and raw_gid.isdigit()) else None
            if not question and not question_image:
                self._send_json({"error": "Prednja strana mora imati tekst, sliku ili oboje"}, HTTPStatus.BAD_REQUEST)
                return
            if not answer and not answer_image:
                self._send_json({"error": "Zadnja strana mora imati tekst, sliku ili oboje"}, HTTPStatus.BAD_REQUEST)
                return
            updated, removed_imgs = db.update_card(
                user["id"],
                int(m.group(1)),
                subtopic[:120],
                question[:4000],
                answer[:8000],
                [str(o)[:500] for o in options[:12]],
                source[:200],
                question_image=question_image,
                answer_image=answer_image,
                target_group_id=target_group_id,
                tags=data.get("tags") if "tags" in data else None,
            )
            if not updated:
                self._send_json({"error": "Card not found"}, HTTPStatus.NOT_FOUND)
                return
            cleanup_orphan_images(user["id"], removed_imgs)
            self._send_json(updated)
            return

        self._send_json({"error": "Endpoint not found"}, HTTPStatus.NOT_FOUND)

    def do_PATCH(self) -> None:
        if not self._require_csrf_header():
            return
        path = urlparse(self.path).path

        m = re.fullmatch(r"/api/subjects/(\d+)/visibility", path)
        if m:
            user = self._require_auth()
            if not user:
                return
            data = self._read_json()
            if data is None:
                return
            updated = db.set_subject_public(user["id"], int(m.group(1)), bool(data.get("is_public", False)))
            if not updated:
                self._send_json({"error": "Subject not found"}, HTTPStatus.NOT_FOUND)
                return
            self._send_json(updated)
            return

        m = re.fullmatch(r"/api/groups/(\d+)/visibility", path)
        if m:
            user = self._require_auth()
            if not user:
                return
            data = self._read_json()
            if data is None:
                return
            updated = db.set_group_public(user["id"], int(m.group(1)), bool(data.get("is_public", False)))
            if not updated:
                self._send_json({"error": "Group not found"}, HTTPStatus.NOT_FOUND)
                return
            self._send_json(updated)
            return

        m = re.fullmatch(r"/api/groups/(\d+)/subtopics/rename", path)
        if m:
            user = self._require_auth()
            if not user:
                return
            data = self._read_json()
            if data is None:
                return
            old_name = str(data.get("old_name", "")).strip()
            new_name = str(data.get("new_name", "")).strip()
            if not old_name or not new_name:
                self._send_json({"error": "Potrebni su stari i novi naziv podteme"}, HTTPStatus.BAD_REQUEST)
                return
            count = db.rename_subtopic(user["id"], int(m.group(1)), old_name, new_name)
            if count is None:
                self._send_json({"error": "Grupa nije pronađena"}, HTTPStatus.NOT_FOUND)
                return
            self._send_json({"updated": count, "old_name": old_name, "new_name": new_name})
            return

        m = re.fullmatch(r"/api/cards/(\d+)/status", path)
        if m:
            user = self._require_auth()
            if not user:
                return
            data = self._read_json()
            if data is None:
                return
            rating = str(data.get("rating", "")).strip() or None
            status = str(data.get("status", "")).strip() or None
            if rating and rating not in db.VALID_RATINGS:
                self._send_json({"error": "Neispravna ocjena"}, HTTPStatus.BAD_REQUEST)
                return
            if status and status not in db.VALID_STATUSES:
                self._send_json({"error": "Neispravan status"}, HTTPStatus.BAD_REQUEST)
                return
            if not rating and not status:
                self._send_json({"error": "Potreban je status ili ocjena"}, HTTPStatus.BAD_REQUEST)
                return
            updated = db.update_card_status(user["id"], int(m.group(1)), status=status, rating=rating)
            if not updated:
                self._send_json({"error": "Kartica nije pronađena"}, HTTPStatus.NOT_FOUND)
                return
            self._send_json(updated)
            return

        self._send_json({"error": "Endpoint not found"}, HTTPStatus.NOT_FOUND)

    def do_DELETE(self) -> None:
        if not self._require_csrf_header():
            return
        path = urlparse(self.path).path

        m = re.fullmatch(r"/api/subjects/(\d+)", path)
        if m:
            user = self._require_auth()
            if not user:
                return
            deleted, removed_imgs = db.delete_subject(user["id"], int(m.group(1)))
            if not deleted:
                self._send_json({"error": "Subject not found"}, HTTPStatus.NOT_FOUND)
                return
            cleanup_orphan_images(user["id"], removed_imgs)
            self._send_json({"ok": True})
            return

        m = re.fullmatch(r"/api/groups/(\d+)", path)
        if m:
            user = self._require_auth()
            if not user:
                return
            deleted, removed_imgs = db.delete_group(user["id"], int(m.group(1)))
            if not deleted:
                self._send_json({"error": "Group not found"}, HTTPStatus.NOT_FOUND)
                return
            cleanup_orphan_images(user["id"], removed_imgs)
            self._send_json({"ok": True})
            return

        m = re.fullmatch(r"/api/cards/(\d+)", path)
        if m:
            user = self._require_auth()
            if not user:
                return
            deleted, removed_imgs = db.delete_card(user["id"], int(m.group(1)))
            if not deleted:
                self._send_json({"error": "Card not found"}, HTTPStatus.NOT_FOUND)
                return
            cleanup_orphan_images(user["id"], removed_imgs)
            self._send_json({"ok": True})
            return

        self._send_json({"error": "Endpoint not found"}, HTTPStatus.NOT_FOUND)


def main() -> None:
    db.init_db()
    server = ThreadingHTTPServer((HOST, PORT), AppHandler)
    server.daemon_threads = True

    def _shutdown(signum, frame):
        print(f"\nShutting down (signal {signum})...", flush=True)
        threading.Thread(target=server.shutdown, daemon=True).start()

    signal.signal(signal.SIGINT, _shutdown)
    signal.signal(signal.SIGTERM, _shutdown)

    print(f"Flashcards app running at http://{HOST}:{PORT} (DB: {db.DB_PATH})", flush=True)
    try:
        server.serve_forever()
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
