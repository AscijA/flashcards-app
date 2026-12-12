import hashlib
import hmac
import json
import os
import secrets
import shutil
import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path

DB_PATH = Path(os.environ.get("FLASHCARDS_DB", Path(__file__).parent / "data" / "flashcards.db"))
SESSION_DAYS = int(os.environ.get("SESSION_DAYS", "30"))

VALID_COLORS = {"primary", "fungi", "parasite", "warn", "rose", "cyan"}
VALID_STATUSES = {"unmarked", "known", "review"}
VALID_RATINGS = {"again", "hard", "good", "easy", "unmarked"}
DEFAULT_SUBTOPIC = "Opšte"


def utc_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def utc_today() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


def utc_after_days(days: int) -> str:
    return (datetime.now(timezone.utc) + timedelta(days=days)).strftime("%Y-%m-%d %H:%M:%S")


def get_conn() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH, timeout=15.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute("PRAGMA synchronous = NORMAL")
    conn.execute("PRAGMA cache_size = -4000")  # ~4MB cache cap for low-RAM VPS
    return conn


def init_db() -> None:
    with get_conn() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT NOT NULL UNIQUE COLLATE NOCASE,
                password_hash TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS sessions (
                token_hash TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                expires_at TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
            CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

            CREATE TABLE IF NOT EXISTS subjects (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                name TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                color TEXT NOT NULL DEFAULT 'primary',
                is_public INTEGER NOT NULL DEFAULT 0,
                allow_edit INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            CREATE INDEX IF NOT EXISTS idx_subjects_user ON subjects(user_id);

            CREATE TABLE IF NOT EXISTS groups (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                name TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                tags_json TEXT NOT NULL DEFAULT '[]',
                exam_date TEXT NOT NULL DEFAULT '',
                is_public INTEGER NOT NULL DEFAULT 0,
                allow_edit INTEGER NOT NULL DEFAULT 0,
                last_studied_at TEXT,
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            CREATE INDEX IF NOT EXISTS idx_groups_subject ON groups(subject_id);
            CREATE INDEX IF NOT EXISTS idx_groups_user ON groups(user_id);

            CREATE TABLE IF NOT EXISTS flashcards (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                subtopic TEXT NOT NULL DEFAULT 'Opšte',
                tags_json TEXT NOT NULL DEFAULT '[]',
                question TEXT NOT NULL DEFAULT '',
                question_image TEXT NOT NULL DEFAULT '',
                question_images_json TEXT NOT NULL DEFAULT '[]',
                options_json TEXT NOT NULL DEFAULT '[]',
                answer TEXT NOT NULL DEFAULT '',
                answer_image TEXT NOT NULL DEFAULT '',
                answer_images_json TEXT NOT NULL DEFAULT '[]',
                hint TEXT NOT NULL DEFAULT '',
                occlusion_json TEXT NOT NULL DEFAULT '[]',
                source TEXT NOT NULL DEFAULT '',
                status TEXT NOT NULL DEFAULT 'unmarked',
                sort_order INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            CREATE INDEX IF NOT EXISTS idx_cards_group ON flashcards(group_id);
            CREATE INDEX IF NOT EXISTS idx_cards_user ON flashcards(user_id);

            CREATE TABLE IF NOT EXISTS card_progress (
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                card_id INTEGER NOT NULL REFERENCES flashcards(id) ON DELETE CASCADE,
                status TEXT NOT NULL DEFAULT 'unmarked',
                interval_days INTEGER NOT NULL DEFAULT 0,
                streak INTEGER NOT NULL DEFAULT 0,
                ease REAL NOT NULL DEFAULT 2.5,
                next_review_at TEXT,
                updated_at TEXT NOT NULL DEFAULT (datetime('now')),
                PRIMARY KEY (user_id, card_id)
            );
            CREATE INDEX IF NOT EXISTS idx_card_progress_card ON card_progress(card_id);

            CREATE TABLE IF NOT EXISTS group_activity (
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
                last_studied_at TEXT NOT NULL DEFAULT (datetime('now')),
                PRIMARY KEY (user_id, group_id)
            );
            CREATE INDEX IF NOT EXISTS idx_group_activity_user ON group_activity(user_id, last_studied_at);

            CREATE TABLE IF NOT EXISTS study_logs (
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                study_date TEXT NOT NULL,
                reviews_count INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (user_id, study_date)
            );
            """
        )

        # Safe additive migrations for existing production databases
        card_cols = {row["name"] for row in conn.execute("PRAGMA table_info(flashcards)").fetchall()}
        for col, ddl in [
            ("question_image", "TEXT NOT NULL DEFAULT ''"),
            ("answer_image", "TEXT NOT NULL DEFAULT ''"),
            ("tags_json", "TEXT NOT NULL DEFAULT '[]'"),
            ("question_images_json", "TEXT NOT NULL DEFAULT '[]'"),
            ("answer_images_json", "TEXT NOT NULL DEFAULT '[]'"),
            ("hint", "TEXT NOT NULL DEFAULT ''"),
            ("occlusion_json", "TEXT NOT NULL DEFAULT '[]'"),
        ]:
            if col not in card_cols:
                conn.execute(f"ALTER TABLE flashcards ADD COLUMN {col} {ddl}")

        subj_cols = {row["name"] for row in conn.execute("PRAGMA table_info(subjects)").fetchall()}
        if "is_public" not in subj_cols:
            conn.execute("ALTER TABLE subjects ADD COLUMN is_public INTEGER NOT NULL DEFAULT 0")
        if "allow_edit" not in subj_cols:
            conn.execute("ALTER TABLE subjects ADD COLUMN allow_edit INTEGER NOT NULL DEFAULT 0")

        grp_cols = {row["name"] for row in conn.execute("PRAGMA table_info(groups)").fetchall()}
        if "is_public" not in grp_cols:
            conn.execute("ALTER TABLE groups ADD COLUMN is_public INTEGER NOT NULL DEFAULT 0")
        if "allow_edit" not in grp_cols:
            conn.execute("ALTER TABLE groups ADD COLUMN allow_edit INTEGER NOT NULL DEFAULT 0")
        if "tags_json" not in grp_cols:
            conn.execute("ALTER TABLE groups ADD COLUMN tags_json TEXT NOT NULL DEFAULT '[]'")
        if "exam_date" not in grp_cols:
            conn.execute("ALTER TABLE groups ADD COLUMN exam_date TEXT NOT NULL DEFAULT ''")

        cp_cols = {row["name"] for row in conn.execute("PRAGMA table_info(card_progress)").fetchall()}
        if "interval_days" not in cp_cols:
            conn.execute("ALTER TABLE card_progress ADD COLUMN interval_days INTEGER NOT NULL DEFAULT 0")
        if "streak" not in cp_cols:
            conn.execute("ALTER TABLE card_progress ADD COLUMN streak INTEGER NOT NULL DEFAULT 0")
        if "ease" not in cp_cols:
            conn.execute("ALTER TABLE card_progress ADD COLUMN ease REAL NOT NULL DEFAULT 2.5")
        if "next_review_at" not in cp_cols:
            conn.execute("ALTER TABLE card_progress ADD COLUMN next_review_at TEXT")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_card_progress_due ON card_progress(user_id, next_review_at)")

        # Migrate legacy statuses & activity
        conn.execute(
            """
            INSERT OR IGNORE INTO card_progress (user_id, card_id, status, updated_at)
            SELECT user_id, id, status, updated_at
            FROM flashcards
            WHERE status IN ('known', 'review')
            """
        )
        conn.execute(
            """
            INSERT OR IGNORE INTO group_activity (user_id, group_id, last_studied_at)
            SELECT user_id, id, last_studied_at
            FROM groups
            WHERE last_studied_at IS NOT NULL
            """
        )


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=16384, r=8, p=1, dklen=32)
    return f"scrypt${salt.hex()}${dk.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        scheme, salt_hex, hash_hex = stored.split("$", 2)
        if scheme != "scrypt":
            return False
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(hash_hex)
        dk = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=16384, r=8, p=1, dklen=32)
        return hmac.compare_digest(dk, expected)
    except Exception:
        return False


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


# --- Auth Operations ---

def create_user(username: str, password: str) -> dict:
    pw_hash = hash_password(password)
    with get_conn() as conn:
        cur = conn.execute(
            "INSERT INTO users (username, password_hash) VALUES (?, ?)",
            (username, pw_hash),
        )
        row = conn.execute(
            "SELECT id, username, created_at FROM users WHERE id = ?",
            (cur.lastrowid,),
        ).fetchone()
        return dict(row)


def authenticate_user(username: str, password: str) -> dict | None:
    with get_conn() as conn:
        row = conn.execute(
            "SELECT id, username, password_hash, created_at FROM users WHERE username = ?",
            (username,),
        ).fetchone()
        if not row or not verify_password(password, row["password_hash"]):
            return None
        return {"id": row["id"], "username": row["username"], "created_at": row["created_at"]}


def change_password(user_id: int, current_password: str, new_password: str) -> bool:
    with get_conn() as conn:
        row = conn.execute(
            "SELECT password_hash FROM users WHERE id = ?",
            (user_id,),
        ).fetchone()
        if not row or not verify_password(current_password, row["password_hash"]):
            return False
        conn.execute(
            "UPDATE users SET password_hash = ? WHERE id = ?",
            (hash_password(new_password), user_id),
        )
        return True


def create_session(user_id: int) -> tuple[str, str]:
    token = secrets.token_urlsafe(32)
    token_hash = hash_token(token)
    expires = (datetime.now(timezone.utc) + timedelta(days=SESSION_DAYS)).strftime("%Y-%m-%d %H:%M:%S")
    with get_conn() as conn:
        conn.execute("DELETE FROM sessions WHERE expires_at < datetime('now')")
        conn.execute(
            "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
            (token_hash, user_id, expires),
        )
    return token, expires


def get_user_by_session(token: str) -> dict | None:
    if not token:
        return None
    token_hash = hash_token(token)
    with get_conn() as conn:
        row = conn.execute(
            """
            SELECT u.id, u.username, u.created_at
            FROM sessions s
            JOIN users u ON u.id = s.user_id
            WHERE s.token_hash = ? AND s.expires_at >= datetime('now')
            """,
            (token_hash,),
        ).fetchone()
        return dict(row) if row else None


def delete_session(token: str) -> None:
    if not token:
        return
    with get_conn() as conn:
        conn.execute("DELETE FROM sessions WHERE token_hash = ?", (hash_token(token),))


# --- Normalization Helpers ---

def normalize_tags(raw, max_items: int = 30) -> list[str]:
    if raw is None:
        return []
    if isinstance(raw, str):
        parts = [p.strip() for p in raw.replace(",", ";").split(";")]
    elif isinstance(raw, list):
        parts = [str(p).strip() for p in raw]
    else:
        return []
    out: list[str] = []
    seen: set[str] = set()
    for p in parts:
        if not p:
            continue
        p = p[:60]
        key = p.lower()
        if key not in seen:
            seen.add(key)
            out.append(p)
        if len(out) >= max_items:
            break
    return out


def normalize_exam_date(raw: str | None) -> str:
    s = (raw or "").strip()
    if not s:
        return ""
    try:
        datetime.strptime(s, "%Y-%m-%d")
        return s
    except ValueError:
        return ""


def normalize_occlusions(raw) -> list[dict]:
    if not isinstance(raw, list):
        return []
    out: list[dict] = []
    for idx, item in enumerate(raw[:25]):
        if not isinstance(item, dict):
            continue
        try:
            x = max(0.0, min(1.0, float(item.get("x", 0))))
            y = max(0.0, min(1.0, float(item.get("y", 0))))
            w = max(0.01, min(1.0 - x, float(item.get("w", 0))))
            h = max(0.01, min(1.0 - y, float(item.get("h", 0))))
        except (TypeError, ValueError):
            continue
        label = str(item.get("label", "")).strip()[:160]
        oid = str(item.get("id", f"m{idx + 1}"))[:32]
        out.append({"id": oid, "x": round(x, 4), "y": round(y, 4), "w": round(w, 4), "h": round(h, 4), "label": label})
    return out


def _parse_json_list(raw: str | None) -> list:
    try:
        parsed = json.loads(raw or "[]")
        return parsed if isinstance(parsed, list) else []
    except Exception:
        return []


def _parse_tags_json(raw: str | None) -> list[str]:
    return normalize_tags(_parse_json_list(raw))


def _merge_images_list(primary: str, extra_json: str | None) -> list[str]:
    out: list[str] = []
    for u in [primary, *_parse_json_list(extra_json)]:
        s = str(u or "").strip()
        if s and s not in out:
            out.append(s)
    return out


def _merge_group_tags(conn: sqlite3.Connection, group_id: int, extra_tags: list[str]) -> None:
    if not extra_tags:
        return
    row = conn.execute("SELECT tags_json FROM groups WHERE id = ?", (group_id,)).fetchone()
    if not row:
        return
    current = _parse_tags_json(row["tags_json"])
    merged = normalize_tags(current + extra_tags, max_items=40)
    if merged != current:
        conn.execute(
            "UPDATE groups SET tags_json = ? WHERE id = ?",
            (json.dumps(merged, ensure_ascii=False), group_id),
        )


def _record_group_activity(conn: sqlite3.Connection, user_id: int, group_id: int, now: str) -> None:
    conn.execute(
        """
        INSERT INTO group_activity (user_id, group_id, last_studied_at)
        VALUES (?, ?, ?)
        ON CONFLICT(user_id, group_id) DO UPDATE SET last_studied_at = excluded.last_studied_at
        """,
        (user_id, group_id, now),
    )


def _record_study_log(conn: sqlite3.Connection, user_id: int) -> None:
    today = utc_today()
    conn.execute(
        """
        INSERT INTO study_logs (user_id, study_date, reviews_count)
        VALUES (?, ?, 1)
        ON CONFLICT(user_id, study_date) DO UPDATE SET reviews_count = reviews_count + 1
        """,
        (user_id, today),
    )


def _get_group_edit_context(conn: sqlite3.Connection, user_id: int, group_id: int) -> sqlite3.Row | None:
    """Return group row if user is owner OR collaborator on a public editable group/subject."""
    row = conn.execute(
        """
        SELECT g.id, g.subject_id, g.user_id, g.is_public, g.allow_edit,
               s.is_public AS subject_is_public, s.allow_edit AS subject_allow_edit
        FROM groups g
        JOIN subjects s ON s.id = g.subject_id
        WHERE g.id = ?
        """,
        (group_id,),
    ).fetchone()
    if not row:
        return None
    if row["user_id"] == user_id:
        return row
    effective_public = bool(row["is_public"] or row["subject_is_public"])
    effective_edit = bool(row["allow_edit"] or row["subject_allow_edit"])
    if effective_public and effective_edit:
        return row
    return None


def _get_activity_summary(conn: sqlite3.Connection, user_id: int) -> dict:
    today_dt = datetime.now(timezone.utc).date()
    start_date = (today_dt - timedelta(days=29)).strftime("%Y-%m-%d")
    rows = conn.execute(
        "SELECT study_date, reviews_count FROM study_logs WHERE user_id = ? AND study_date >= ? ORDER BY study_date ASC",
        (user_id, start_date),
    ).fetchall()
    counts = {r["study_date"]: r["reviews_count"] for r in rows}

    days = []
    for i in range(29, -1, -1):
        d = (today_dt - timedelta(days=i)).strftime("%Y-%m-%d")
        days.append({"date": d, "count": counts.get(d, 0)})

    # Calculate consecutive active-day streak (counting today or yesterday)
    streak = 0
    cursor = today_dt
    if counts.get(cursor.strftime("%Y-%m-%d"), 0) == 0:
        cursor = today_dt - timedelta(days=1)
    while counts.get(cursor.strftime("%Y-%m-%d"), 0) > 0:
        streak += 1
        cursor -= timedelta(days=1)

    return {
        "today_reviews": counts.get(today_dt.strftime("%Y-%m-%d"), 0),
        "streak_days": streak,
        "days": days,
    }


# --- Dashboard & Subject Operations ---

def get_dashboard(user_id: int) -> dict:
    now = utc_now()
    with get_conn() as conn:
        subjects = conn.execute(
            """
            SELECT
                s.id,
                s.name,
                s.description,
                s.color,
                s.is_public,
                s.allow_edit,
                s.created_at,
                s.updated_at,
                COUNT(DISTINCT g.id) AS group_count,
                COUNT(DISTINCT CASE WHEN g.is_public = 1 THEN g.id END) AS public_group_count,
                COUNT(f.id) AS card_count,
                COALESCE(SUM(CASE WHEN COALESCE(cp.status, 'unmarked') = 'known' THEN 1 ELSE 0 END), 0) AS known_count,
                COALESCE(SUM(CASE WHEN COALESCE(cp.status, 'unmarked') = 'review' THEN 1 ELSE 0 END), 0) AS review_count,
                COALESCE(SUM(CASE WHEN COALESCE(cp.status, 'unmarked') = 'review'
                    OR (cp.next_review_at IS NOT NULL AND cp.next_review_at <= ?) THEN 1 ELSE 0 END), 0) AS due_count,
                MIN(CASE WHEN g.exam_date != '' AND g.exam_date >= date('now') THEN g.exam_date END) AS next_exam_date
            FROM subjects s
            LEFT JOIN groups g ON g.subject_id = s.id
            LEFT JOIN flashcards f ON f.group_id = g.id
            LEFT JOIN card_progress cp ON cp.card_id = f.id AND cp.user_id = ?
            WHERE s.user_id = ?
            GROUP BY s.id
            ORDER BY s.updated_at DESC, s.id DESC
            """,
            (now, user_id, user_id),
        ).fetchall()

        recent_groups = conn.execute(
            """
            SELECT
                g.id,
                g.subject_id,
                g.user_id,
                g.name,
                g.description,
                g.exam_date,
                g.is_public,
                g.allow_edit,
                COALESCE(ga.last_studied_at, g.last_studied_at, g.updated_at) AS activity_at,
                s.name AS subject_name,
                s.color AS subject_color,
                s.is_public AS subject_is_public,
                u.username AS owner_username,
                COUNT(f.id) AS card_count,
                COALESCE(SUM(CASE WHEN COALESCE(cp.status, 'unmarked') = 'known' THEN 1 ELSE 0 END), 0) AS known_count,
                COALESCE(SUM(CASE WHEN COALESCE(cp.status, 'unmarked') = 'review' THEN 1 ELSE 0 END), 0) AS review_count,
                COUNT(DISTINCT NULLIF(TRIM(f.subtopic), '')) AS subtopic_count
            FROM groups g
            JOIN subjects s ON s.id = g.subject_id
            JOIN users u ON u.id = g.user_id
            LEFT JOIN group_activity ga ON ga.group_id = g.id AND ga.user_id = ?
            LEFT JOIN flashcards f ON f.group_id = g.id
            LEFT JOIN card_progress cp ON cp.card_id = f.id AND cp.user_id = ?
            WHERE (g.user_id = ? OR (ga.user_id IS NOT NULL AND (g.is_public = 1 OR s.is_public = 1)))
            GROUP BY g.id
            ORDER BY activity_at DESC, g.id DESC
            LIMIT 6
            """,
            (user_id, user_id, user_id),
        ).fetchall()

        shared_subjects = conn.execute(
            """
            SELECT
                s.id,
                s.name,
                s.description,
                s.color,
                s.is_public,
                s.allow_edit,
                u.username AS owner_username,
                COUNT(DISTINCT g.id) AS group_count,
                COUNT(f.id) AS card_count,
                COALESCE(SUM(CASE WHEN COALESCE(cp.status, 'unmarked') = 'known' THEN 1 ELSE 0 END), 0) AS known_count,
                COALESCE(SUM(CASE WHEN COALESCE(cp.status, 'unmarked') = 'review' THEN 1 ELSE 0 END), 0) AS review_count,
                MAX(CASE WHEN s.allow_edit = 1 OR g.allow_edit = 1 THEN 1 ELSE 0 END) AS any_allow_edit
            FROM subjects s
            JOIN users u ON u.id = s.user_id
            LEFT JOIN groups g ON g.subject_id = s.id AND (s.is_public = 1 OR g.is_public = 1)
            LEFT JOIN flashcards f ON f.group_id = g.id
            LEFT JOIN card_progress cp ON cp.card_id = f.id AND cp.user_id = ?
            WHERE s.user_id != ?
              AND (s.is_public = 1 OR EXISTS (SELECT 1 FROM groups g2 WHERE g2.subject_id = s.id AND g2.is_public = 1))
            GROUP BY s.id
            ORDER BY s.updated_at DESC, s.id DESC
            """,
            (user_id, user_id),
        ).fetchall()

        totals = conn.execute(
            """
            SELECT
                (SELECT COUNT(*) FROM subjects WHERE user_id = ?) AS total_subjects,
                (SELECT COUNT(*) FROM groups WHERE user_id = ?) AS total_groups,
                COUNT(f.id) AS total_cards,
                COALESCE(SUM(CASE WHEN COALESCE(cp.status, 'unmarked') = 'known' THEN 1 ELSE 0 END), 0) AS known_cards,
                (
                    SELECT COUNT(*)
                    FROM card_progress cp2
                    JOIN flashcards f2 ON f2.id = cp2.card_id
                    JOIN groups g2 ON g2.id = f2.group_id
                    JOIN subjects s2 ON s2.id = g2.subject_id
                    WHERE cp2.user_id = ?
                      AND cp2.status = 'review'
                      AND (f2.user_id = ? OR g2.is_public = 1 OR s2.is_public = 1)
                ) AS review_cards,
                (
                    SELECT COUNT(*)
                    FROM card_progress cp3
                    JOIN flashcards f3 ON f3.id = cp3.card_id
                    JOIN groups g3 ON g3.id = f3.group_id
                    JOIN subjects s3 ON s3.id = g3.subject_id
                    WHERE cp3.user_id = ?
                      AND (cp3.status = 'review' OR (cp3.next_review_at IS NOT NULL AND cp3.next_review_at <= ?))
                      AND (f3.user_id = ? OR g3.is_public = 1 OR s3.is_public = 1)
                ) AS due_cards
            FROM flashcards f
            LEFT JOIN card_progress cp ON cp.card_id = f.id AND cp.user_id = ?
            WHERE f.user_id = ?
            """,
            (user_id, user_id, user_id, user_id, user_id, now, user_id, user_id, user_id),
        ).fetchone()

        activity = _get_activity_summary(conn, user_id)

        def _fmt_subj(r):
            d = dict(r)
            d["is_public"] = bool(d["is_public"])
            d["allow_edit"] = bool(d.get("allow_edit") or d.get("any_allow_edit"))
            return d

        def _fmt_grp(r):
            d = dict(r)
            d["is_owner"] = d["user_id"] == user_id
            d["is_public"] = bool(d["is_public"] or d.get("subject_is_public"))
            d["allow_edit"] = bool(d.get("allow_edit"))
            return d

        return {
            "stats": dict(totals),
            "activity": activity,
            "subjects": [_fmt_subj(r) for r in subjects],
            "recent_groups": [_fmt_grp(r) for r in recent_groups],
            "shared_subjects": [_fmt_subj(r) for r in shared_subjects],
        }


def list_user_groups(user_id: int) -> list[dict]:
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT g.id, g.name, g.subject_id, s.name AS subject_name
            FROM groups g
            JOIN subjects s ON s.id = g.subject_id
            WHERE g.user_id = ?
            ORDER BY s.name COLLATE NOCASE ASC, g.name COLLATE NOCASE ASC
            """,
            (user_id,),
        ).fetchall()
        return [dict(r) for r in rows]


def search_cards(user_id: int, query: str, limit: int = 40) -> list[dict]:
    q = f"%{query.strip()}%"
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT
                f.id, f.group_id, f.subtopic, f.question, f.answer, f.source,
                CASE WHEN f.question_image != '' OR f.answer_image != '' THEN 1 ELSE 0 END AS has_image,
                COALESCE(cp.status, 'unmarked') AS status,
                g.name AS group_name,
                s.id AS subject_id,
                s.name AS subject_name,
                s.color AS subject_color,
                u.username AS owner_username,
                CASE WHEN f.user_id = ? THEN 1 ELSE 0 END AS is_owner
            FROM flashcards f
            JOIN groups g ON g.id = f.group_id
            JOIN subjects s ON s.id = g.subject_id
            JOIN users u ON u.id = f.user_id
            LEFT JOIN card_progress cp ON cp.card_id = f.id AND cp.user_id = ?
            WHERE (f.user_id = ? OR g.is_public = 1 OR s.is_public = 1)
              AND (
                f.question LIKE ? COLLATE NOCASE
                OR f.answer LIKE ? COLLATE NOCASE
                OR f.subtopic LIKE ? COLLATE NOCASE
                OR f.tags_json LIKE ? COLLATE NOCASE
                OR f.hint LIKE ? COLLATE NOCASE
                OR f.source LIKE ? COLLATE NOCASE
                OR f.options_json LIKE ? COLLATE NOCASE
              )
            ORDER BY is_owner DESC, f.updated_at DESC, f.id DESC
            LIMIT ?
            """,
            (user_id, user_id, user_id, q, q, q, q, q, q, q, limit),
        ).fetchall()
        out = []
        for r in rows:
            d = dict(r)
            d["has_image"] = bool(d["has_image"])
            d["is_owner"] = bool(d["is_owner"])
            out.append(d)
        return out


def get_study_queue(user_id: int, mode: str = "review", subject_id: int | None = None) -> dict:
    now = utc_now()
    params: list = [user_id, user_id]
    if mode == "due":
        cond = "(cp.status = 'review' OR (cp.next_review_at IS NOT NULL AND cp.next_review_at <= ?))"
        params.append(now)
    else:
        cond = "cp.status = 'review'"

    subj_cond = ""
    if subject_id is not None:
        subj_cond = "AND s.id = ?"
        params.append(subject_id)

    with get_conn() as conn:
        rows = conn.execute(
            f"""
            SELECT
                f.id, f.group_id, f.user_id, f.subtopic, f.tags_json, f.question,
                f.question_image, f.question_images_json, f.options_json,
                f.answer, f.answer_image, f.answer_images_json, f.hint, f.occlusion_json, f.source,
                COALESCE(cp.status, 'unmarked') AS status,
                COALESCE(cp.interval_days, 0) AS interval_days,
                COALESCE(cp.streak, 0) AS streak,
                COALESCE(cp.ease, 2.5) AS ease,
                cp.next_review_at,
                f.sort_order, f.created_at, f.updated_at,
                g.name AS group_name,
                s.id AS subject_id,
                s.name AS subject_name,
                s.color AS subject_color
            FROM card_progress cp
            JOIN flashcards f ON f.id = cp.card_id
            JOIN groups g ON g.id = f.group_id
            JOIN subjects s ON s.id = g.subject_id
            WHERE cp.user_id = ?
              AND (f.user_id = ? OR g.is_public = 1 OR s.is_public = 1)
              AND {cond}
              {subj_cond}
            ORDER BY
              CASE WHEN cp.status = 'review' THEN 0 ELSE 1 END ASC,
              COALESCE(cp.next_review_at, cp.updated_at) ASC,
              f.id ASC
            """,
            params,
        ).fetchall()

        cards = []
        for r in rows:
            c = _deserialize_card(r)
            c["is_owner"] = c["user_id"] == user_id
            cards.append(c)

        subject_name = None
        if subject_id is not None:
            srow = conn.execute("SELECT name FROM subjects WHERE id = ?", (subject_id,)).fetchone()
            subject_name = srow["name"] if srow else None

        return {
            "mode": mode,
            "subject_id": subject_id,
            "subject_name": subject_name,
            "cards": cards,
        }


def create_subject(
    user_id: int,
    name: str,
    description: str = "",
    color: str = "primary",
    is_public: bool = False,
    allow_edit: bool = False,
) -> dict:
    color = color if color in VALID_COLORS else "primary"
    now = utc_now()
    with get_conn() as conn:
        cur = conn.execute(
            """
            INSERT INTO subjects (user_id, name, description, color, is_public, allow_edit, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (user_id, name, description, color, 1 if is_public else 0, 1 if (is_public and allow_edit) else 0, now, now),
        )
        row = conn.execute(
            "SELECT id, name, description, color, is_public, allow_edit, created_at, updated_at FROM subjects WHERE id = ?",
            (cur.lastrowid,),
        ).fetchone()
        d = dict(row)
        d["is_public"] = bool(d["is_public"])
        d["allow_edit"] = bool(d["allow_edit"])
        return d


def update_subject(
    user_id: int,
    subject_id: int,
    name: str,
    description: str = "",
    color: str = "primary",
    is_public: bool | None = None,
    allow_edit: bool | None = None,
) -> dict | None:
    color = color if color in VALID_COLORS else "primary"
    now = utc_now()
    with get_conn() as conn:
        existing = conn.execute(
            "SELECT is_public, allow_edit FROM subjects WHERE id = ? AND user_id = ?",
            (subject_id, user_id),
        ).fetchone()
        if not existing:
            return None
        pub = existing["is_public"] if is_public is None else (1 if is_public else 0)
        aed = existing["allow_edit"] if allow_edit is None else (1 if allow_edit else 0)
        if not pub:
            aed = 0
        conn.execute(
            """
            UPDATE subjects
            SET name = ?, description = ?, color = ?, is_public = ?, allow_edit = ?, updated_at = ?
            WHERE id = ? AND user_id = ?
            """,
            (name, description, color, pub, aed, now, subject_id, user_id),
        )
        row = conn.execute(
            "SELECT id, name, description, color, is_public, allow_edit, created_at, updated_at FROM subjects WHERE id = ?",
            (subject_id,),
        ).fetchone()
        d = dict(row)
        d["is_public"] = bool(d["is_public"])
        d["allow_edit"] = bool(d["allow_edit"])
        return d


def set_subject_public(user_id: int, subject_id: int, is_public: bool, allow_edit: bool | None = None) -> dict | None:
    now = utc_now()
    with get_conn() as conn:
        existing = conn.execute(
            "SELECT allow_edit FROM subjects WHERE id = ? AND user_id = ?",
            (subject_id, user_id),
        ).fetchone()
        if not existing:
            return None
        aed = existing["allow_edit"] if allow_edit is None else (1 if allow_edit else 0)
        if not is_public:
            aed = 0
        conn.execute(
            "UPDATE subjects SET is_public = ?, allow_edit = ?, updated_at = ? WHERE id = ? AND user_id = ?",
            (1 if is_public else 0, aed, now, subject_id, user_id),
        )
        row = conn.execute(
            "SELECT id, name, description, color, is_public, allow_edit, created_at, updated_at FROM subjects WHERE id = ?",
            (subject_id,),
        ).fetchone()
        d = dict(row)
        d["is_public"] = bool(d["is_public"])
        d["allow_edit"] = bool(d["allow_edit"])
        return d


def delete_subject(user_id: int, subject_id: int) -> tuple[bool, list[str]]:
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT f.question_image, f.question_images_json, f.answer_image, f.answer_images_json
            FROM flashcards f
            JOIN groups g ON g.id = f.group_id
            WHERE g.subject_id = ? AND f.user_id = ?
            """,
            (subject_id, user_id),
        ).fetchall()
        images: list[str] = []
        for r in rows:
            images.extend(_merge_images_list(r["question_image"], r["question_images_json"]))
            images.extend(_merge_images_list(r["answer_image"], r["answer_images_json"]))
        cur = conn.execute(
            "DELETE FROM subjects WHERE id = ? AND user_id = ?",
            (subject_id, user_id),
        )
        return cur.rowcount > 0, images


def get_subject_detail(user_id: int, subject_id: int) -> dict | None:
    now = utc_now()
    with get_conn() as conn:
        subject = conn.execute(
            """
            SELECT s.id, s.user_id, s.name, s.description, s.color, s.is_public, s.allow_edit, s.created_at, s.updated_at,
                   u.username AS owner_username
            FROM subjects s
            JOIN users u ON u.id = s.user_id
            WHERE s.id = ?
            """,
            (subject_id,),
        ).fetchone()
        if not subject:
            return None

        is_owner = subject["user_id"] == user_id
        if not is_owner and not subject["is_public"]:
            has_pub_group = conn.execute(
                "SELECT 1 FROM groups WHERE subject_id = ? AND is_public = 1 LIMIT 1",
                (subject_id,),
            ).fetchone()
            if not has_pub_group:
                return None

        group_filter = "" if (is_owner or subject["is_public"]) else "AND g.is_public = 1"
        groups = conn.execute(
            f"""
            SELECT
                g.id,
                g.subject_id,
                g.name,
                g.description,
                g.tags_json,
                g.exam_date,
                g.is_public,
                g.allow_edit,
                g.last_studied_at,
                g.created_at,
                g.updated_at,
                COUNT(f.id) AS card_count,
                COALESCE(SUM(CASE WHEN COALESCE(cp.status, 'unmarked') = 'known' THEN 1 ELSE 0 END), 0) AS known_count,
                COALESCE(SUM(CASE WHEN COALESCE(cp.status, 'unmarked') = 'review' THEN 1 ELSE 0 END), 0) AS review_count,
                COALESCE(SUM(CASE WHEN COALESCE(cp.status, 'unmarked') = 'review'
                    OR (cp.next_review_at IS NOT NULL AND cp.next_review_at <= ?) THEN 1 ELSE 0 END), 0) AS due_count,
                COUNT(DISTINCT NULLIF(TRIM(f.subtopic), '')) AS subtopic_count
            FROM groups g
            LEFT JOIN flashcards f ON f.group_id = g.id
            LEFT JOIN card_progress cp ON cp.card_id = f.id AND cp.user_id = ?
            WHERE g.subject_id = ? {group_filter}
            GROUP BY g.id
            ORDER BY g.created_at ASC, g.id ASC
            """,
            (now, user_id, subject_id),
        ).fetchall()

        data = dict(subject)
        data["is_owner"] = is_owner
        data["is_public"] = bool(data["is_public"])
        data["allow_edit"] = bool(data["allow_edit"])
        data["groups"] = []
        for r in groups:
            gd = dict(r)
            gd["tags"] = _parse_tags_json(gd.pop("tags_json", "[]"))
            gd["is_public"] = bool(gd["is_public"])
            gd["allow_edit"] = bool(gd["allow_edit"])
            gd["effective_public"] = bool(gd["is_public"] or data["is_public"])
            gd["can_edit"] = is_owner or (gd["effective_public"] and bool(gd["allow_edit"] or data["allow_edit"]))
            data["groups"].append(gd)
        return data


# --- Group Operations ---

def create_group(
    user_id: int,
    subject_id: int,
    name: str,
    description: str = "",
    is_public: bool = False,
    allow_edit: bool = False,
    tags: list[str] | str | None = None,
    exam_date: str = "",
) -> dict | None:
    now = utc_now()
    clean_tags = normalize_tags(tags, max_items=40)
    clean_date = normalize_exam_date(exam_date)
    with get_conn() as conn:
        subj = conn.execute(
            "SELECT id, user_id, is_public, allow_edit FROM subjects WHERE id = ?",
            (subject_id,),
        ).fetchone()
        if not subj:
            return None
        if subj["user_id"] != user_id and not (subj["is_public"] and subj["allow_edit"]):
            return None
        owner_id = subj["user_id"]
        cur = conn.execute(
            """
            INSERT INTO groups (subject_id, user_id, name, description, tags_json, exam_date, is_public, allow_edit, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                subject_id,
                owner_id,
                name,
                description,
                json.dumps(clean_tags, ensure_ascii=False),
                clean_date,
                1 if is_public else 0,
                1 if (is_public and allow_edit) else 0,
                now,
                now,
            ),
        )
        conn.execute("UPDATE subjects SET updated_at = ? WHERE id = ?", (now, subject_id))
        row = conn.execute(
            "SELECT id, subject_id, name, description, tags_json, exam_date, is_public, allow_edit, last_studied_at, created_at, updated_at FROM groups WHERE id = ?",
            (cur.lastrowid,),
        ).fetchone()
        d = dict(row)
        d["tags"] = _parse_tags_json(d.pop("tags_json", "[]"))
        d["is_public"] = bool(d["is_public"])
        d["allow_edit"] = bool(d["allow_edit"])
        return d


def update_group(
    user_id: int,
    group_id: int,
    name: str,
    description: str = "",
    is_public: bool | None = None,
    allow_edit: bool | None = None,
    tags: list[str] | str | None = None,
    exam_date: str | None = None,
) -> dict | None:
    now = utc_now()
    with get_conn() as conn:
        existing = conn.execute(
            "SELECT is_public, allow_edit, tags_json, exam_date FROM groups WHERE id = ? AND user_id = ?",
            (group_id, user_id),
        ).fetchone()
        if not existing:
            return None
        pub = existing["is_public"] if is_public is None else (1 if is_public else 0)
        aed = existing["allow_edit"] if allow_edit is None else (1 if allow_edit else 0)
        if not pub:
            aed = 0
        tags_str = (
            existing["tags_json"]
            if tags is None
            else json.dumps(normalize_tags(tags, max_items=40), ensure_ascii=False)
        )
        edate = existing["exam_date"] if exam_date is None else normalize_exam_date(exam_date)
        conn.execute(
            """
            UPDATE groups
            SET name = ?, description = ?, tags_json = ?, exam_date = ?, is_public = ?, allow_edit = ?, updated_at = ?
            WHERE id = ? AND user_id = ?
            """,
            (name, description, tags_str, edate, pub, aed, now, group_id, user_id),
        )
        row = conn.execute(
            "SELECT id, subject_id, name, description, tags_json, exam_date, is_public, allow_edit, last_studied_at, created_at, updated_at FROM groups WHERE id = ?",
            (group_id,),
        ).fetchone()
        d = dict(row)
        d["tags"] = _parse_tags_json(d.pop("tags_json", "[]"))
        d["is_public"] = bool(d["is_public"])
        d["allow_edit"] = bool(d["allow_edit"])
        return d


def set_group_public(user_id: int, group_id: int, is_public: bool, allow_edit: bool | None = None) -> dict | None:
    now = utc_now()
    with get_conn() as conn:
        existing = conn.execute(
            "SELECT allow_edit FROM groups WHERE id = ? AND user_id = ?",
            (group_id, user_id),
        ).fetchone()
        if not existing:
            return None
        aed = existing["allow_edit"] if allow_edit is None else (1 if allow_edit else 0)
        if not is_public:
            aed = 0
        conn.execute(
            "UPDATE groups SET is_public = ?, allow_edit = ?, updated_at = ? WHERE id = ? AND user_id = ?",
            (1 if is_public else 0, aed, now, group_id, user_id),
        )
        row = conn.execute(
            "SELECT id, subject_id, name, description, tags_json, exam_date, is_public, allow_edit, last_studied_at, created_at, updated_at FROM groups WHERE id = ?",
            (group_id,),
        ).fetchone()
        d = dict(row)
        d["tags"] = _parse_tags_json(d.pop("tags_json", "[]"))
        d["is_public"] = bool(d["is_public"])
        d["allow_edit"] = bool(d["allow_edit"])
        return d


def rename_subtopic(user_id: int, group_id: int, old_name: str, new_name: str) -> int | None:
    old_clean = old_name.strip()
    new_clean = new_name.strip() or DEFAULT_SUBTOPIC
    now = utc_now()
    with get_conn() as conn:
        grp = _get_group_edit_context(conn, user_id, group_id)
        if not grp:
            return None
        cur = conn.execute(
            "UPDATE flashcards SET subtopic = ?, updated_at = ? WHERE group_id = ? AND subtopic = ?",
            (new_clean[:120], now, group_id, old_clean),
        )
        conn.execute("UPDATE groups SET updated_at = ? WHERE id = ?", (now, group_id))
        return cur.rowcount


def delete_group(user_id: int, group_id: int) -> tuple[bool, list[str]]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT question_image, question_images_json, answer_image, answer_images_json FROM flashcards WHERE group_id = ? AND user_id = ?",
            (group_id, user_id),
        ).fetchall()
        images: list[str] = []
        for r in rows:
            images.extend(_merge_images_list(r["question_image"], r["question_images_json"]))
            images.extend(_merge_images_list(r["answer_image"], r["answer_images_json"]))
        cur = conn.execute(
            "DELETE FROM groups WHERE id = ? AND user_id = ?",
            (group_id, user_id),
        )
        return cur.rowcount > 0, images


def _deserialize_card(row: sqlite3.Row) -> dict:
    d = dict(row)
    opts = _parse_json_list(d.pop("options_json", "[]"))
    d["options"] = [str(o) for o in opts if str(o).strip()]
    d["tags"] = _parse_tags_json(d.pop("tags_json", "[]"))
    q_imgs = _merge_images_list(d.get("question_image", ""), d.pop("question_images_json", "[]"))
    a_imgs = _merge_images_list(d.get("answer_image", ""), d.pop("answer_images_json", "[]"))
    d["question_images"] = q_imgs
    d["answer_images"] = a_imgs
    d["question_image"] = q_imgs[0] if q_imgs else ""
    d["answer_image"] = a_imgs[0] if a_imgs else ""
    d["occlusions"] = normalize_occlusions(_parse_json_list(d.pop("occlusion_json", "[]")))
    d["hint"] = d.get("hint") or ""
    d["ease"] = float(d.get("ease") or 2.5)
    return d


def get_group_detail(user_id: int, group_id: int, touch_studied: bool = True) -> dict | None:
    now = utc_now()
    with get_conn() as conn:
        group = conn.execute(
            """
            SELECT
                g.id, g.subject_id, g.user_id, g.name, g.description, g.tags_json, g.exam_date,
                g.is_public, g.allow_edit, g.last_studied_at, g.created_at, g.updated_at,
                s.name AS subject_name, s.color AS subject_color,
                s.is_public AS subject_is_public, s.allow_edit AS subject_allow_edit,
                u.username AS owner_username
            FROM groups g
            JOIN subjects s ON s.id = g.subject_id
            JOIN users u ON u.id = g.user_id
            WHERE g.id = ?
            """,
            (group_id,),
        ).fetchone()
        if not group:
            return None

        is_owner = group["user_id"] == user_id
        effective_public = bool(group["is_public"] or group["subject_is_public"])
        if not is_owner and not effective_public:
            return None

        effective_allow_edit = bool(group["allow_edit"] or group["subject_allow_edit"])
        can_edit = is_owner or (effective_public and effective_allow_edit)

        if touch_studied:
            _record_group_activity(conn, user_id, group_id, now)
            if is_owner:
                conn.execute("UPDATE groups SET last_studied_at = ? WHERE id = ?", (now, group_id))

        cards = conn.execute(
            """
            SELECT
                f.id, f.group_id, f.subtopic, f.tags_json, f.question,
                f.question_image, f.question_images_json, f.options_json,
                f.answer, f.answer_image, f.answer_images_json, f.hint, f.occlusion_json, f.source,
                COALESCE(cp.status, 'unmarked') AS status,
                COALESCE(cp.interval_days, 0) AS interval_days,
                COALESCE(cp.streak, 0) AS streak,
                COALESCE(cp.ease, 2.5) AS ease,
                cp.next_review_at,
                f.sort_order, f.created_at, f.updated_at
            FROM flashcards f
            LEFT JOIN card_progress cp ON cp.card_id = f.id AND cp.user_id = ?
            WHERE f.group_id = ?
            ORDER BY f.sort_order ASC, f.id ASC
            """,
            (user_id, group_id),
        ).fetchall()

        data = dict(group)
        data["tags"] = _parse_tags_json(data.pop("tags_json", "[]"))
        data["is_owner"] = is_owner
        data["is_public"] = bool(data["is_public"])
        data["allow_edit"] = bool(data["allow_edit"])
        data["subject_is_public"] = bool(data["subject_is_public"])
        data["subject_allow_edit"] = bool(data["subject_allow_edit"])
        data["effective_public"] = effective_public
        data["can_edit"] = can_edit
        data["cards"] = [_deserialize_card(r) for r in cards]
        all_card_tags = [t for c in data["cards"] for t in c["tags"]]
        if all_card_tags:
            data["tags"] = normalize_tags(data["tags"] + all_card_tags, max_items=40)
        return data


def reset_group_progress(user_id: int, group_id: int) -> bool:
    with get_conn() as conn:
        grp = conn.execute(
            """
            SELECT g.id, g.user_id, g.is_public, s.is_public AS subject_is_public
            FROM groups g
            JOIN subjects s ON s.id = g.subject_id
            WHERE g.id = ?
            """,
            (group_id,),
        ).fetchone()
        if not grp:
            return False
        if grp["user_id"] != user_id and not (grp["is_public"] or grp["subject_is_public"]):
            return False
        conn.execute(
            """
            DELETE FROM card_progress
            WHERE user_id = ? AND card_id IN (SELECT id FROM flashcards WHERE group_id = ?)
            """,
            (user_id, group_id),
        )
        return True


# --- Clone / Copy Shared Decks ---

def _copy_image_for_user(image_url: str, target_user_id: int, uploads_root: Path) -> str:
    if not image_url or not image_url.startswith("/api/uploads/"):
        return ""
    parts = image_url.strip("/").split("/")
    if len(parts) != 4:
        return ""
    src_owner_id, src_fname = parts[2], parts[3]
    src_path = (uploads_root / src_owner_id / src_fname).resolve()
    if not src_path.is_file():
        return ""
    ext = src_path.suffix.lower()
    if ext not in {".png", ".jpg", ".webp", ".gif"}:
        return ""
    dst_dir = uploads_root / str(target_user_id)
    dst_dir.mkdir(parents=True, exist_ok=True)
    dst_fname = f"{secrets.token_hex(16)}{ext}"
    shutil.copy2(src_path, dst_dir / dst_fname)
    return f"/api/uploads/{target_user_id}/{dst_fname}"


def _clone_cards_payload(cards: list[dict], target_user_id: int, uploads_root: Path) -> list[dict]:
    out = []
    for c in cards:
        q_imgs = [u for u in (_copy_image_for_user(i, target_user_id, uploads_root) for i in c.get("question_images", [])) if u]
        a_imgs = [u for u in (_copy_image_for_user(i, target_user_id, uploads_root) for i in c.get("answer_images", [])) if u]
        out.append(
            {
                "subtopic": c["subtopic"],
                "tags": c["tags"],
                "question": c["question"],
                "question_images": q_imgs,
                "options": c["options"],
                "answer": c["answer"],
                "answer_images": a_imgs,
                "hint": c.get("hint", ""),
                "occlusions": c.get("occlusions", []),
                "source": c["source"],
            }
        )
    return out


def clone_subject(user_id: int, source_subject_id: int, uploads_root: Path) -> dict | None:
    detail = get_subject_detail(user_id, source_subject_id)
    if not detail:
        return None
    new_subj = create_subject(user_id, detail["name"], detail["description"], detail["color"], is_public=False)
    for grp in detail["groups"]:
        gdetail = get_group_detail(user_id, grp["id"], touch_studied=False)
        if not gdetail:
            continue
        new_grp = create_group(
            user_id,
            new_subj["id"],
            gdetail["name"],
            gdetail["description"],
            is_public=False,
            tags=gdetail["tags"],
            exam_date=gdetail.get("exam_date", ""),
        )
        cards_payload = _clone_cards_payload(gdetail["cards"], user_id, uploads_root)
        if cards_payload:
            bulk_create_cards(user_id, new_grp["id"], cards_payload)
    return new_subj


def clone_group(user_id: int, source_group_id: int, target_subject_id: int | None, uploads_root: Path) -> dict | None:
    gdetail = get_group_detail(user_id, source_group_id, touch_studied=False)
    if not gdetail:
        return None
    if target_subject_id is None:
        with get_conn() as conn:
            row = conn.execute(
                "SELECT id FROM subjects WHERE user_id = ? AND lower(name) = lower(?) LIMIT 1",
                (user_id, gdetail["subject_name"]),
            ).fetchone()
        if row:
            target_subject_id = row["id"]
        else:
            created_subj = create_subject(user_id, gdetail["subject_name"], "", gdetail["subject_color"], is_public=False)
            target_subject_id = created_subj["id"]

    new_grp = create_group(
        user_id,
        target_subject_id,
        gdetail["name"],
        gdetail["description"],
        is_public=False,
        tags=gdetail["tags"],
        exam_date=gdetail.get("exam_date", ""),
    )
    if not new_grp:
        return None
    cards_payload = _clone_cards_payload(gdetail["cards"], user_id, uploads_root)
    if cards_payload:
        bulk_create_cards(user_id, new_grp["id"], cards_payload)
    return new_grp


# --- Flashcard Operations ---

def create_card(
    user_id: int,
    group_id: int,
    subtopic: str,
    question: str,
    answer: str,
    options: list[str] | None = None,
    source: str = "",
    question_image: str = "",
    answer_image: str = "",
    question_images: list[str] | None = None,
    answer_images: list[str] | None = None,
    tags: list[str] | str | None = None,
    hint: str = "",
    occlusions: list[dict] | None = None,
) -> dict | None:
    now = utc_now()
    subtopic = subtopic.strip() or DEFAULT_SUBTOPIC
    clean_options = [str(o).strip() for o in (options or []) if str(o).strip()]
    clean_tags = normalize_tags(tags, max_items=12)
    q_imgs = [u for u in (question_images if question_images is not None else ([question_image] if question_image else [])) if u][:6]
    a_imgs = [u for u in (answer_images if answer_images is not None else ([answer_image] if answer_image else [])) if u][:6]
    clean_occ = normalize_occlusions(occlusions or [])
    with get_conn() as conn:
        grp = _get_group_edit_context(conn, user_id, group_id)
        if not grp:
            return None
        owner_id = grp["user_id"]
        max_order = conn.execute(
            "SELECT COALESCE(MAX(sort_order), 0) FROM flashcards WHERE group_id = ?",
            (group_id,),
        ).fetchone()[0]
        cur = conn.execute(
            """
            INSERT INTO flashcards (
                group_id, user_id, subtopic, tags_json, question,
                question_image, question_images_json, options_json,
                answer, answer_image, answer_images_json, hint, occlusion_json,
                source, sort_order, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                group_id,
                owner_id,
                subtopic,
                json.dumps(clean_tags, ensure_ascii=False),
                question,
                q_imgs[0] if q_imgs else "",
                json.dumps(q_imgs, ensure_ascii=False),
                json.dumps(clean_options, ensure_ascii=False),
                answer,
                a_imgs[0] if a_imgs else "",
                json.dumps(a_imgs, ensure_ascii=False),
                hint.strip()[:500],
                json.dumps(clean_occ, ensure_ascii=False),
                source.strip(),
                max_order + 1,
                now,
                now,
            ),
        )
        _merge_group_tags(conn, group_id, clean_tags)
        conn.execute("UPDATE groups SET updated_at = ? WHERE id = ?", (now, group_id))
        conn.execute("UPDATE subjects SET updated_at = ? WHERE id = ?", (now, grp["subject_id"]))
        row = conn.execute(
            """
            SELECT id, group_id, subtopic, tags_json, question, question_image, question_images_json, options_json,
                   answer, answer_image, answer_images_json, hint, occlusion_json, source,
                   'unmarked' AS status, 0 AS interval_days, 0 AS streak, 2.5 AS ease, NULL AS next_review_at,
                   sort_order, created_at, updated_at
            FROM flashcards WHERE id = ?
            """,
            (cur.lastrowid,),
        ).fetchone()
        return _deserialize_card(row)


def bulk_create_cards(user_id: int, group_id: int, cards: list[dict]) -> list[dict] | None:
    now = utc_now()
    with get_conn() as conn:
        grp = _get_group_edit_context(conn, user_id, group_id)
        if not grp:
            return None
        owner_id = grp["user_id"]
        max_order = conn.execute(
            "SELECT COALESCE(MAX(sort_order), 0) FROM flashcards WHERE group_id = ?",
            (group_id,),
        ).fetchone()[0]

        created_ids = []
        all_added_tags: list[str] = []
        for idx, item in enumerate(cards, start=1):
            question = str(item.get("question", "")).strip()
            q_imgs_raw = item.get("question_images")
            if isinstance(q_imgs_raw, list):
                q_imgs = [str(u).strip() for u in q_imgs_raw if str(u).strip()][:6]
            else:
                qi = str(item.get("question_image", "")).strip()
                q_imgs = [qi] if qi else []

            answer = str(item.get("answer", "")).strip()
            a_imgs_raw = item.get("answer_images")
            if isinstance(a_imgs_raw, list):
                a_imgs = [str(u).strip() for u in a_imgs_raw if str(u).strip()][:6]
            else:
                ai = str(item.get("answer_image", "")).strip()
                a_imgs = [ai] if ai else []

            clean_occ = normalize_occlusions(item.get("occlusions") or [])
            if (not question and not q_imgs) or (not answer and not a_imgs and not clean_occ):
                continue

            subtopic = str(item.get("subtopic", "")).strip() or DEFAULT_SUBTOPIC
            clean_tags = normalize_tags(item.get("tags"), max_items=12)
            all_added_tags.extend(clean_tags)
            source = str(item.get("source", "")).strip()
            hint = str(item.get("hint", "")).strip()[:500]
            raw_opts = item.get("options") or []
            clean_opts = [str(o).strip() for o in raw_opts if str(o).strip()] if isinstance(raw_opts, list) else []
            cur = conn.execute(
                """
                INSERT INTO flashcards (
                    group_id, user_id, subtopic, tags_json, question,
                    question_image, question_images_json, options_json,
                    answer, answer_image, answer_images_json, hint, occlusion_json,
                    source, sort_order, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    group_id,
                    owner_id,
                    subtopic,
                    json.dumps(clean_tags, ensure_ascii=False),
                    question,
                    q_imgs[0] if q_imgs else "",
                    json.dumps(q_imgs, ensure_ascii=False),
                    json.dumps(clean_opts, ensure_ascii=False),
                    answer,
                    a_imgs[0] if a_imgs else "",
                    json.dumps(a_imgs, ensure_ascii=False),
                    hint,
                    json.dumps(clean_occ, ensure_ascii=False),
                    source,
                    max_order + idx,
                    now,
                    now,
                ),
            )
            created_ids.append(cur.lastrowid)

        if created_ids:
            _merge_group_tags(conn, group_id, all_added_tags)
            conn.execute("UPDATE groups SET updated_at = ? WHERE id = ?", (now, group_id))
            conn.execute("UPDATE subjects SET updated_at = ? WHERE id = ?", (now, grp["subject_id"]))
            placeholders = ",".join("?" for _ in created_ids)
            rows = conn.execute(
                f"""
                SELECT id, group_id, subtopic, tags_json, question, question_image, question_images_json, options_json,
                       answer, answer_image, answer_images_json, hint, occlusion_json, source,
                       'unmarked' AS status, 0 AS interval_days, 0 AS streak, 2.5 AS ease, NULL AS next_review_at,
                       sort_order, created_at, updated_at
                FROM flashcards WHERE id IN ({placeholders}) ORDER BY sort_order ASC, id ASC
                """,
                created_ids,
            ).fetchall()
            return [_deserialize_card(r) for r in rows]
        return []


def update_card(
    user_id: int,
    card_id: int,
    subtopic: str,
    question: str,
    answer: str,
    options: list[str] | None = None,
    source: str = "",
    question_image: str = "",
    answer_image: str = "",
    question_images: list[str] | None = None,
    answer_images: list[str] | None = None,
    target_group_id: int | None = None,
    tags: list[str] | str | None = None,
    hint: str | None = None,
    occlusions: list[dict] | None = None,
) -> tuple[dict | None, list[str]]:
    now = utc_now()
    subtopic = subtopic.strip() or DEFAULT_SUBTOPIC
    clean_options = [str(o).strip() for o in (options or []) if str(o).strip()]
    with get_conn() as conn:
        prev = conn.execute(
            "SELECT group_id, user_id, tags_json, question_image, question_images_json, answer_image, answer_images_json, hint, occlusion_json FROM flashcards WHERE id = ?",
            (card_id,),
        ).fetchone()
        if not prev:
            return None, []

        grp = _get_group_edit_context(conn, user_id, prev["group_id"])
        if not grp:
            return None, []

        new_group_id = prev["group_id"]
        if target_group_id is not None and target_group_id != prev["group_id"]:
            dst = conn.execute(
                "SELECT id FROM groups WHERE id = ? AND user_id = ?",
                (target_group_id, user_id),
            ).fetchone()
            if not dst or prev["user_id"] != user_id:
                return None, []
            new_group_id = target_group_id

        clean_tags = _parse_tags_json(prev["tags_json"]) if tags is None else normalize_tags(tags, max_items=12)
        q_imgs = [u for u in (question_images if question_images is not None else ([question_image] if question_image else [])) if u][:6]
        a_imgs = [u for u in (answer_images if answer_images is not None else ([answer_image] if answer_image else [])) if u][:6]
        clean_hint = prev["hint"] if hint is None else hint.strip()[:500]
        clean_occ = _parse_json_list(prev["occlusion_json"]) if occlusions is None else normalize_occlusions(occlusions)

        old_imgs = set(_merge_images_list(prev["question_image"], prev["question_images_json"])) | set(
            _merge_images_list(prev["answer_image"], prev["answer_images_json"])
        )
        new_imgs = set(q_imgs) | set(a_imgs)
        removed_images = list(old_imgs - new_imgs)

        conn.execute(
            """
            UPDATE flashcards
            SET group_id = ?, subtopic = ?, tags_json = ?, question = ?,
                question_image = ?, question_images_json = ?, options_json = ?,
                answer = ?, answer_image = ?, answer_images_json = ?, hint = ?, occlusion_json = ?,
                source = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                new_group_id,
                subtopic,
                json.dumps(clean_tags, ensure_ascii=False),
                question,
                q_imgs[0] if q_imgs else "",
                json.dumps(q_imgs, ensure_ascii=False),
                json.dumps(clean_options, ensure_ascii=False),
                answer,
                a_imgs[0] if a_imgs else "",
                json.dumps(a_imgs, ensure_ascii=False),
                clean_hint,
                json.dumps(clean_occ, ensure_ascii=False),
                source.strip(),
                now,
                card_id,
            ),
        )
        _merge_group_tags(conn, new_group_id, clean_tags)
        row = conn.execute(
            """
            SELECT f.id, f.group_id, f.subtopic, f.tags_json, f.question,
                   f.question_image, f.question_images_json, f.options_json,
                   f.answer, f.answer_image, f.answer_images_json, f.hint, f.occlusion_json, f.source,
                   COALESCE(cp.status, 'unmarked') AS status,
                   COALESCE(cp.interval_days, 0) AS interval_days,
                   COALESCE(cp.streak, 0) AS streak,
                   COALESCE(cp.ease, 2.5) AS ease,
                   cp.next_review_at,
                   f.sort_order, f.created_at, f.updated_at
            FROM flashcards f
            LEFT JOIN card_progress cp ON cp.card_id = f.id AND cp.user_id = ?
            WHERE f.id = ?
            """,
            (user_id, card_id),
        ).fetchone()
        return _deserialize_card(row), removed_images


def update_card_status(
    user_id: int,
    card_id: int,
    status: str | None = None,
    rating: str | None = None,
    restore: dict | None = None,
) -> dict | None:
    if rating and rating not in VALID_RATINGS:
        return None
    if status and status not in VALID_STATUSES:
        return None
    if not rating and not status and not restore:
        return None

    now = utc_now()
    with get_conn() as conn:
        card = conn.execute(
            """
            SELECT f.id, f.group_id, f.user_id, g.is_public, s.is_public AS subject_is_public
            FROM flashcards f
            JOIN groups g ON g.id = f.group_id
            JOIN subjects s ON s.id = g.subject_id
            WHERE f.id = ?
            """,
            (card_id,),
        ).fetchone()
        if not card:
            return None
        is_owner = card["user_id"] == user_id
        if not is_owner and not (card["is_public"] or card["subject_is_public"]):
            return None

        # Exact Undo restoration
        if isinstance(restore, dict):
            r_status = str(restore.get("status", "unmarked"))
            if r_status not in VALID_STATUSES:
                return None
            if r_status == "unmarked":
                conn.execute("DELETE FROM card_progress WHERE user_id = ? AND card_id = ?", (user_id, card_id))
                return {"id": card["id"], "group_id": card["group_id"], "status": "unmarked", "interval_days": 0, "streak": 0, "ease": 2.5, "next_review_at": None}
            r_int = max(0, int(restore.get("interval_days", 0) or 0))
            r_streak = max(0, int(restore.get("streak", 0) or 0))
            r_ease = max(1.3, min(3.0, float(restore.get("ease", 2.5) or 2.5)))
            r_next = restore.get("next_review_at")
            conn.execute(
                """
                INSERT INTO card_progress (user_id, card_id, status, interval_days, streak, ease, next_review_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(user_id, card_id) DO UPDATE SET
                    status = excluded.status,
                    interval_days = excluded.interval_days,
                    streak = excluded.streak,
                    ease = excluded.ease,
                    next_review_at = excluded.next_review_at,
                    updated_at = excluded.updated_at
                """,
                (user_id, card_id, r_status, r_int, r_streak, r_ease, r_next, now),
            )
            return {"id": card["id"], "group_id": card["group_id"], "status": r_status, "interval_days": r_int, "streak": r_streak, "ease": r_ease, "next_review_at": r_next}

        prev = conn.execute(
            "SELECT status, interval_days, streak, ease FROM card_progress WHERE user_id = ? AND card_id = ?",
            (user_id, card_id),
        ).fetchone()
        prev_interval = prev["interval_days"] if prev else 0
        prev_streak = prev["streak"] if prev else 0
        prev_ease = float(prev["ease"]) if (prev and prev["ease"]) else 2.5

        eff_rating = rating
        if not eff_rating:
            eff_rating = "unmarked" if status == "unmarked" else ("again" if status == "review" else "good")

        if eff_rating == "unmarked":
            conn.execute("DELETE FROM card_progress WHERE user_id = ? AND card_id = ?", (user_id, card_id))
            final_status, new_interval, new_streak, new_ease, next_review = "unmarked", 0, 0, 2.5, None
        elif eff_rating == "again":
            final_status = "review"
            new_interval = 0
            new_streak = 0
            new_ease = round(max(1.3, prev_ease - 0.2), 2)
            next_review = now
            conn.execute(
                """
                INSERT INTO card_progress (user_id, card_id, status, interval_days, streak, ease, next_review_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(user_id, card_id) DO UPDATE SET
                    status = excluded.status, interval_days = excluded.interval_days,
                    streak = excluded.streak, ease = excluded.ease,
                    next_review_at = excluded.next_review_at, updated_at = excluded.updated_at
                """,
                (user_id, card_id, final_status, new_interval, new_streak, new_ease, next_review, now),
            )
            _record_study_log(conn, user_id)
        else:
            final_status = "known"
            if eff_rating == "hard":
                new_streak = max(1, prev_streak)
                new_ease = round(max(1.3, prev_ease - 0.15), 2)
                new_interval = 1 if prev_interval <= 1 else min(60, max(prev_interval + 1, round(prev_interval * 1.2)))
            elif eff_rating == "easy":
                new_streak = prev_streak + 1
                new_ease = round(min(3.0, prev_ease + 0.15), 2)
                if new_streak == 1:
                    new_interval = 4
                elif new_streak == 2:
                    new_interval = 10
                else:
                    new_interval = min(180, max(prev_interval + 3, round(prev_interval * new_ease * 1.3)))
            else:  # good
                new_streak = prev_streak + 1
                new_ease = prev_ease
                if new_streak == 1:
                    new_interval = 1
                elif new_streak == 2:
                    new_interval = 3
                else:
                    new_interval = min(120, max(prev_interval + 1, round(prev_interval * new_ease)))
            next_review = utc_after_days(new_interval)
            conn.execute(
                """
                INSERT INTO card_progress (user_id, card_id, status, interval_days, streak, ease, next_review_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(user_id, card_id) DO UPDATE SET
                    status = excluded.status, interval_days = excluded.interval_days,
                    streak = excluded.streak, ease = excluded.ease,
                    next_review_at = excluded.next_review_at, updated_at = excluded.updated_at
                """,
                (user_id, card_id, final_status, new_interval, new_streak, new_ease, next_review, now),
            )
            _record_study_log(conn, user_id)

        _record_group_activity(conn, user_id, card["group_id"], now)
        if is_owner:
            conn.execute("UPDATE groups SET last_studied_at = ? WHERE id = ?", (now, card["group_id"]))
        return {
            "id": card["id"],
            "group_id": card["group_id"],
            "status": final_status,
            "interval_days": new_interval,
            "streak": new_streak,
            "ease": new_ease,
            "next_review_at": next_review,
        }


def delete_card(user_id: int, card_id: int) -> tuple[bool, list[str]]:
    with get_conn() as conn:
        row = conn.execute(
            "SELECT group_id, question_image, question_images_json, answer_image, answer_images_json FROM flashcards WHERE id = ?",
            (card_id,),
        ).fetchone()
        if not row:
            return False, []
        if not _get_group_edit_context(conn, user_id, row["group_id"]):
            return False, []
        images = _merge_images_list(row["question_image"], row["question_images_json"]) + _merge_images_list(
            row["answer_image"], row["answer_images_json"]
        )
        cur = conn.execute("DELETE FROM flashcards WHERE id = ?", (card_id,))
        return cur.rowcount > 0, images


def is_image_referenced(image_url: str) -> bool:
    if not image_url:
        return False
    like_pat = f"%{image_url}%"
    with get_conn() as conn:
        row = conn.execute(
            """
            SELECT 1 FROM flashcards
            WHERE question_image = ? OR answer_image = ?
               OR question_images_json LIKE ? OR answer_images_json LIKE ?
            LIMIT 1
            """,
            (image_url, image_url, like_pat, like_pat),
        ).fetchone()
        return row is not None


def is_image_public(image_url: str) -> bool:
    if not image_url:
        return False
    like_pat = f"%{image_url}%"
    with get_conn() as conn:
        row = conn.execute(
            """
            SELECT 1
            FROM flashcards f
            JOIN groups g ON g.id = f.group_id
            JOIN subjects s ON s.id = g.subject_id
            WHERE (f.question_image = ? OR f.answer_image = ?
                   OR f.question_images_json LIKE ? OR f.answer_images_json LIKE ?)
              AND (g.is_public = 1 OR s.is_public = 1)
            LIMIT 1
            """,
            (image_url, image_url, like_pat, like_pat),
        ).fetchone()
        return row is not None
