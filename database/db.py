"""Object-Oriented SQLite Database, Domain Models, Auth & CMS Layer for DIRNEX."""

from dataclasses import dataclass
import base64
import datetime
import hashlib
import hmac
import json
import os
import secrets
import sqlite3
import threading
import time

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

DB_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.environ.get("DIRNEX_DB_PATH") or os.environ.get("DB_PATH") or os.path.join(DB_DIR, "dirnex.db")
SCHEMA_PATH = os.path.join(DB_DIR, "schema.sql")
SEED_PATH = os.path.join(DB_DIR, "seed.sql")

SESSION_TTL_SECONDS = 60 * 60 * 12  # 12 hours
PBKDF2_ITERATIONS = 600_000
LEGACY_PBKDF2_ITERATIONS = 120_000
LOGIN_MAX_FAILURES = 5
LOGIN_LOCK_SECONDS = 60 * 60
_kek_cache = None
_kek_path = os.path.join(DB_DIR, "dirnex.kek")


def _b64e(raw):
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def _b64d(data):
    return base64.urlsafe_b64decode(data + "=" * (-len(data) % 4))


def _load_kek():
    global _kek_cache
    if _kek_cache is not None:
        return _kek_cache
    raw = os.environ.get("DIRNEX_KEK") or os.environ.get("DIRNEX_SECRET_KEY") or os.environ.get("SECRET_KEY") or ""
    raw = raw.strip()
    if raw:
        try:
            decoded = base64.b64decode(raw, validate=True)
            if len(decoded) == 32:
                _kek_cache = decoded
                return _kek_cache
        except Exception:
            pass
        try:
            decoded = bytes.fromhex(raw)
            if len(decoded) == 32:
                _kek_cache = decoded
                return _kek_cache
        except Exception:
            pass
        _kek_cache = hashlib.sha256(raw.encode("utf-8")).digest()
        return _kek_cache
    if os.path.exists(_kek_path):
        with open(_kek_path, "rb") as f:
            _kek_cache = f.read()
        if len(_kek_cache) != 32:
            raise RuntimeError("Fichier KEK invalide.")
        return _kek_cache
    _kek_cache = secrets.token_bytes(32)
    fd = os.open(_kek_path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    try:
        os.write(fd, _kek_cache)
    finally:
        os.close(fd)
    return _kek_cache


def wrap_dek(dek):
    nonce = secrets.token_bytes(12)
    ct = AESGCM(_load_kek()).encrypt(nonce, dek, None)
    return f"dek:v1.{_b64e(nonce)}.{_b64e(ct)}"


def unwrap_dek(token):
    parts = str(token or "").split(".")
    if len(parts) != 3 or parts[0] != "dek:v1":
        raise ValueError("DEK enveloppé invalide.")
    nonce = _b64d(parts[1])
    ct = _b64d(parts[2])
    return AESGCM(_load_kek()).decrypt(nonce, ct, None)


def new_dek():
    return secrets.token_bytes(32)


def encrypt_field(dek, plaintext):
    nonce = secrets.token_bytes(12)
    ct = AESGCM(dek).encrypt(nonce, str(plaintext or "").encode("utf-8"), None)
    return f"enc:v1.{_b64e(nonce)}.{_b64e(ct)}"


def decrypt_field(dek, token):
    parts = str(token or "").split(".")
    if len(parts) != 3 or parts[0] != "enc:v1":
        return token
    nonce = _b64d(parts[1])
    ct = _b64d(parts[2])
    return AESGCM(dek).decrypt(nonce, ct, None).decode("utf-8")


def is_encrypted_value(value):
    return str(value or "").startswith("enc:v1.")


MONTHS_FR = [
    "jan.", "fév.", "mars", "avr.", "mai", "juin",
    "juil.", "août", "sept.", "oct.", "nov.", "déc."
]


def _today_fr():
    now = datetime.datetime.now()
    return f"{now.day} {MONTHS_FR[now.month - 1]} {now.year}"


@dataclass
class MessageQuote:
    """Domain model representing a client message or quote request."""
    id: str
    client: str
    contact_ref: str
    service: str
    date: str
    status: str
    budget: str
    message: str

    @classmethod
    def from_payload(cls, qid, payload):
        client = str(payload.get("client", "")).strip()
        message = str(payload.get("message", "")).strip()
        if not client or not message:
            raise ValueError("Le nom complet et le message sont obligatoires.")
        req_type = str(payload.get("type", "devis")).strip().lower()
        email = str(payload.get("email", "")).strip()
        phone = str(payload.get("phone", "")).strip()
        contact_parts = [p for p in (email, phone) if p]
        contact_ref = " • ".join(contact_parts) or str(payload.get("contactRef", "Via formulaire")).strip()
        service = "Message simple" if req_type == "message" else str(payload.get("service", "Demande de devis")).strip()
        budget = "—" if req_type == "message" else (str(payload.get("budget", "À estimer")).strip() or "À estimer")
        return cls(
            id=qid,
            client=client,
            contact_ref=contact_ref,
            service=service,
            date=_today_fr(),
            status="Nouveau",
            budget=budget,
            message=message,
        )


@dataclass
class MediaImage:
    """Domain model representing a gallery image (local upload or external URL)."""
    file: str
    label: str

    def validate(self):
        if not self.file:
            raise ValueError("L'URL ou le chemin de l'image est obligatoire.")
        if not (self.file.startswith("http://") or self.file.startswith("https://") or self.file.startswith("assets/")):
            raise ValueError("L'image doit être une URL http(s):// ou un chemin assets/.")


class DirnexDatabase:
    """Encapsulates all SQLite persistence, sessions, CMS, and CRUD operations."""

    ALLOWED_TOGGLES = {
        "services": "active",
        "actualites": "published",
        "testimonials": "published",
        "notifications": "read",
    }
    ALLOWED_DELETES = {"services", "realisations", "quotes", "actualites", "team", "testimonials", "users", "notifications"}
    TRASH_TABLES = {
        "realisations": ("Réalisation", "title", "category"),
        "services": ("Service", "title", "category"),
        "actualites": ("Actualité", "title", "category"),
        "quotes": ("Demande / Message", "client", "service"),
        "team": ("Équipe", "name", "role"),
        "testimonials": ("Témoignage", "author", "company"),
    }

    def __init__(self, db_path=DB_PATH):
        self.db_path = db_path
        self._lock = threading.RLock()
        self._initialized = False

    def connect(self):
        conn = sqlite3.connect(self.db_path, timeout=15.0, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA busy_timeout=15000")
        conn.execute("PRAGMA synchronous=NORMAL")
        conn.execute("PRAGMA foreign_keys=ON")
        return conn

    @staticmethod
    def hash_password(password, salt=None, iterations=PBKDF2_ITERATIONS):
        if not salt:
            salt = secrets.token_hex(16)
        dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), iterations)
        return f"pbkdf2-sha256${iterations}${salt}${dk.hex()}"

    @staticmethod
    def _parse_password_hash(stored_hash):
        parts = str(stored_hash or "").split("$")
        if len(parts) == 4 and parts[0] == "pbkdf2-sha256":
            return "pbkdf2-sha256", int(parts[1]), parts[2], parts[3]
        if len(parts) == 3 and parts[0] == "pbkdf2":
            return "pbkdf2", LEGACY_PBKDF2_ITERATIONS, parts[1], parts[2]
        raise ValueError("Format de hash invalide.")

    @classmethod
    def verify_password(cls, password, stored_hash):
        try:
            scheme, iterations, salt, hex_digest = cls._parse_password_hash(stored_hash)
            if scheme not in {"pbkdf2", "pbkdf2-sha256"}:
                return False
            candidate = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), iterations).hex()
            return hmac.compare_digest(candidate, hex_digest)
        except Exception:
            return False

    @classmethod
    def password_needs_rehash(cls, stored_hash):
        try:
            _, iterations, _, _ = cls._parse_password_hash(stored_hash)
            return iterations < PBKDF2_ITERATIONS
        except Exception:
            return True

    def _seed_default_users(self, conn):
        defaults = [
            ("usr-1", "dirnex_admin", "Administrateur DIRNEX", "Dirnex2026!", "Administrateur"),
            ("usr-2", "josue_dirnex", "Josué Musombo", "Dirnex2026!", "Éditeur CMS"),
            ("usr-3", "support_dirnex", "Support Client", "Dirnex2026!", "Gestionnaire Devis"),
        ]
        for uid, username, name, raw_pw, role in defaults:
            conn.execute(
                "INSERT OR IGNORE INTO users (id, username, name, password_hash, role, status) VALUES (?, ?, ?, ?, ?, 'Actif')",
                (uid, username, name, self.hash_password(raw_pw), role),
            )

    def init_db(self, force_seed=False):
        if self._initialized and not force_seed and os.path.exists(self.db_path):
            return
        with self._lock:
            if self._initialized and not force_seed and os.path.exists(self.db_path):
                return
            db_parent = os.path.dirname(os.path.abspath(self.db_path))
            if db_parent:
                os.makedirs(db_parent, exist_ok=True)
            needs_seed = force_seed or not os.path.exists(self.db_path)
            with self.connect() as conn:
                conn.execute("PRAGMA journal_mode=WAL")
                if force_seed:
                    for tbl in ("sessions", "notifications", "users", "testimonials", "team", "quotes", "quote_replies", "actualites", "realisations", "services", "pages", "cms_blocks", "settings", "gallery", "site_visits", "trash", "login_attempts"):
                        conn.execute(f"DROP TABLE IF EXISTS {tbl}")
                with open(SCHEMA_PATH, "r", encoding="utf-8") as f:
                    conn.executescript(f.read())
                if not needs_seed:
                    count = conn.execute("SELECT COUNT(*) FROM settings").fetchone()[0]
                    needs_seed = count == 0
                if needs_seed:
                    with open(SEED_PATH, "r", encoding="utf-8") as f:
                        conn.executescript(f.read())
                    self._seed_default_users(conn)
                else:
                    if conn.execute("SELECT COUNT(*) FROM users").fetchone()[0] == 0:
                        self._seed_default_users(conn)
                cols = {r[1] for r in conn.execute("PRAGMA table_info(services)").fetchall()}
                if "link_url" not in cols:
                    conn.execute("ALTER TABLE services ADD COLUMN link_url TEXT NOT NULL DEFAULT ''")
                if "points" not in cols:
                    conn.execute("ALTER TABLE services ADD COLUMN points TEXT NOT NULL DEFAULT ''")
                team_cols = {r[1] for r in conn.execute("PRAGMA table_info(team)").fetchall()}
                if "image" not in team_cols:
                    conn.execute("ALTER TABLE team ADD COLUMN image TEXT NOT NULL DEFAULT ''")
                for table in ("quotes", "quote_replies"):
                    tcols = {r[1] for r in conn.execute(f"PRAGMA table_info({table})").fetchall()}
                    if "dek_wrapped" not in tcols:
                        conn.execute(f"ALTER TABLE {table} ADD COLUMN dek_wrapped TEXT")
                cms_defaults = [
                    ("home", "aboutCard1Image", "Image carte expertise", "image", "assets/images/1.jpg", 12),
                    ("home", "aboutCard2Image", "Image carte engagement", "image", "assets/images/5.jpg", 13),
                    ("about", "aboutImage", "Image principale À propos", "image", "assets/images/dirnex.JPG", 7),
                    ("methode", "step1Image", "Étape 1 — Image", "image", "assets/images/1.jpg", 11),
                    ("methode", "step2Image", "Étape 2 — Image", "image", "assets/images/2.jpg", 12),
                    ("methode", "step3Image", "Étape 3 — Image", "image", "assets/images/exteri.jpg", 13),
                    ("methode", "step4Image", "Étape 4 — Image", "image", "assets/images/finition.jpg", 14),
                ]
                for pid, key, label, ftype, val, order in cms_defaults:
                    conn.execute(
                        "INSERT OR IGNORE INTO cms_blocks (page_id, block_key, label, field_type, value, sort_order) VALUES (?, ?, ?, ?, ?, ?)",
                        (pid, key, label, ftype, val, order),
                    )
                conn.commit()
            self._initialized = True

    @staticmethod
    def _rows(conn, query, params=()):
        return [dict(r) for r in conn.execute(query, params).fetchall()]

    def _load_cms_dict(self, conn):
        rows = self._rows(conn, "SELECT page_id, block_key, label, field_type, value, sort_order FROM cms_blocks ORDER BY page_id, sort_order")
        cms_map, cms_schema = {}, {}
        for r in rows:
            pid = r["page_id"]
            cms_map.setdefault(pid, {})[r["block_key"]] = r["value"]
            cms_schema.setdefault(pid, []).append({
                "key": r["block_key"],
                "label": r["label"],
                "type": r["field_type"],
                "value": r["value"],
            })
        return cms_map, cms_schema

    @staticmethod
    def _load_settings(conn, include_private=False):
        s = dict(conn.execute("SELECT * FROM settings WHERE id = 1").fetchone())
        data = {
            "companyName": s["company_name"],
            "tagline": s["tagline"],
            "city": s["city"],
            "phone": s["phone"],
            "logoUrl": s.get("logo_url", "assets/images/dirnex.JPG"),
            "heroHeight": s.get("hero_height", "560px"),
            "heroPosition": s.get("hero_position", "center center"),
            "cardImageHeight": s.get("card_image_height", "230px"),
            "cardImageFit": s.get("card_image_fit", "cover"),
            "cardImagePosition": s.get("card_image_position", "center center"),
            "aboutImageHeight": s.get("about_image_height", "380px"),
            "seoTitle": s["seo_title"],
            "seoDescription": s["seo_description"],
            "footerDescription": s["footer_description"],
            "footerCopyright": s["footer_copyright"],
        }
        if include_private:
            data["companyEmail"] = s.get("company_email", "contact@dirnex.cd")
        return data

    def ping(self):
        self.init_db()
        with self.connect() as conn:
            conn.execute("SELECT 1").fetchone()
        return True

    def get_public_data(self):
        self.init_db()
        with self.connect() as conn:
            cms_map, cms_schema = self._load_cms_dict(conn)
            custom_blocks = {}
            for pid, items in cms_schema.items():
                customs = [item for item in items if item["key"].startswith("custom_")]
                if customs:
                    custom_blocks[pid] = customs
            services = self._rows(conn, "SELECT * FROM services WHERE active = 1 ORDER BY rowid ASC")
            for item in services:
                item["active"] = True
            actualites = self._rows(conn, "SELECT * FROM actualites WHERE published = 1 ORDER BY rowid DESC")
            for item in actualites:
                item["published"] = True
            testimonials = self._rows(conn, "SELECT * FROM testimonials WHERE published = 1 ORDER BY rowid DESC")
            for item in testimonials:
                item["published"] = True
            team = self._rows(conn, "SELECT * FROM team WHERE status = 'Actif' ORDER BY rowid ASC")
            return {
                "settings": self._load_settings(conn),
                "cms": cms_map,
                "customBlocks": custom_blocks,
                "services": services,
                "realisations": self._rows(conn, "SELECT * FROM realisations ORDER BY rowid DESC"),
                "actualites": actualites,
                "team": team,
                "testimonials": testimonials,
                "gallery": self._rows(conn, "SELECT * FROM gallery ORDER BY rowid ASC"),
            }

    def get_admin_data(self):
        self.init_db()
        with self.connect() as conn:
            cms_map, cms_schema = self._load_cms_dict(conn)
            services = self._rows(conn, "SELECT * FROM services")
            for item in services:
                item["active"] = bool(item["active"])
            actualites = self._rows(conn, "SELECT * FROM actualites")
            for item in actualites:
                item["published"] = bool(item["published"])
            testimonials = self._rows(conn, "SELECT * FROM testimonials")
            for item in testimonials:
                item["published"] = bool(item["published"])
            notifications = self._rows(conn, "SELECT * FROM notifications ORDER BY rowid DESC")
            for item in notifications:
                item["read"] = bool(item["read"])
            users = self._rows(conn, "SELECT id, username, name, role, status FROM users")
            review_codes = self.list_review_codes()
            pages = [
                {
                    "id": p["id"],
                    "title": p["title"],
                    "slug": p["slug"],
                    "status": p["status"],
                    "updatedAt": p["updated_at"],
                }
                for p in self._rows(conn, "SELECT * FROM pages")
            ]
            replies_rows = [self._decrypt_reply_dict(r) for r in self._rows(conn, "SELECT * FROM quote_replies ORDER BY id DESC")]
            replies_by_qid = {}
            for rr in replies_rows:
                replies_by_qid.setdefault(rr["quote_id"], []).append(rr)
            quotes = []
            for q in self._rows(conn, "SELECT * FROM quotes ORDER BY rowid DESC"):
                q = self._decrypt_quote_dict(q)
                q["replies"] = replies_by_qid.get(q["id"], [])
                quotes.append(q)
            return {
                "settings": self._load_settings(conn, include_private=True),
                "cms": cms_map,
                "cmsSchema": cms_schema,
                "pages": pages,
                "services": services,
                "realisations": self._rows(conn, "SELECT * FROM realisations"),
                "actualites": actualites,
                "quotes": quotes,
                "team": self._rows(conn, "SELECT * FROM team"),
                "testimonials": testimonials,
                "users": users,
                "notifications": notifications,
                "gallery": self._rows(conn, "SELECT * FROM gallery"),
                "reviewCodes": review_codes,
                "analytics": self._build_analytics(conn),
                "trash": self._get_trash(conn),
            }

    def record_visit(self, visitor_id, page="/"):
        self.init_db()
        clean_visitor = str(visitor_id or "anon").strip()[:64] or "anon"
        clean_page = str(page or "/").strip()[:120] or "/"
        now_dt = datetime.datetime.now()
        now_ts = int(now_dt.timestamp())
        today_str = now_dt.strftime("%Y-%m-%d")
        with self._lock:
            with self.connect() as conn:
                conn.execute(
                    "INSERT INTO site_visits (visitor_id, page, visited_at, visit_date) VALUES (?, ?, ?, ?)",
                    (clean_visitor, clean_page, now_ts, today_str),
                )
                conn.commit()
                return self._build_analytics(conn)

    def _build_analytics(self, conn):
        now_dt = datetime.datetime.now()
        today_str = now_dt.strftime("%Y-%m-%d")
        month_prefix = now_dt.strftime("%Y-%m")
        year_prefix = now_dt.strftime("%Y")
        ts_30d = int((now_dt - datetime.timedelta(days=30)).timestamp())
        start_7d_str = (now_dt - datetime.timedelta(days=6)).strftime("%Y-%m-%d")

        # 1. Single aggregated query for all summary counters
        summary = conn.execute(
            """
            SELECT
              COUNT(*) AS total_all,
              COUNT(DISTINCT visitor_id) AS uniq_all,
              SUM(CASE WHEN visit_date = ? THEN 1 ELSE 0 END) AS today_total,
              COUNT(DISTINCT CASE WHEN visit_date = ? THEN visitor_id END) AS today_uniq,
              SUM(CASE WHEN visit_date LIKE ? THEN 1 ELSE 0 END) AS month_total,
              COUNT(DISTINCT CASE WHEN visit_date LIKE ? THEN visitor_id END) AS month_uniq,
              SUM(CASE WHEN visited_at >= ? THEN 1 ELSE 0 END) AS days30_total,
              COUNT(DISTINCT CASE WHEN visited_at >= ? THEN visitor_id END) AS days30_uniq,
              SUM(CASE WHEN visit_date LIKE ? THEN 1 ELSE 0 END) AS year_total,
              COUNT(DISTINCT CASE WHEN visit_date LIKE ? THEN visitor_id END) AS year_uniq
            FROM site_visits
            """,
            (
                today_str, today_str,
                f"{month_prefix}%", f"{month_prefix}%",
                ts_30d, ts_30d,
                f"{year_prefix}%", f"{year_prefix}%",
            ),
        ).fetchone()

        total_all = int(summary["total_all"] or 0)
        uniq_all = int(summary["uniq_all"] or 0)
        today_total = int(summary["today_total"] or 0)
        today_uniq = int(summary["today_uniq"] or 0)
        month_total = int(summary["month_total"] or 0)
        month_uniq = int(summary["month_uniq"] or 0)
        days30_total = int(summary["days30_total"] or 0)
        days30_uniq = int(summary["days30_uniq"] or 0)
        year_total = int(summary["year_total"] or 0)
        year_uniq = int(summary["year_uniq"] or 0)

        # 2. 7-day chart in one GROUP BY query
        day_rows = conn.execute(
            "SELECT visit_date, COUNT(*) AS cnt FROM site_visits WHERE visit_date >= ? GROUP BY visit_date",
            (start_7d_str,),
        ).fetchall()
        day_counts = {r["visit_date"]: int(r["cnt"]) for r in day_rows}
        month_labels, month_values = [], []
        for offset in range(6, -1, -1):
            d = now_dt - datetime.timedelta(days=offset)
            d_str = d.strftime("%Y-%m-%d")
            lbl = "Auj." if offset == 0 else f"{d.day} {MONTHS_FR[d.month - 1]}"
            month_labels.append(lbl)
            month_values.append(day_counts.get(d_str, 0))

        # 3. 30-day 5-day-bucket chart in one query
        min_30d_dt = (now_dt - datetime.timedelta(days=29)).replace(hour=0, minute=0, second=0, microsecond=0)
        ts_rows = conn.execute(
            "SELECT visited_at FROM site_visits WHERE visited_at >= ?",
            (int(min_30d_dt.timestamp()),),
        ).fetchall()
        d30_windows = []
        d30_labels = []
        for idx in range(5, -1, -1):
            end_dt = now_dt - datetime.timedelta(days=idx * 5)
            start_dt = end_dt - datetime.timedelta(days=4)
            start_ts = int(start_dt.replace(hour=0, minute=0, second=0, microsecond=0).timestamp())
            end_ts = int(end_dt.replace(hour=23, minute=59, second=59, microsecond=999999).timestamp())
            d30_windows.append((start_ts, end_ts))
            d30_labels.append("Auj." if idx == 0 else f"{end_dt.day} {MONTHS_FR[end_dt.month - 1]}")
        d30_values = [0] * 6
        for r in ts_rows:
            vt = int(r["visited_at"])
            for b_idx, (s_ts, e_ts) in enumerate(d30_windows):
                if s_ts <= vt <= e_ts:
                    d30_values[b_idx] += 1
                    break

        # 4. 12-month chart in one GROUP BY query
        ym_rows = conn.execute(
            "SELECT substr(visit_date, 1, 7) AS ym, COUNT(*) AS cnt FROM site_visits WHERE visit_date LIKE ? GROUP BY ym",
            (f"{year_prefix}%",),
        ).fetchall()
        ym_counts = {r["ym"]: int(r["cnt"]) for r in ym_rows}
        year_labels, year_values = [], []
        for m in range(1, 13):
            m_prefix = f"{year_prefix}-{m:02d}"
            year_labels.append(MONTHS_FR[m - 1].capitalize())
            year_values.append(ym_counts.get(m_prefix, 0))

        return {
            "total": total_all,
            "uniqueTotal": uniq_all,
            "today": today_total,
            "uniqueToday": today_uniq,
            "byPeriod": {
                "month": {"visits": month_total, "unique": month_uniq},
                "days30": {"visits": days30_total, "unique": days30_uniq},
                "year": {"visits": year_total, "unique": year_uniq},
            },
            "charts": {
                "month": {"labels": month_labels, "values": month_values},
                "days30": {"labels": d30_labels, "values": d30_values},
                "year": {"labels": year_labels, "values": year_values},
            },
        }

    def get_analytics(self):
        self.init_db()
        with self.connect() as conn:
            return self._build_analytics(conn)

    def authenticate_user(self, username, password):
        self.init_db()
        clean_user = (username or "").strip()
        if not clean_user or not password:
            return None
        with self.connect() as conn:
            row = conn.execute(
                "SELECT id, username, name, password_hash, role, status FROM users WHERE LOWER(username) = LOWER(?) AND status = 'Actif'",
                (clean_user,),
            ).fetchone()
            if not row or not self.verify_password(password, row["password_hash"]):
                return None
            if self.password_needs_rehash(row["password_hash"]):
                conn.execute("UPDATE users SET password_hash = ? WHERE id = ?", (self.hash_password(password), row["id"]))
                conn.commit()
            return {
                "id": row["id"],
                "username": row["username"],
                "name": row["name"],
                "role": row["role"],
                "status": row["status"],
            }

    def create_session(self, user):
        token = secrets.token_urlsafe(32)
        now = int(time.time())
        expires = now + SESSION_TTL_SECONDS
        with self._lock:
            with self.connect() as conn:
                conn.execute("DELETE FROM sessions WHERE expires_at < ?", (now,))
                conn.execute(
                    "INSERT INTO sessions (token, user_id, username, name, role, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                    (token, user["id"], user["username"], user["name"], user["role"], now, expires),
                )
                conn.commit()
        return token

    def get_session(self, token):
        if not token:
            return None
        self.init_db()
        now = int(time.time())
        with self.connect() as conn:
            row = conn.execute(
                "SELECT token, user_id, username, name, role, expires_at FROM sessions WHERE token = ?",
                (token,),
            ).fetchone()
            if not row:
                return None
            if row["expires_at"] < now:
                with self._lock:
                    conn.execute("DELETE FROM sessions WHERE token = ?", (token,))
                    conn.commit()
                return None
            return {
                "id": row["user_id"],
                "username": row["username"],
                "name": row["name"],
                "role": row["role"],
            }

    def delete_session(self, token):
        if not token:
            return
        with self._lock:
            with self.connect() as conn:
                conn.execute("DELETE FROM sessions WHERE token = ?", (token,))
                conn.commit()

    def login_lock_status(self, username):
        self.init_db()
        key = str(username or "").strip().lower()
        now = int(time.time())
        with self.connect() as conn:
            row = conn.execute("SELECT failed_count, locked_until FROM login_attempts WHERE username = ?", (key,)).fetchone()
        if not row:
            return {"locked": False, "failed_count": 0, "retry_after": 0}
        locked_until = int(row["locked_until"] or 0)
        locked = locked_until > now
        return {"locked": locked, "failed_count": int(row["failed_count"] or 0), "retry_after": max(0, locked_until - now)}

    def record_login_failure(self, username):
        self.init_db()
        key = str(username or "").strip().lower() or "unknown"
        now = int(time.time())
        with self._lock:
            with self.connect() as conn:
                row = conn.execute("SELECT failed_count, locked_until FROM login_attempts WHERE username = ?", (key,)).fetchone()
                failed = int(row["failed_count"] or 0) + 1 if row else 1
                locked_until = int(row["locked_until"] or 0) if row else 0
                if failed >= LOGIN_MAX_FAILURES:
                    locked_until = max(locked_until, now + LOGIN_LOCK_SECONDS)
                conn.execute(
                    "INSERT INTO login_attempts (username, failed_count, locked_until, updated_at) VALUES (?, ?, ?, ?) "
                    "ON CONFLICT(username) DO UPDATE SET failed_count = excluded.failed_count, locked_until = excluded.locked_until, updated_at = excluded.updated_at",
                    (key, failed, locked_until, now),
                )
                conn.commit()
        return self.login_lock_status(key)

    def clear_login_failures(self, username):
        self.init_db()
        key = str(username or "").strip().lower()
        if not key:
            return
        with self._lock:
            with self.connect() as conn:
                conn.execute("DELETE FROM login_attempts WHERE username = ?", (key,))
                conn.commit()

    @staticmethod
    def _norm_review_code(code):
        return "".join(ch for ch in str(code or "").upper() if ch.isalnum() or ch == "-").strip("-")[:48]

    def review_attempt_status(self, code):
        self.init_db()
        key = self._norm_review_code(code)
        now = int(time.time())
        with self.connect() as conn:
            row = conn.execute("SELECT failed_count, locked_until FROM review_attempts WHERE code = ?", (key,)).fetchone()
        if not row:
            return {"locked": False, "failed_count": 0, "retry_after": 0, "attempts_left": 3}
        locked_until = int(row["locked_until"] or 0)
        locked = locked_until > now
        failed = int(row["failed_count"] or 0)
        return {
            "locked": locked,
            "failed_count": failed,
            "retry_after": max(0, locked_until - now),
            "attempts_left": max(0, 3 - failed),
        }

    def record_review_failure(self, code):
        self.init_db()
        key = self._norm_review_code(code) or "unknown"
        now = int(time.time())
        with self._lock:
            with self.connect() as conn:
                row = conn.execute("SELECT failed_count, locked_until FROM review_attempts WHERE code = ?", (key,)).fetchone()
                failed = int(row["failed_count"] or 0) + 1 if row else 1
                locked_until = int(row["locked_until"] or 0) if row else 0
                if failed >= 3:
                    locked_until = max(locked_until, now + LOGIN_LOCK_SECONDS)
                conn.execute(
                    "INSERT INTO review_attempts (code, failed_count, locked_until, updated_at) VALUES (?, ?, ?, ?) "
                    "ON CONFLICT(code) DO UPDATE SET failed_count = excluded.failed_count, locked_until = excluded.locked_until, updated_at = excluded.updated_at",
                    (key, failed, locked_until, now),
                )
                conn.commit()
        return self.review_attempt_status(key)

    def clear_review_attempts(self, code):
        self.init_db()
        key = self._norm_review_code(code)
        if not key:
            return
        with self._lock:
            with self.connect() as conn:
                conn.execute("DELETE FROM review_attempts WHERE code = ?", (key,))
                conn.commit()

    def create_review_code(self, payload):
        self.init_db()
        label = str(payload.get("clientLabel") or payload.get("label") or "").strip()[:120]
        try:
            max_uses = max(1, min(20, int(payload.get("maxUses") or 1)))
        except Exception:
            max_uses = 1
        rid = f"rv-{int(time.time() * 1000)}-{secrets.token_hex(2)}"
        code = self._norm_review_code(payload.get("code")) or f"DIRNEX-{secrets.token_hex(3).upper()}-{secrets.token_hex(2).upper()}"
        now = int(time.time())
        with self._lock:
            with self.connect() as conn:
                for _ in range(5):
                    try:
                        conn.execute(
                            "INSERT INTO review_codes (id, code, client_label, max_uses, uses, status, review_url, qr_svg, created_at, created_ts) VALUES (?, ?, ?, ?, 0, 'Actif', '', '', ?, ?)",
                            (rid, code, label, max_uses, _today_fr(), now),
                        )
                        conn.commit()
                        break
                    except sqlite3.IntegrityError:
                        if _ == 4:
                            raise
                        code = f"DIRNEX-{secrets.token_hex(3).upper()}-{secrets.token_hex(2).upper()}"
                        rid = f"rv-{int(time.time() * 1000)}-{secrets.token_hex(2)}"
        return {"id": rid, "code": code, "clientLabel": label, "maxUses": max_uses}

    def list_review_codes(self):
        self.init_db()
        with self.connect() as conn:
            rows = self._rows(conn, "SELECT * FROM review_codes ORDER BY created_ts DESC")
        for r in rows:
            r["uses"] = int(r.get("uses") or 0)
            r["maxUses"] = int(r.get("max_uses") or 1)
            r["clientLabel"] = r.get("client_label") or ""
            r["reviewUrl"] = r.get("review_url") or ""
            r["qrSvg"] = r.get("qr_svg") or ""
            r["status"] = r.get("status") or "Actif"
        return rows

    def revoke_review_code(self, rid):
        self.init_db()
        with self._lock:
            with self.connect() as conn:
                conn.execute("UPDATE review_codes SET status = 'Révoqué' WHERE id = ?", (rid,))
                conn.commit()

    def validate_review_code(self, code):
        self.init_db()
        key = self._norm_review_code(code)
        status = self.review_attempt_status(key)
        if status["locked"]:
            return {"ok": False, "locked": True, "error": "Trop d'essais. Réessayez plus tard.", "retryAfter": status["retry_after"]}
        with self.connect() as conn:
            row = conn.execute("SELECT * FROM review_codes WHERE code = ?", (key,)).fetchone()
        if not row or row["status"] != "Actif" or int(row["uses"] or 0) >= int(row["max_uses"] or 1):
            fail = self.record_review_failure(key)
            return {
                "ok": False,
                "locked": fail["locked"],
                "error": "Code invalide ou déjà utilisé.",
                "attemptsLeft": fail["attempts_left"],
                "retryAfter": fail["retry_after"],
            }
        self.clear_review_attempts(key)
        return {"ok": True, "code": key, "clientLabel": row["client_label"] or ""}

    def submit_review(self, payload):
        self.init_db()
        check = self.validate_review_code(payload.get("code"))
        if not check.get("ok"):
            return check
        author = str(payload.get("author") or "").strip()
        company = str(payload.get("company") or "").strip()
        quote = str(payload.get("quote") or "").strip()
        if not author or not company or not quote:
            raise ValueError("Nom, projet et avis sont obligatoires.")
        try:
            rating = max(1, min(5, int(payload.get("rating", 5))))
        except Exception:
            rating = 5
        tsid = f"test-{int(time.time() * 1000)}"
        with self._lock:
            with self.connect() as conn:
                conn.execute(
                    "INSERT INTO testimonials (id, author, company, rating, published, quote) VALUES (?, ?, ?, ?, 1, ?)",
                    (tsid, author, company, rating, quote),
                )
                conn.execute("UPDATE review_codes SET uses = uses + 1, status = 'Utilisé' WHERE code = ?", (check["code"],))
                conn.commit()
        return {"ok": True, "id": tsid}

    def set_review_code_presentation(self, rid, review_url, qr_svg):
        with self._lock:
            with self.connect() as conn:
                conn.execute(
                    "UPDATE review_codes SET review_url = ?, qr_svg = ? WHERE id = ?",
                    (str(review_url or ""), str(qr_svg or ""), rid),
                )
                conn.commit()

    def change_own_password(self, user_id, current_password, new_password):
        if not new_password or len(new_password) < 6:
            raise ValueError("Le nouveau mot de passe doit contenir au moins 6 caractères.")
        with self._lock:
            with self.connect() as conn:
                row = conn.execute("SELECT id, password_hash FROM users WHERE id = ?", (user_id,)).fetchone()
                if not row or not self.verify_password(current_password or "", row["password_hash"]):
                    raise ValueError("Mot de passe actuel incorrect.")
                conn.execute(
                    "UPDATE users SET password_hash = ? WHERE id = ?",
                    (self.hash_password(new_password), user_id),
                )
                conn.commit()

    def update_cms_page(self, page_id, updates):
        if not isinstance(updates, dict):
            raise ValueError("Format de mise à jour invalide.")
        with self._lock:
            with self.connect() as conn:
                for block_key, val in updates.items():
                    if val is None:
                        continue
                    conn.execute(
                        "UPDATE cms_blocks SET value = ? WHERE page_id = ? AND block_key = ?",
                        (str(val), page_id, block_key),
                    )
                conn.execute("UPDATE pages SET updated_at = ? WHERE id = ?", (_today_fr(), page_id))
                conn.commit()

    def add_cms_block(self, page_id, payload):
        label = str(payload.get("label", "")).strip()
        field_type = str(payload.get("type", "text")).strip()
        value = str(payload.get("value", "")).strip()
        if not label or not value:
            raise ValueError("Le libellé et le contenu sont obligatoires.")
        if field_type not in {"text", "textarea", "image"}:
            field_type = "text"
        block_key = f"custom_{secrets.token_hex(4)}"
        with self._lock:
            with self.connect() as conn:
                max_order = conn.execute(
                    "SELECT COALESCE(MAX(sort_order), 0) FROM cms_blocks WHERE page_id = ?",
                    (page_id,),
                ).fetchone()[0]
                conn.execute(
                    "INSERT INTO cms_blocks (page_id, block_key, label, field_type, value, sort_order) VALUES (?, ?, ?, ?, ?, ?)",
                    (page_id, block_key, label, field_type, value, int(max_order) + 1),
                )
                conn.execute("UPDATE pages SET updated_at = ? WHERE id = ?", (_today_fr(), page_id))
                conn.commit()
        return block_key

    def delete_cms_block(self, page_id, block_key):
        if not str(block_key).startswith("custom_"):
            raise ValueError("Seuls les blocs ajoutés personnalisés peuvent être supprimés.")
        with self._lock:
            with self.connect() as conn:
                conn.execute("DELETE FROM cms_blocks WHERE page_id = ? AND block_key = ?", (page_id, block_key))
                conn.execute("UPDATE pages SET updated_at = ? WHERE id = ?", (_today_fr(), page_id))
                conn.commit()

    def update_page(self, page_id, payload):
        with self._lock:
            with self.connect() as conn:
                conn.execute(
                    "UPDATE pages SET title = COALESCE(?, title), status = COALESCE(?, status), updated_at = ? WHERE id = ?",
                    (payload.get("title"), payload.get("status"), _today_fr(), page_id),
                )
                conn.commit()

    def update_settings(self, payload):
        if "companyName" in payload and not str(payload["companyName"] or "").strip():
            raise ValueError("Le nom de l'entreprise ne peut pas être vide.")
        with self._lock:
            with self.connect() as conn:
                conn.execute(
                    """UPDATE settings SET
                       company_name = COALESCE(?, company_name),
                       tagline = COALESCE(?, tagline),
                       city = COALESCE(?, city),
                       phone = COALESCE(?, phone),
                       company_email = COALESCE(?, company_email),
                       logo_url = COALESCE(?, logo_url),
                       hero_height = COALESCE(?, hero_height),
                       hero_position = COALESCE(?, hero_position),
                       card_image_height = COALESCE(?, card_image_height),
                       card_image_fit = COALESCE(?, card_image_fit),
                       card_image_position = COALESCE(?, card_image_position),
                       about_image_height = COALESCE(?, about_image_height),
                       seo_title = COALESCE(?, seo_title),
                       seo_description = COALESCE(?, seo_description),
                       footer_description = COALESCE(?, footer_description),
                       footer_copyright = COALESCE(?, footer_copyright)
                       WHERE id = 1""",
                    (
                        payload.get("companyName"),
                        payload.get("tagline"),
                        payload.get("city"),
                        payload.get("phone"),
                        payload.get("companyEmail"),
                        payload.get("logoUrl"),
                        payload.get("heroHeight"),
                        payload.get("heroPosition"),
                        payload.get("cardImageHeight"),
                        payload.get("cardImageFit"),
                        payload.get("cardImagePosition"),
                        payload.get("aboutImageHeight"),
                        payload.get("seoTitle"),
                        payload.get("seoDescription"),
                        payload.get("footerDescription"),
                        payload.get("footerCopyright"),
                    ),
                )
                conn.commit()

    def _next_quote_id(self, conn):
        max_num = 104
        for row in conn.execute("SELECT id FROM quotes").fetchall():
            val = str(row["id"] or "")
            if val.startswith("DEV-") and val[4:].isdigit():
                max_num = max(max_num, int(val[4:]))
        for row in conn.execute("SELECT item_id FROM trash WHERE source_table = 'quotes'").fetchall():
            val = str(row["item_id"] or "")
            if val.startswith("DEV-") and val[4:].isdigit():
                max_num = max(max_num, int(val[4:]))
        return f"DEV-{max_num + 1}"

    def create_quote(self, payload):
        with self._lock:
            with self.connect() as conn:
                qid = self._next_quote_id(conn)
                quote = MessageQuote.from_payload(qid, payload)
                dek = new_dek()
                wrapped_dek = wrap_dek(dek)
                client_plain = quote.client
                service_plain = quote.service
                conn.execute(
                    "INSERT INTO quotes (id, client, contact_ref, service, date, status, budget, message, dek_wrapped) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    (
                        quote.id,
                        encrypt_field(dek, quote.client),
                        encrypt_field(dek, quote.contact_ref),
                        quote.service,
                        quote.date,
                        quote.status,
                        encrypt_field(dek, quote.budget),
                        encrypt_field(dek, quote.message),
                        wrapped_dek,
                    ),
                )
                conn.execute(
                    "INSERT INTO notifications (id, title, detail, time, read) VALUES (?, ?, ?, ?, 0)",
                    (f"notif-{int(time.time() * 1000)}-{secrets.token_hex(2)}", "Nouveau message / devis", f"{client_plain} — {service_plain}", "À l'instant"),
                )
                conn.commit()
                return quote

    def update_quote_status(self, quote_id, status):
        with self._lock:
            with self.connect() as conn:
                conn.execute("UPDATE quotes SET status = ? WHERE id = ?", (status, quote_id))
                conn.commit()

    def add_quote_reply(self, quote_id, from_email, to_email, subject, body, mail_status):
        dek = new_dek()
        with self._lock:
            with self.connect() as conn:
                conn.execute(
                    "INSERT INTO quote_replies (quote_id, from_email, to_email, subject, body, mail_status, sent_at, dek_wrapped) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                    (quote_id, from_email, to_email, encrypt_field(dek, subject), encrypt_field(dek, body), mail_status, _today_fr(), wrap_dek(dek)),
                )
                conn.execute("UPDATE quotes SET status = 'Traité' WHERE id = ?", (quote_id,))
                conn.commit()

    def create_service(self, payload):
        title = str(payload.get("title") or "").strip()
        category = str(payload.get("category") or "").strip()
        description = str(payload.get("description") or "").strip()
        if not title or not category or not description:
            raise ValueError("Le nom, la catégorie et la description du service sont obligatoires.")
        link_url = str(payload.get("linkUrl") or payload.get("link_url") or "").strip()
        if link_url and not (link_url.startswith("http://") or link_url.startswith("https://")):
            raise ValueError("Le lien externe doit commencer par http:// ou https://.")
        points = str(payload.get("points") or "").strip()
        sid = f"srv-{int(time.time() * 1000)}"
        with self._lock:
            with self.connect() as conn:
                conn.execute(
                    "INSERT INTO services (id, title, icon, category, description, image, active, link_url, points) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)",
                    (sid, title, str(payload.get("icon") or "fa-helmet-safety").strip(), category, description, str(payload.get("image") or "assets/images/1.jpg").strip(), link_url, points),
                )
                conn.commit()
        return sid

    def update_service(self, sid, payload):
        link_url = payload.get("linkUrl") if "linkUrl" in payload else payload.get("link_url")
        if link_url is not None:
            link_url = str(link_url).strip()
            if link_url and not (link_url.startswith("http://") or link_url.startswith("https://")):
                raise ValueError("Le lien externe doit commencer par http:// ou https://.")
        points = str(payload["points"]).strip() if "points" in payload and payload["points"] is not None else None
        with self._lock:
            with self.connect() as conn:
                conn.execute(
                    "UPDATE services SET title = COALESCE(?, title), category = COALESCE(?, category), description = COALESCE(?, description), icon = COALESCE(?, icon), image = COALESCE(?, image), link_url = COALESCE(?, link_url), points = COALESCE(?, points) WHERE id = ?",
                    (payload.get("title"), payload.get("category"), payload.get("description"), payload.get("icon"), payload.get("image"), link_url, points, sid),
                )
                conn.commit()

    def create_realisation(self, payload):
        title = str(payload.get("title") or "").strip()
        category = str(payload.get("category") or "").strip()
        location = str(payload.get("location") or "").strip()
        summary = str(payload.get("summary") or "").strip()
        if not title or not category or not location or not summary:
            raise ValueError("Titre, catégorie, lieu et description sont obligatoires.")
        rid = f"real-{int(time.time() * 1000)}"
        with self._lock:
            with self.connect() as conn:
                conn.execute(
                    "INSERT INTO realisations (id, title, category, location, year, image, status, summary) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                    (rid, title, category, location, str(payload.get("year") or "2026").strip(), str(payload.get("image") or "assets/images/6.jpg").strip(), str(payload.get("status") or "Livré").strip(), summary),
                )
                conn.commit()
        return rid

    def update_realisation(self, rid, payload):
        with self._lock:
            with self.connect() as conn:
                conn.execute(
                    "UPDATE realisations SET title = COALESCE(?, title), category = COALESCE(?, category), location = COALESCE(?, location), year = COALESCE(?, year), image = COALESCE(?, image), status = COALESCE(?, status), summary = COALESCE(?, summary) WHERE id = ?",
                    (payload.get("title"), payload.get("category"), payload.get("location"), payload.get("year"), payload.get("image"), payload.get("status"), payload.get("summary"), rid),
                )
                conn.commit()

    def create_actualite(self, payload):
        title = str(payload.get("title") or "").strip()
        category = str(payload.get("category") or "").strip()
        summary = str(payload.get("summary") or "").strip()
        if not title or not category or not summary:
            raise ValueError("Titre, catégorie et résumé sont obligatoires.")
        nid = f"news-{int(time.time() * 1000)}"
        with self._lock:
            with self.connect() as conn:
                conn.execute(
                    "INSERT INTO actualites (id, title, category, date, image, published, summary) VALUES (?, ?, ?, ?, ?, 1, ?)",
                    (nid, title, category, _today_fr(), str(payload.get("image") or "assets/images/1.jpg").strip(), summary),
                )
                conn.commit()
        return nid

    def update_actualite(self, nid, payload):
        with self._lock:
            with self.connect() as conn:
                conn.execute(
                    "UPDATE actualites SET title = COALESCE(?, title), category = COALESCE(?, category), image = COALESCE(?, image), summary = COALESCE(?, summary) WHERE id = ?",
                    (payload.get("title"), payload.get("category"), payload.get("image"), payload.get("summary"), nid),
                )
                conn.commit()

    def create_team_member(self, payload):
        name = str(payload.get("name") or "").strip()
        role = str(payload.get("role") or "").strip()
        specialty = str(payload.get("specialty") or "").strip()
        image = str(payload.get("image") or "").strip()
        if not name or not role or not specialty:
            raise ValueError("Nom, poste et spécialité sont obligatoires.")
        tid = f"tm-{int(time.time() * 1000)}"
        with self._lock:
            with self.connect() as conn:
                conn.execute(
                    "INSERT INTO team (id, name, role, specialty, image, status) VALUES (?, ?, ?, ?, ?, 'Actif')",
                    (tid, name, role, specialty, image),
                )
                conn.commit()
        return tid

    def update_team_member(self, tid, payload):
        image = str(payload["image"]).strip() if "image" in payload and payload["image"] is not None else None
        with self._lock:
            with self.connect() as conn:
                conn.execute(
                    "UPDATE team SET name = COALESCE(?, name), role = COALESCE(?, role), specialty = COALESCE(?, specialty), image = COALESCE(?, image), status = COALESCE(?, status) WHERE id = ?",
                    (payload.get("name"), payload.get("role"), payload.get("specialty"), image, payload.get("status"), tid),
                )
                conn.commit()

    def create_testimonial(self, payload):
        author = str(payload.get("author") or "").strip()
        company = str(payload.get("company") or "").strip()
        quote = str(payload.get("quote") or "").strip()
        if not author or not company or not quote:
            raise ValueError("Client, projet et témoignage sont obligatoires.")
        tsid = f"test-{int(time.time() * 1000)}"
        rating = max(1, min(5, int(payload.get("rating", 5))))
        with self._lock:
            with self.connect() as conn:
                conn.execute(
                    "INSERT INTO testimonials (id, author, company, rating, published, quote) VALUES (?, ?, ?, ?, 1, ?)",
                    (tsid, author, company, rating, quote),
                )
                conn.commit()
        return tsid

    def update_testimonial(self, tsid, payload):
        with self._lock:
            with self.connect() as conn:
                conn.execute(
                    "UPDATE testimonials SET author = COALESCE(?, author), company = COALESCE(?, company), rating = COALESCE(?, rating), quote = COALESCE(?, quote) WHERE id = ?",
                    (payload.get("author"), payload.get("company"), payload.get("rating"), payload.get("quote"), tsid),
                )
                conn.commit()

    def create_user(self, payload):
        uid = f"usr-{int(time.time() * 1000)}"
        username = (payload.get("username") or "").strip()
        name = (payload.get("name") or "").strip()
        raw_pw = payload.get("password") or "Dirnex2026!"
        role = payload.get("role") or "Éditeur CMS"
        if not username or not name:
            raise ValueError("L'identifiant et le nom complet sont obligatoires.")
        with self._lock:
            with self.connect() as conn:
                conn.execute(
                    "INSERT INTO users (id, username, name, password_hash, role, status) VALUES (?, ?, ?, ?, ?, 'Actif')",
                    (uid, username, name, self.hash_password(raw_pw), role),
                )
                conn.commit()
        return uid

    def update_user(self, uid, payload):
        with self._lock:
            with self.connect() as conn:
                conn.execute(
                    "UPDATE users SET name = COALESCE(?, name), role = COALESCE(?, role), status = COALESCE(?, status) WHERE id = ?",
                    (payload.get("name"), payload.get("role"), payload.get("status"), uid),
                )
                if payload.get("password"):
                    conn.execute("UPDATE users SET password_hash = ? WHERE id = ?", (self.hash_password(payload["password"]), uid))
                conn.commit()

    def toggle_column(self, table, row_id):
        if table not in self.ALLOWED_TOGGLES:
            raise ValueError("Table invalide")
        col = self.ALLOWED_TOGGLES[table]
        with self._lock:
            with self.connect() as conn:
                conn.execute(f"UPDATE {table} SET {col} = CASE WHEN {col} = 1 THEN 0 ELSE 1 END WHERE id = ?", (row_id,))
                conn.commit()

    def _get_trash(self, conn):
        rows = self._rows(conn, "SELECT id, source_table, item_id, title, subtitle, deleted_at, deleted_ts FROM trash ORDER BY id DESC")
        for r in rows:
            meta = self.TRASH_TABLES.get(r["source_table"])
            r["typeLabel"] = meta[0] if meta else r["source_table"]
        return rows

    def _decrypt_quote_dict(self, row):
        data = dict(row)
        wrapped = data.get("dek_wrapped")
        data.pop("dek_wrapped", None)
        if not wrapped or not str(wrapped).startswith("dek:v1."):
            return data
        try:
            dek = unwrap_dek(wrapped)
            for field in ("client", "contact_ref", "budget", "message"):
                if is_encrypted_value(data.get(field)):
                    data[field] = decrypt_field(dek, data[field])
        except Exception:
            for field in ("client", "contact_ref", "budget", "message"):
                if is_encrypted_value(data.get(field)):
                    data[field] = "[chiffré]"
        return data

    def _decrypt_reply_dict(self, row):
        data = dict(row)
        wrapped = data.get("dek_wrapped")
        data.pop("dek_wrapped", None)
        if not wrapped or not str(wrapped).startswith("dek:v1."):
            return data
        try:
            dek = unwrap_dek(wrapped)
            for field in ("subject", "body"):
                if is_encrypted_value(data.get(field)):
                    data[field] = decrypt_field(dek, data[field])
        except Exception:
            for field in ("subject", "body"):
                if is_encrypted_value(data.get(field)):
                    data[field] = "[chiffré]"
        return data

    def delete_row(self, table, row_id):
        if table not in self.ALLOWED_DELETES:
            raise ValueError("Table invalide")
        with self._lock:
            with self.connect() as conn:
                if table == "users" and conn.execute("SELECT COUNT(*) FROM users").fetchone()[0] <= 1:
                    raise ValueError("Au moins un administrateur doit rester actif")
                if table in self.TRASH_TABLES:
                    row = conn.execute(f"SELECT * FROM {table} WHERE id = ?", (row_id,)).fetchone()
                    if row:
                        row_dict = dict(row)
                        _, title_col, sub_col = self.TRASH_TABLES[table]
                        title_val = str(row_dict.get(title_col) or row_id)
                        sub_val = str(row_dict.get(sub_col) or "")
                        conn.execute(
                            "INSERT INTO trash (source_table, item_id, title, subtitle, payload_json, deleted_at, deleted_ts) VALUES (?, ?, ?, ?, ?, ?, ?)",
                            (table, str(row_id), title_val, sub_val, json.dumps(row_dict, ensure_ascii=False), _today_fr(), int(time.time())),
                        )
                conn.execute(f"DELETE FROM {table} WHERE id = ?", (row_id,))
                conn.commit()

    def restore_from_trash(self, trash_id):
        with self._lock:
            with self.connect() as conn:
                row = conn.execute("SELECT * FROM trash WHERE id = ?", (int(trash_id),)).fetchone()
                if not row:
                    raise ValueError("Élément introuvable dans la corbeille.")
                table = row["source_table"]
                if table not in self.TRASH_TABLES:
                    raise ValueError("Table cible invalide.")
                payload = json.loads(row["payload_json"])
                cols = list(payload.keys())
                placeholders = ", ".join(["?"] * len(cols))
                col_list = ", ".join(cols)
                conn.execute(
                    f"INSERT OR REPLACE INTO {table} ({col_list}) VALUES ({placeholders})",
                    [payload[c] for c in cols],
                )
                conn.execute("DELETE FROM trash WHERE id = ?", (int(trash_id),))
                conn.commit()

    def purge_trash_item(self, trash_id):
        with self._lock:
            with self.connect() as conn:
                row = conn.execute("SELECT source_table, item_id FROM trash WHERE id = ?", (int(trash_id),)).fetchone()
                if row and row["source_table"] == "quotes":
                    conn.execute("DELETE FROM quote_replies WHERE quote_id = ?", (row["item_id"],))
                conn.execute("DELETE FROM trash WHERE id = ?", (int(trash_id),))
                conn.commit()

    def empty_trash(self):
        with self._lock:
            with self.connect() as conn:
                for row in conn.execute("SELECT item_id FROM trash WHERE source_table = 'quotes'").fetchall():
                    conn.execute("DELETE FROM quote_replies WHERE quote_id = ?", (row["item_id"],))
                conn.execute("DELETE FROM trash")
                conn.commit()

    def mark_all_notifications_read(self):
        with self._lock:
            with self.connect() as conn:
                conn.execute("UPDATE notifications SET read = 1")
                conn.commit()

    def add_gallery_item(self, file_or_url, label):
        img = MediaImage(file=(file_or_url or "").strip(), label=(label or "").strip() or "Photographie DIRNEX")
        img.validate()
        with self._lock:
            with self.connect() as conn:
                conn.execute("INSERT OR REPLACE INTO gallery (file, label) VALUES (?, ?)", (img.file, img.label))
                conn.commit()
        return img

    def delete_gallery_item(self, file_or_url):
        with self._lock:
            with self.connect() as conn:
                conn.execute("DELETE FROM gallery WHERE file = ?", (file_or_url,))
                conn.commit()


# Singleton instance & module-level bindings
_db = DirnexDatabase()
init_db = _db.init_db
ping = _db.ping
get_public_data = _db.get_public_data
get_admin_data = _db.get_admin_data
authenticate_user = _db.authenticate_user
create_session = _db.create_session
get_session = _db.get_session
delete_session = _db.delete_session
login_lock_status = _db.login_lock_status
record_login_failure = _db.record_login_failure
clear_login_failures = _db.clear_login_failures
change_own_password = _db.change_own_password
create_review_code = _db.create_review_code
list_review_codes = _db.list_review_codes
revoke_review_code = _db.revoke_review_code
validate_review_code = _db.validate_review_code
submit_review = _db.submit_review
set_review_code_presentation = _db.set_review_code_presentation
update_cms_page = _db.update_cms_page
add_cms_block = _db.add_cms_block
delete_cms_block = _db.delete_cms_block
update_page = _db.update_page
update_settings = _db.update_settings
create_quote = _db.create_quote
update_quote_status = _db.update_quote_status
add_quote_reply = _db.add_quote_reply
create_service = _db.create_service
update_service = _db.update_service
create_realisation = _db.create_realisation
update_realisation = _db.update_realisation
create_actualite = _db.create_actualite
update_actualite = _db.update_actualite
create_team_member = _db.create_team_member
update_team_member = _db.update_team_member
create_testimonial = _db.create_testimonial
update_testimonial = _db.update_testimonial
create_user = _db.create_user
update_user = _db.update_user
toggle_column = _db.toggle_column
delete_row = _db.delete_row
mark_all_notifications_read = _db.mark_all_notifications_read
add_gallery_item = _db.add_gallery_item
delete_gallery_item = _db.delete_gallery_item
record_visit = _db.record_visit
get_analytics = _db.get_analytics
restore_from_trash = _db.restore_from_trash
purge_trash_item = _db.purge_trash_item
empty_trash = _db.empty_trash

if __name__ == "__main__":
    init_db(force_seed=True)
    print(f"Database initialized at {DB_PATH}")
