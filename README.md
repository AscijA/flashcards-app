# Flashcards Web App

A lightweight, zero-dependency flashcards web app built on `template.html` — designed for minimal CPU & RAM usage (~20 MB RSS) on a 1 CPU / 1 GB RAM VPS.

## Features

- **Authentication**: Register, sign in, change password, HTTP-only session cookies, `scrypt` password hashing, and rate limiting.
- **Dashboard Overview**: Overall mastery stats, review counts, Continue Studying shortcuts, and color-coded subjects.
- **Hierarchy**: **Subjects** → **Groups** (e.g., *Exam 1*, *Exam 2*) → **Flashcards grouped by Subtopic**.
- **Study & List Modes** (from `template.html`):
  - 1-by-1 study mode with tap-to-flip, swipe left/right on mobile, and keyboard shortcuts (`←`, `→`, `Space`/`Enter`)
  - List mode grouped by subtopic headings
  - Filter by status (`All`, `To Review`, `Known`, `Unmarked`), subtopic chips, and instant search
  - Shuffle cards and light/dark theme toggle
- **Rich Flashcard Editing**:
  - Text, picture, or both on front and back sides
  - Upload or paste (`Ctrl+V`) images with client-side resizing and full-size zoom lightbox
  - Optional multiple-choice options and source tag
- **Import & Export**: Bulk import via quick text, JSON, or `template.html`-formatted HTML; export groups as JSON or standalone offline HTML.

## Quick Start

Requires only **Python 3.10+** (no pip packages, no Node build step).

```bash
python3 server.py
```

Open `http://localhost:8080`.

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `HOST` | `0.0.0.0` | Bind address |
| `PORT` | `8080` | HTTP port |
| `FLASHCARDS_DB` | `./data/flashcards.db` | SQLite database path (uploads stored alongside in `./data/uploads`) |
| `ALLOW_REGISTRATION` | `true` | Set to `false` to disable new account signups |
| `SECURE_COOKIES` | `false` | Set to `true` behind HTTPS (also auto-enabled when `X-Forwarded-Proto: https`) |
| `SESSION_DAYS` | `30` | Session cookie lifetime in days |
