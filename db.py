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


def utc_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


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
                is_public INTEGER NOT NULL DEFAULT 0,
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
                subtopic TEXT NOT NULL DEFAULT 'General',
                question TEXT NOT NULL DEFAULT '',
                question_image TEXT NOT NULL DEFAULT '',
                options_json TEXT NOT NULL DEFAULT '[]',
                answer TEXT NOT NULL DEFAULT '',
                answer_image TEXT NOT NULL DEFAULT '',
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
                updated_at TEXT NOT NULL DEFAULT (datetime('now')),
                PRIMARY KEY (user_id, card_id)
            );
            CREATE INDEX IF NOT EXISTS idx_card_progress_card ON card_progress(card_id);
            """
        )

        # Safe additive migrations for existing databases
        card_cols = {row["name"] for row in conn.execute("PRAGMA table_info(flashcards)").fetchall()}
        if "question_image" not in card_cols:
            conn.execute("ALTER TABLE flashcards ADD COLUMN question_image TEXT NOT NULL DEFAULT ''")
        if "answer_image" not in card_cols:
            conn.execute("ALTER TABLE flashcards ADD COLUMN answer_image TEXT NOT NULL DEFAULT ''")

        subj_cols = {row["name"] for row in conn.execute("PRAGMA table_info(subjects)").fetchall()}
        if "is_public" not in subj_cols:
            conn.execute("ALTER TABLE subjects ADD COLUMN is_public INTEGER NOT NULL DEFAULT 0")

        grp_cols = {row["name"] for row in conn.execute("PRAGMA table_info(groups)").fetchall()}
        if "is_public" not in grp_cols:
            conn.execute("ALTER TABLE groups ADD COLUMN is_public INTEGER NOT NULL DEFAULT 0")

        # Migrate legacy owner statuses from flashcards.status into card_progress
        conn.execute(
            """
            INSERT OR IGNORE INTO card_progress (user_id, card_id, status, updated_at)
            SELECT user_id, id, status, updated_at
            FROM flashcards
            WHERE status IN ('known', 'review')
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


# --- Dashboard & Subject Operations ---

def get_dashboard(user_id: int) -> dict:
    with get_conn() as conn:
        subjects = conn.execute(
            """
            SELECT
                s.id,
                s.name,
                s.description,
                s.color,
                s.is_public,
                s.created_at,
                s.updated_at,
                COUNT(DISTINCT g.id) AS group_count,
                COUNT(DISTINCT CASE WHEN g.is_public = 1 THEN g.id END) AS public_group_count,
                COUNT(f.id) AS card_count,
                COALESCE(SUM(CASE WHEN COALESCE(cp.status, 'unmarked') = 'known' THEN 1 ELSE 0 END), 0) AS known_count,
                COALESCE(SUM(CASE WHEN COALESCE(cp.status, 'unmarked') = 'review' THEN 1 ELSE 0 END), 0) AS review_count
            FROM subjects s
            LEFT JOIN groups g ON g.subject_id = s.id
            LEFT JOIN flashcards f ON f.group_id = g.id
            LEFT JOIN card_progress cp ON cp.card_id = f.id AND cp.user_id = ?
            WHERE s.user_id = ?
            GROUP BY s.id
            ORDER BY s.updated_at DESC, s.id DESC
            """,
            (user_id, user_id),
        ).fetchall()

        recent_groups = conn.execute(
            """
            SELECT
                g.id,
                g.subject_id,
                g.name,
                g.description,
                g.is_public,
                g.last_studied_at,
                g.updated_at,
                s.name AS subject_name,
                s.color AS subject_color,
                s.is_public AS subject_is_public,
                COUNT(f.id) AS card_count,
                COALESCE(SUM(CASE WHEN COALESCE(cp.status, 'unmarked') = 'known' THEN 1 ELSE 0 END), 0) AS known_count,
                COALESCE(SUM(CASE WHEN COALESCE(cp.status, 'unmarked') = 'review' THEN 1 ELSE 0 END), 0) AS review_count,
                COUNT(DISTINCT NULLIF(TRIM(f.subtopic), '')) AS subtopic_count
            FROM groups g
            JOIN subjects s ON s.id = g.subject_id
            LEFT JOIN flashcards f ON f.group_id = g.id
            LEFT JOIN card_progress cp ON cp.card_id = f.id AND cp.user_id = ?
            WHERE g.user_id = ?
            GROUP BY g.id
            ORDER BY COALESCE(g.last_studied_at, g.updated_at) DESC, g.id DESC
            LIMIT 6
            """,
            (user_id, user_id),
        ).fetchall()

        shared_subjects = conn.execute(
            """
            SELECT
                s.id,
                s.name,
                s.description,
                s.color,
                s.is_public,
                u.username AS owner_username,
                COUNT(DISTINCT g.id) AS group_count,
                COUNT(f.id) AS card_count,
                COALESCE(SUM(CASE WHEN COALESCE(cp.status, 'unmarked') = 'known' THEN 1 ELSE 0 END), 0) AS known_count,
                COALESCE(SUM(CASE WHEN COALESCE(cp.status, 'unmarked') = 'review' THEN 1 ELSE 0 END), 0) AS review_count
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
                COALESCE(SUM(CASE WHEN COALESCE(cp.status, 'unmarked') = 'review' THEN 1 ELSE 0 END), 0) AS review_cards
            FROM flashcards f
            LEFT JOIN card_progress cp ON cp.card_id = f.id AND cp.user_id = ?
            WHERE f.user_id = ?
            """,
            (user_id, user_id, user_id, user_id),
        ).fetchone()

        def _fmt_subj(r):
            d = dict(r)
            d["is_public"] = bool(d["is_public"])
            return d

        def _fmt_grp(r):
            d = dict(r)
            d["is_public"] = bool(d["is_public"] or d.get("subject_is_public"))
            return d

        return {
            "stats": dict(totals),
            "subjects": [_fmt_subj(r) for r in subjects],
            "recent_groups": [_fmt_grp(r) for r in recent_groups],
            "shared_subjects": [_fmt_subj(r) for r in shared_subjects],
        }


def create_subject(
    user_id: int,
    name: str,
    description: str = "",
    color: str = "primary",
    is_public: bool = False,
) -> dict:
    color = color if color in VALID_COLORS else "primary"
    now = utc_now()
    with get_conn() as conn:
        cur = conn.execute(
            """
            INSERT INTO subjects (user_id, name, description, color, is_public, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (user_id, name, description, color, 1 if is_public else 0, now, now),
        )
        row = conn.execute(
            "SELECT id, name, description, color, is_public, created_at, updated_at FROM subjects WHERE id = ?",
            (cur.lastrowid,),
        ).fetchone()
        d = dict(row)
        d["is_public"] = bool(d["is_public"])
        return d


def update_subject(
    user_id: int,
    subject_id: int,
    name: str,
    description: str = "",
    color: str = "primary",
    is_public: bool | None = None,
) -> dict | None:
    color = color if color in VALID_COLORS else "primary"
    now = utc_now()
    with get_conn() as conn:
        existing = conn.execute(
            "SELECT is_public FROM subjects WHERE id = ? AND user_id = ?",
            (subject_id, user_id),
        ).fetchone()
        if not existing:
            return None
        pub = existing["is_public"] if is_public is None else (1 if is_public else 0)
        conn.execute(
            """
            UPDATE subjects
            SET name = ?, description = ?, color = ?, is_public = ?, updated_at = ?
            WHERE id = ? AND user_id = ?
            """,
            (name, description, color, pub, now, subject_id, user_id),
        )
        row = conn.execute(
            "SELECT id, name, description, color, is_public, created_at, updated_at FROM subjects WHERE id = ?",
            (subject_id,),
        ).fetchone()
        d = dict(row)
        d["is_public"] = bool(d["is_public"])
        return d


def set_subject_public(user_id: int, subject_id: int, is_public: bool) -> dict | None:
    now = utc_now()
    with get_conn() as conn:
        cur = conn.execute(
            "UPDATE subjects SET is_public = ?, updated_at = ? WHERE id = ? AND user_id = ?",
            (1 if is_public else 0, now, subject_id, user_id),
        )
        if cur.rowcount == 0:
            return None
        row = conn.execute(
            "SELECT id, name, description, color, is_public, created_at, updated_at FROM subjects WHERE id = ?",
            (subject_id,),
        ).fetchone()
        d = dict(row)
        d["is_public"] = bool(d["is_public"])
        return d


def delete_subject(user_id: int, subject_id: int) -> tuple[bool, list[str]]:
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT f.question_image, f.answer_image
            FROM flashcards f
            JOIN groups g ON g.id = f.group_id
            WHERE g.subject_id = ? AND f.user_id = ?
            """,
            (subject_id, user_id),
        ).fetchall()
        images = [img for r in rows for img in (r["question_image"], r["answer_image"]) if img]
        cur = conn.execute(
            "DELETE FROM subjects WHERE id = ? AND user_id = ?",
            (subject_id, user_id),
        )
        return cur.rowcount > 0, images


def get_subject_detail(user_id: int, subject_id: int) -> dict | None:
    with get_conn() as conn:
        subject = conn.execute(
            """
            SELECT s.id, s.user_id, s.name, s.description, s.color, s.is_public, s.created_at, s.updated_at,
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
                g.is_public,
                g.last_studied_at,
                g.created_at,
                g.updated_at,
                COUNT(f.id) AS card_count,
                COALESCE(SUM(CASE WHEN COALESCE(cp.status, 'unmarked') = 'known' THEN 1 ELSE 0 END), 0) AS known_count,
                COALESCE(SUM(CASE WHEN COALESCE(cp.status, 'unmarked') = 'review' THEN 1 ELSE 0 END), 0) AS review_count,
                COUNT(DISTINCT NULLIF(TRIM(f.subtopic), '')) AS subtopic_count
            FROM groups g
            LEFT JOIN flashcards f ON f.group_id = g.id
            LEFT JOIN card_progress cp ON cp.card_id = f.id AND cp.user_id = ?
            WHERE g.subject_id = ? {group_filter}
            GROUP BY g.id
            ORDER BY g.created_at ASC, g.id ASC
            """,
            (user_id, subject_id),
        ).fetchall()

        data = dict(subject)
        data["is_owner"] = is_owner
        data["is_public"] = bool(data["is_public"])
        data["groups"] = []
        for r in groups:
            gd = dict(r)
            gd["is_public"] = bool(gd["is_public"])
            gd["effective_public"] = bool(gd["is_public"] or data["is_public"])
            data["groups"].append(gd)
        return data


# --- Group Operations ---

def create_group(
    user_id: int,
    subject_id: int,
    name: str,
    description: str = "",
    is_public: bool = False,
) -> dict | None:
    now = utc_now()
    with get_conn() as conn:
        subj = conn.execute(
            "SELECT id FROM subjects WHERE id = ? AND user_id = ?",
            (subject_id, user_id),
        ).fetchone()
        if not subj:
            return None
        cur = conn.execute(
            """
            INSERT INTO groups (subject_id, user_id, name, description, is_public, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (subject_id, user_id, name, description, 1 if is_public else 0, now, now),
        )
        conn.execute("UPDATE subjects SET updated_at = ? WHERE id = ?", (now, subject_id))
        row = conn.execute(
            "SELECT id, subject_id, name, description, is_public, last_studied_at, created_at, updated_at FROM groups WHERE id = ?",
            (cur.lastrowid,),
        ).fetchone()
        d = dict(row)
        d["is_public"] = bool(d["is_public"])
        return d


def update_group(
    user_id: int,
    group_id: int,
    name: str,
    description: str = "",
    is_public: bool | None = None,
) -> dict | None:
    now = utc_now()
    with get_conn() as conn:
        existing = conn.execute(
            "SELECT is_public FROM groups WHERE id = ? AND user_id = ?",
            (group_id, user_id),
        ).fetchone()
        if not existing:
            return None
        pub = existing["is_public"] if is_public is None else (1 if is_public else 0)
        conn.execute(
            """
            UPDATE groups
            SET name = ?, description = ?, is_public = ?, updated_at = ?
            WHERE id = ? AND user_id = ?
            """,
            (name, description, pub, now, group_id, user_id),
        )
        row = conn.execute(
            "SELECT id, subject_id, name, description, is_public, last_studied_at, created_at, updated_at FROM groups WHERE id = ?",
            (group_id,),
        ).fetchone()
        d = dict(row)
        d["is_public"] = bool(d["is_public"])
        return d


def set_group_public(user_id: int, group_id: int, is_public: bool) -> dict | None:
    now = utc_now()
    with get_conn() as conn:
        cur = conn.execute(
            "UPDATE groups SET is_public = ?, updated_at = ? WHERE id = ? AND user_id = ?",
            (1 if is_public else 0, now, group_id, user_id),
        )
        if cur.rowcount == 0:
            return None
        row = conn.execute(
            "SELECT id, subject_id, name, description, is_public, last_studied_at, created_at, updated_at FROM groups WHERE id = ?",
            (group_id,),
        ).fetchone()
        d = dict(row)
        d["is_public"] = bool(d["is_public"])
        return d


def delete_group(user_id: int, group_id: int) -> tuple[bool, list[str]]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT question_image, answer_image FROM flashcards WHERE group_id = ? AND user_id = ?",
            (group_id, user_id),
        ).fetchall()
        images = [img for r in rows for img in (r["question_image"], r["answer_image"]) if img]
        cur = conn.execute(
            "DELETE FROM groups WHERE id = ? AND user_id = ?",
            (group_id, user_id),
        )
        return cur.rowcount > 0, images


def _deserialize_card(row: sqlite3.Row) -> dict:
    d = dict(row)
    try:
        opts = json.loads(d.pop("options_json", "[]") or "[]")
        d["options"] = [str(o) for o in opts if str(o).strip()] if isinstance(opts, list) else []
    except Exception:
        d["options"] = []
    return d


def get_group_detail(user_id: int, group_id: int, touch_studied: bool = True) -> dict | None:
    now = utc_now()
    with get_conn() as conn:
        group = conn.execute(
            """
            SELECT
                g.id, g.subject_id, g.user_id, g.name, g.description, g.is_public,
                g.last_studied_at, g.created_at, g.updated_at,
                s.name AS subject_name, s.color AS subject_color, s.is_public AS subject_is_public,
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

        if touch_studied and is_owner:
            conn.execute("UPDATE groups SET last_studied_at = ? WHERE id = ?", (now, group_id))

        cards = conn.execute(
            """
            SELECT
                f.id, f.group_id, f.subtopic, f.question, f.question_image, f.options_json,
                f.answer, f.answer_image, f.source,
                COALESCE(cp.status, 'unmarked') AS status,
                f.sort_order, f.created_at, f.updated_at
            FROM flashcards f
            LEFT JOIN card_progress cp ON cp.card_id = f.id AND cp.user_id = ?
            WHERE f.group_id = ?
            ORDER BY f.sort_order ASC, f.id ASC
            """,
            (user_id, group_id),
        ).fetchall()

        data = dict(group)
        data["is_owner"] = is_owner
        data["is_public"] = bool(data["is_public"])
        data["subject_is_public"] = bool(data["subject_is_public"])
        data["effective_public"] = effective_public
        data["cards"] = [_deserialize_card(r) for r in cards]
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


def clone_subject(user_id: int, source_subject_id: int, uploads_root: Path) -> dict | None:
    detail = get_subject_detail(user_id, source_subject_id)
    if not detail:
        return None
    new_subj = create_subject(
        user_id,
        detail["name"],
        detail["description"],
        detail["color"],
        is_public=False,
    )
    for grp in detail["groups"]:
        gdetail = get_group_detail(user_id, grp["id"], touch_studied=False)
        if not gdetail:
            continue
        new_grp = create_group(user_id, new_subj["id"], gdetail["name"], gdetail["description"], is_public=False)
        cards_payload = []
        for c in gdetail["cards"]:
            cards_payload.append(
                {
                    "subtopic": c["subtopic"],
                    "question": c["question"],
                    "question_image": _copy_image_for_user(c["question_image"], user_id, uploads_root),
                    "options": c["options"],
                    "answer": c["answer"],
                    "answer_image": _copy_image_for_user(c["answer_image"], user_id, uploads_root),
                    "source": c["source"],
                }
            )
        if cards_payload:
            bulk_create_cards(user_id, new_grp["id"], cards_payload)
    return new_subj


def clone_group(user_id: int, source_group_id: int, target_subject_id: int | None, uploads_root: Path) -> dict | None:
    gdetail = get_group_detail(user_id, source_group_id, touch_studied=False)
    if not gdetail:
        return None
    if target_subject_id is None:
        # Reuse user's own subject with same name, or create it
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

    new_grp = create_group(user_id, target_subject_id, gdetail["name"], gdetail["description"], is_public=False)
    if not new_grp:
        return None
    cards_payload = [
        {
            "subtopic": c["subtopic"],
            "question": c["question"],
            "question_image": _copy_image_for_user(c["question_image"], user_id, uploads_root),
            "options": c["options"],
            "answer": c["answer"],
            "answer_image": _copy_image_for_user(c["answer_image"], user_id, uploads_root),
            "source": c["source"],
        }
        for c in gdetail["cards"]
    ]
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
) -> dict | None:
    now = utc_now()
    subtopic = subtopic.strip() or "General"
    clean_options = [str(o).strip() for o in (options or []) if str(o).strip()]
    with get_conn() as conn:
        grp = conn.execute(
            "SELECT id, subject_id FROM groups WHERE id = ? AND user_id = ?",
            (group_id, user_id),
        ).fetchone()
        if not grp:
            return None
        max_order = conn.execute(
            "SELECT COALESCE(MAX(sort_order), 0) FROM flashcards WHERE group_id = ?",
            (group_id,),
        ).fetchone()[0]
        cur = conn.execute(
            """
            INSERT INTO flashcards (
                group_id, user_id, subtopic, question, question_image, options_json, answer, answer_image, source, sort_order, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                group_id,
                user_id,
                subtopic,
                question,
                question_image.strip(),
                json.dumps(clean_options, ensure_ascii=False),
                answer,
                answer_image.strip(),
                source.strip(),
                max_order + 1,
                now,
                now,
            ),
        )
        conn.execute("UPDATE groups SET updated_at = ? WHERE id = ?", (now, group_id))
        conn.execute("UPDATE subjects SET updated_at = ? WHERE id = ?", (now, grp["subject_id"]))
        row = conn.execute(
            """
            SELECT id, group_id, subtopic, question, question_image, options_json, answer, answer_image, source, 'unmarked' AS status, sort_order, created_at, updated_at
            FROM flashcards WHERE id = ?
            """,
            (cur.lastrowid,),
        ).fetchone()
        return _deserialize_card(row)


def bulk_create_cards(user_id: int, group_id: int, cards: list[dict]) -> list[dict] | None:
    now = utc_now()
    with get_conn() as conn:
        grp = conn.execute(
            "SELECT id, subject_id FROM groups WHERE id = ? AND user_id = ?",
            (group_id, user_id),
        ).fetchone()
        if not grp:
            return None
        max_order = conn.execute(
            "SELECT COALESCE(MAX(sort_order), 0) FROM flashcards WHERE group_id = ?",
            (group_id,),
        ).fetchone()[0]

        created_ids = []
        for idx, item in enumerate(cards, start=1):
            question = str(item.get("question", "")).strip()
            question_image = str(item.get("question_image", "")).strip()
            answer = str(item.get("answer", "")).strip()
            answer_image = str(item.get("answer_image", "")).strip()
            if (not question and not question_image) or (not answer and not answer_image):
                continue
            subtopic = str(item.get("subtopic", "")).strip() or "General"
            source = str(item.get("source", "")).strip()
            raw_opts = item.get("options") or []
            clean_opts = [str(o).strip() for o in raw_opts if str(o).strip()] if isinstance(raw_opts, list) else []
            cur = conn.execute(
                """
                INSERT INTO flashcards (
                    group_id, user_id, subtopic, question, question_image, options_json, answer, answer_image, source, sort_order, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    group_id,
                    user_id,
                    subtopic,
                    question,
                    question_image,
                    json.dumps(clean_opts, ensure_ascii=False),
                    answer,
                    answer_image,
                    source,
                    max_order + idx,
                    now,
                    now,
                ),
            )
            created_ids.append(cur.lastrowid)

        if created_ids:
            conn.execute("UPDATE groups SET updated_at = ? WHERE id = ?", (now, group_id))
            conn.execute("UPDATE subjects SET updated_at = ? WHERE id = ?", (now, grp["subject_id"]))
            placeholders = ",".join("?" for _ in created_ids)
            rows = conn.execute(
                f"""
                SELECT id, group_id, subtopic, question, question_image, options_json, answer, answer_image, source, 'unmarked' AS status, sort_order, created_at, updated_at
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
) -> tuple[dict | None, list[str]]:
    now = utc_now()
    subtopic = subtopic.strip() or "General"
    clean_options = [str(o).strip() for o in (options or []) if str(o).strip()]
    q_img = question_image.strip()
    a_img = answer_image.strip()
    with get_conn() as conn:
        prev = conn.execute(
            "SELECT question_image, answer_image FROM flashcards WHERE id = ? AND user_id = ?",
            (card_id, user_id),
        ).fetchone()
        if not prev:
            return None, []
        removed_images: list[str] = []
        if prev["question_image"] and prev["question_image"] != q_img:
            removed_images.append(prev["question_image"])
        if prev["answer_image"] and prev["answer_image"] != a_img:
            removed_images.append(prev["answer_image"])

        conn.execute(
            """
            UPDATE flashcards
            SET subtopic = ?, question = ?, question_image = ?, options_json = ?, answer = ?, answer_image = ?, source = ?, updated_at = ?
            WHERE id = ? AND user_id = ?
            """,
            (
                subtopic,
                question,
                q_img,
                json.dumps(clean_options, ensure_ascii=False),
                answer,
                a_img,
                source.strip(),
                now,
                card_id,
                user_id,
            ),
        )
        row = conn.execute(
            """
            SELECT f.id, f.group_id, f.subtopic, f.question, f.question_image, f.options_json,
                   f.answer, f.answer_image, f.source, COALESCE(cp.status, 'unmarked') AS status,
                   f.sort_order, f.created_at, f.updated_at
            FROM flashcards f
            LEFT JOIN card_progress cp ON cp.card_id = f.id AND cp.user_id = ?
            WHERE f.id = ?
            """,
            (user_id, card_id),
        ).fetchone()
        return _deserialize_card(row), removed_images


def update_card_status(user_id: int, card_id: int, status: str) -> dict | None:
    if status not in VALID_STATUSES:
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

        if status == "unmarked":
            conn.execute("DELETE FROM card_progress WHERE user_id = ? AND card_id = ?", (user_id, card_id))
        else:
            conn.execute(
                """
                INSERT INTO card_progress (user_id, card_id, status, updated_at)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(user_id, card_id) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at
                """,
                (user_id, card_id, status, now),
            )
        if is_owner:
            conn.execute("UPDATE groups SET last_studied_at = ? WHERE id = ?", (now, card["group_id"]))
        return {"id": card["id"], "group_id": card["group_id"], "status": status}


def delete_card(user_id: int, card_id: int) -> tuple[bool, list[str]]:
    with get_conn() as conn:
        row = conn.execute(
            "SELECT question_image, answer_image FROM flashcards WHERE id = ? AND user_id = ?",
            (card_id, user_id),
        ).fetchone()
        if not row:
            return False, []
        images = [img for img in (row["question_image"], row["answer_image"]) if img]
        cur = conn.execute(
            "DELETE FROM flashcards WHERE id = ? AND user_id = ?",
            (card_id, user_id),
        )
        return cur.rowcount > 0, images


def is_image_referenced(user_id: int, image_url: str) -> bool:
    if not image_url:
        return False
    with get_conn() as conn:
        row = conn.execute(
            "SELECT 1 FROM flashcards WHERE user_id = ? AND (question_image = ? OR answer_image = ?) LIMIT 1",
            (user_id, image_url, image_url),
        ).fetchone()
        return row is not None


def is_image_public(image_url: str) -> bool:
    if not image_url:
        return False
    with get_conn() as conn:
        row = conn.execute(
            """
            SELECT 1
            FROM flashcards f
            JOIN groups g ON g.id = f.group_id
            JOIN subjects s ON s.id = g.subject_id
            WHERE (f.question_image = ? OR f.answer_image = ?)
              AND (g.is_public = 1 OR s.is_public = 1)
            LIMIT 1
            """,
            (image_url, image_url),
        ).fetchone()
        return row is not None
