"""DIRNEX Backend HTTP & REST API server (100% Python, server-side state, SMTP & uploads)."""

import base64
import gzip
from http.cookies import SimpleCookie
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
import re
import secrets
import sys
import threading
import time
from urllib.parse import unquote, urlparse

BACKEND_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.dirname(BACKEND_DIR)
FRONTEND_DIR = os.path.join(ROOT_DIR, "frontend")
DEFAULT_UPLOADS_DIR = os.path.join(FRONTEND_DIR, "assets", "images", "uploads")
UPLOADS_DIR = os.path.abspath(os.environ.get("DIRNEX_UPLOAD_DIR") or DEFAULT_UPLOADS_DIR)
UPLOADS_PREFIX = "/assets/images/uploads/"
SITE_URL = (os.environ.get("SITE_URL") or os.environ.get("PUBLIC_SITE_URL") or "https://dirnex.co").rstrip("/")
sys.path.insert(0, ROOT_DIR)
sys.path.insert(0, BACKEND_DIR)

from database import db
import mailer

SESSION_COOKIE = "dirnex_session"
MAX_BODY_BYTES = 10 * 1024 * 1024  # 10 MB
ALLOWED_IMAGE_EXT = {".jpg", ".jpeg", ".png", ".webp", ".gif"}
COMPRESSIBLE_EXT = {".html", ".css", ".js", ".json", ".svg", ".webmanifest", ".xml", ".txt"}
IMAGE_CACHE_EXT = {".jpg", ".jpeg", ".png", ".webp", ".gif", ".ico", ".svg"}
ASSET_CACHE_EXT = {".css", ".js", ".webmanifest"}

_RATE_BUCKETS = {}
_RATE_LOCK = threading.Lock()
RATE_LIMITS = {
    "/api/login": (10, 60),
    "/api/quotes": (8, 60),
    "/api/visit": (30, 60),
    "/api/review/validate": (12, 60),
    "/api/review/submit": (6, 60),
}


class FastThreadingHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True


class DirnexHandler(SimpleHTTPRequestHandler):
    """Serves static frontend assets (cached & gzipped) and SQLite-backed /api/* endpoints."""

    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".html": "text/html; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".js": "application/javascript; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".svg": "image/svg+xml; charset=utf-8",
        ".xml": "application/xml; charset=utf-8",
        ".txt": "text/plain; charset=utf-8",
        ".webmanifest": "application/manifest+json; charset=utf-8",
    }

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=FRONTEND_DIR, **kwargs)

    def log_message(self, format, *args):
        return

    def _accepts_gzip(self):
        return "gzip" in (self.headers.get("Accept-Encoding") or "").lower()

    def _send_cors_headers(self):
        cors_cfg = (os.environ.get("CORS_ORIGINS") or "*").strip()
        req_origin = (self.headers.get("Origin") or "").strip()
        if cors_cfg == "*":
            if req_origin:
                self.send_header("Access-Control-Allow-Origin", req_origin)
                self.send_header("Vary", "Origin")
            else:
                self.send_header("Access-Control-Allow-Origin", "*")
        else:
            allowed = [o.strip() for o in cors_cfg.split(",") if o.strip()]
            if req_origin and req_origin in allowed:
                self.send_header("Access-Control-Allow-Origin", req_origin)
                self.send_header("Access-Control-Allow-Credentials", "true")
                self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Session-Token")
        self.send_header("Access-Control-Max-Age", "86400")

    def do_OPTIONS(self):
        self.send_response(204)
        self._send_cors_headers()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def _send_json(self, status, payload, extra_headers=None):
        raw_body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        use_gzip = len(raw_body) >= 512 and self._accepts_gzip()
        body = gzip.compress(raw_body, compresslevel=6) if use_gzip else raw_body
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        if use_gzip:
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Vary", "Accept-Encoding")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self._send_cors_headers()
        if extra_headers:
            for k, v in extra_headers:
                self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError as exc:
            raise ValueError("En-tête Content-Length invalide.") from exc
        if length <= 0:
            return {}
        if length > MAX_BODY_BYTES:
            raise ValueError("Requête trop volumineuse (max 10 Mo).")
        raw = self.rfile.read(length).decode("utf-8")
        try:
            return json.loads(raw) if raw else {}
        except json.JSONDecodeError as exc:
            raise ValueError("Corps JSON invalide.") from exc

    def list_directory(self, path):
        self.send_error(403, "Directory listing forbidden")
        return None

    def _serve_static(self):
        req_path = urlparse(self.path).path

        # Hide /frontend/ from the browser address bar if accessed directly
        if req_path == "/frontend" or req_path == "/frontend/" or req_path == "/frontend/index.html":
            self.send_response(301)
            self.send_header("Location", "/")
            self.end_headers()
            return
        if req_path.startswith("/frontend/"):
            clean_target = req_path[len("/frontend"):]
            if clean_target.endswith(".html"):
                clean_target = clean_target[:-5] or "/"
            self.send_response(301)
            self.send_header("Location", clean_target)
            self.end_headers()
            return

        if req_path == "/":
            self.path = "/index.html"
            req_path = "/index.html"

        fs_path = self.translate_path(req_path)
        if UPLOADS_DIR != os.path.abspath(DEFAULT_UPLOADS_DIR) and req_path.startswith(UPLOADS_PREFIX):
            rel = unquote(req_path[len(UPLOADS_PREFIX):])
            fs_path = os.path.normpath(os.path.join(UPLOADS_DIR, rel))
            root = os.path.abspath(UPLOADS_DIR)
            try:
                if os.path.commonpath([root, os.path.abspath(fs_path)]) != root:
                    return self.send_error(404, "File not found")
            except ValueError:
                return self.send_error(404, "File not found")
        if not os.path.isfile(fs_path) and not os.path.isdir(fs_path) and "." not in os.path.basename(req_path):
            clean_html = req_path.rstrip("/") + ".html"
            candidate_html = self.translate_path(clean_html)
            if os.path.isfile(candidate_html):
                fs_path = candidate_html
        if os.path.isdir(fs_path):
            index_candidate = os.path.join(fs_path, "index.html")
            if os.path.isfile(index_candidate):
                fs_path = index_candidate
            else:
                return self.send_error(403, "Directory listing forbidden")

        if not os.path.isfile(fs_path):
            return self.send_error(404, "File not found")

        _, ext = os.path.splitext(fs_path)
        ext_lower = ext.lower()
        ctype = self.guess_type(fs_path)

        if ext_lower in IMAGE_CACHE_EXT:
            cache_hdr = "public, max-age=86400"
        elif ext_lower in ASSET_CACHE_EXT:
            cache_hdr = "public, max-age=3600"
        else:
            cache_hdr = "no-cache"

        stat_res = os.stat(fs_path)
        etag = f'"{stat_res.st_mtime_ns:x}-{stat_res.st_size:x}"'
        if self.headers.get("If-None-Match") == etag:
            self.send_response(304)
            self.send_header("ETag", etag)
            self.send_header("Cache-Control", cache_hdr)
            self._send_cors_headers()
            self.end_headers()
            return

        with open(fs_path, "rb") as f:
            raw_bytes = f.read()

        use_gzip = ext_lower in COMPRESSIBLE_EXT and len(raw_bytes) >= 512 and self._accepts_gzip()
        payload = gzip.compress(raw_bytes, compresslevel=6) if use_gzip else raw_bytes

        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", cache_hdr)
        self.send_header("ETag", etag)
        self._send_cors_headers()
        if use_gzip:
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Vary", "Accept-Encoding")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def _get_session_token(self):
        header_tok = self.headers.get("X-Session-Token")
        if header_tok:
            return header_tok.strip()
        raw_cookie = self.headers.get("Cookie", "")
        if not raw_cookie:
            return None
        cookie = SimpleCookie()
        cookie.load(raw_cookie)
        morsel = cookie.get(SESSION_COOKIE)
        return morsel.value if morsel else None

    def _require_admin(self):
        session = db.get_session(self._get_session_token())
        if not session:
            self._send_json(401, {"error": "Session expirée ou non authentifiée."})
            return None
        return session

    def _require_role(self, session, roles):
        if session and session.get("role") in roles:
            return True
        self._send_json(403, {"error": "Droits insuffisants pour cette action."})
        return False

    def _client_ip(self):
        forwarded = (self.headers.get("X-Forwarded-For") or "").split(",")[0].strip()
        return forwarded or (self.client_address[0] if self.client_address else "unknown")

    def _rate_limit(self, bucket, limit, window):
        now = time.time()
        key = f"{bucket}:{self._client_ip()}"
        with _RATE_LOCK:
            hits = [ts for ts in _RATE_BUCKETS.get(key, []) if now - ts < window]
            if len(hits) >= limit:
                _RATE_BUCKETS[key] = hits
                retry_after = int(window - (now - hits[0])) + 1
                return False, retry_after
            hits.append(now)
            _RATE_BUCKETS[key] = hits
            return True, 0

    def _check_public_rate_limit(self, path):
        rule = RATE_LIMITS.get(path)
        if not rule:
            return True
        ok, retry_after = self._rate_limit(path, rule[0], rule[1])
        if not ok:
            self._send_json(429, {"error": "Trop de requêtes. Réessayez plus tard.", "retryAfter": retry_after})
        return ok

    def _save_uploaded_image(self, filename, data_url):
        os.makedirs(UPLOADS_DIR, exist_ok=True)
        match = re.match(r"^data:image/(jpeg|jpg|png|webp|gif);base64,(.+)$", data_url or "", re.IGNORECASE | re.DOTALL)
        if not match:
            raise ValueError("Format d'image invalide (JPEG, PNG, WEBP ou GIF requis).")
        ext_map = {"jpeg": ".jpg", "jpg": ".jpg", "png": ".png", "webp": ".webp", "gif": ".gif"}
        ext = ext_map.get(match.group(1).lower(), ".jpg")
        base_name = re.sub(r"[^a-zA-Z0-9_-]", "-", os.path.splitext(filename or "image")[0]).strip("-") or "photo"
        safe_name = f"{base_name[:32]}-{secrets.token_hex(4)}{ext}"
        raw_bytes = base64.b64decode(match.group(2))
        if len(raw_bytes) > 8 * 1024 * 1024:
            raise ValueError("L'image dépasse 8 Mo.")
        dest = os.path.join(UPLOADS_DIR, safe_name)
        with open(dest, "wb") as f:
            f.write(raw_bytes)
        return f"assets/images/uploads/{safe_name}"

    @staticmethod
    def _review_url(code):
        return f"{SITE_URL}/review.html?code={code}"

    @staticmethod
    def _qr_svg(text):
        try:
            import segno
        except Exception:
            vendor_dir = os.path.join(BACKEND_DIR, "vendor")
            if os.path.isdir(vendor_dir) and vendor_dir not in sys.path:
                sys.path.insert(0, vendor_dir)
            try:
                import segno
            except Exception:
                return ""
        try:
            qr = segno.make(text, error="m")
            return qr.svg_inline(scale=4, border=2, dark="#0f172a", light="#ffffff")
        except Exception:
            try:
                qr = segno.make(text, error="m")
                return qr.svg_inline(scale=4, border=2)
            except Exception:
                return ""

    def _cookie_flags(self):
        proto = (self.headers.get("X-Forwarded-Proto") or "").split(",")[0].strip().lower()
        is_https = proto == "https"
        if is_https and self.headers.get("Origin"):
            return "; HttpOnly; Path=/; SameSite=None; Secure"
        return "; HttpOnly; Path=/; SameSite=Lax" + ("; Secure" if is_https else "")

    def do_GET(self):
        path = urlparse(self.path).path
        try:
            if path == "/api/health":
                db.ping()
                return self._send_json(200, {"status": "ok", "database": "sqlite", "engine": "python"})
            if path == "/api/bootstrap":
                return self._send_json(200, db.get_public_data())
            if path == "/api/me":
                session = db.get_session(self._get_session_token())
                if not session:
                    return self._send_json(401, {"authenticated": False})
                return self._send_json(200, {"authenticated": True, "user": session})
            if path == "/api/admin/bootstrap":
                if not self._require_admin():
                    return
                return self._send_json(200, db.get_admin_data())
            if path.startswith("/api/"):
                return self._send_json(404, {"error": "Route API inconnue"})
            return self._serve_static()
        except Exception as exc:
            return self._send_json(500, {"error": f"Erreur serveur : {exc}"})

    def do_POST(self):
        path = urlparse(self.path).path
        try:
            data = self._read_json()
            if not self._check_public_rate_limit(path):
                return
            if path == "/api/login":
                username = str(data.get("username", "") or "")
                lock_status = db.login_lock_status(username)
                if lock_status["locked"]:
                    return self._send_json(429, {"error": "Compte temporairement bloqué après trop d'essais.", "retryAfter": lock_status["retry_after"]})
                user = db.authenticate_user(username, data.get("password", ""))
                if not user:
                    status = db.record_login_failure(username)
                    if status["locked"]:
                        return self._send_json(429, {"error": "Compte bloqué 1 heure après 5 échecs.", "retryAfter": status["retry_after"]})
                    return self._send_json(401, {"error": "Identifiant ou mot de passe invalide."})
                db.clear_login_failures(username)
                token = db.create_session(user)
                cookie_hdr = f"{SESSION_COOKIE}={token}{self._cookie_flags()}"
                return self._send_json(200, {"user": user, "token": token}, extra_headers=[("Set-Cookie", cookie_hdr)])

            if path == "/api/logout":
                db.delete_session(self._get_session_token())
                cookie_hdr = f"{SESSION_COOKIE}=; Max-Age=0{self._cookie_flags()}"
                return self._send_json(200, {"ok": True}, extra_headers=[("Set-Cookie", cookie_hdr)])

            if path == "/api/quotes":
                quote = db.create_quote(data)
                mail_status, mail_detail = mailer.DirnexMailer().send_quote_notification(quote)
                return self._send_json(201, {"id": quote.id, "ok": True, "mailStatus": mail_status, "mailDetail": mail_detail})

            if path == "/api/visit":
                analytics = db.record_visit(data.get("visitorId", ""), data.get("page", "/"))
                return self._send_json(201, {"ok": True, "total": analytics["total"], "today": analytics["today"]})

            if path == "/api/review/validate":
                result = db.validate_review_code(data.get("code"))
                status = 200 if result.get("ok") else (429 if result.get("locked") else 400)
                return self._send_json(status, result)

            if path == "/api/review/submit":
                result = db.submit_review(data)
                if result.get("ok"):
                    return self._send_json(201, result)
                status = 429 if result.get("locked") else 400
                return self._send_json(status, result)

            # All other POST routes require an active admin session
            admin_session = self._require_admin()
            if not admin_session:
                return

            if path == "/api/gallery":
                label = (data.get("label") or "").strip() or "Photographie DIRNEX"
                if data.get("dataUrl"):
                    added_file = self._save_uploaded_image(data.get("filename", "photo.jpg"), data["dataUrl"])
                    db.add_gallery_item(added_file, label)
                elif data.get("url"):
                    added_file = data["url"].strip()
                    if not (added_file.startswith("http://") or added_file.startswith("https://") or added_file.startswith("assets/")):
                        raise ValueError("L'URL doit commencer par http://, https:// ou assets/.")
                    db.add_gallery_item(added_file, label)
                else:
                    raise ValueError("Fournissez une URL d'image ou un fichier à importer.")
                return self._send_json(201, {"added": {"file": added_file, "label": label}, "data": db.get_admin_data()})

            if path == "/api/review-codes":
                item = db.create_review_code(data)
                review_url = self._review_url(item["code"])
                qr_svg = self._qr_svg(review_url)
                db.set_review_code_presentation(item["id"], review_url, qr_svg)
                item["reviewUrl"] = review_url
                item["qrSvg"] = qr_svg
                return self._send_json(201, {"item": item, "data": db.get_admin_data()})

            creators = {
                "/api/services": db.create_service,
                "/api/realisations": db.create_realisation,
                "/api/actualites": db.create_actualite,
                "/api/team": db.create_team_member,
                "/api/testimonials": db.create_testimonial,
                "/api/users": db.create_user,
            }
            if path in creators:
                if path == "/api/users" and not self._require_role(admin_session, {"Administrateur"}):
                    return
                new_id = creators[path](data)
                return self._send_json(201, {"id": new_id, "data": db.get_admin_data()})

            if path == "/api/reset":
                if not self._require_role(admin_session, {"Administrateur"}):
                    return
                db.init_db(force_seed=True)
                return self._send_json(200, {"data": db.get_admin_data()})

            parts = [unquote(p) for p in path.strip("/").split("/")]
            if len(parts) == 4 and parts[0] == "api" and parts[1] == "quotes" and parts[3] == "reply":
                quote_id = parts[2]
                admin_data = db.get_admin_data()
                default_from = admin_data["settings"].get("companyEmail", "contact@dirnex.cd")
                from_email = (data.get("fromEmail") or default_from).strip()
                to_email = (data.get("toEmail") or "").strip()
                subject = (data.get("subject") or "Réponse DIRNEX").strip()
                body = (data.get("body") or "").strip()
                if not to_email or not body:
                    raise ValueError("L'adresse e-mail du destinataire et le message sont obligatoires.")
                mail_status, mail_detail = mailer.DirnexMailer().send_reply_email(from_email, to_email, subject, body)
                db.add_quote_reply(quote_id, from_email, to_email, subject, body, mail_status)
                return self._send_json(200, {
                    "ok": True,
                    "mailStatus": mail_status,
                    "mailDetail": mail_detail,
                    "data": db.get_admin_data(),
                })
            if len(parts) == 3 and parts[0] == "api" and parts[1] == "cms":
                key = db.add_cms_block(parts[2], data)
                return self._send_json(201, {"key": key, "data": db.get_admin_data()})
            if len(parts) == 4 and parts[0] == "api" and parts[1] == "trash" and parts[3] == "restore":
                db.restore_from_trash(parts[2])
                return self._send_json(200, {"data": db.get_admin_data()})
            return self._send_json(404, {"error": "Route API inconnue"})
        except ValueError as exc:
            return self._send_json(400, {"error": str(exc)})
        except Exception as exc:
            return self._send_json(400, {"error": str(exc)})

    def do_PUT(self):
        admin_session = self._require_admin()
        if not admin_session:
            return
        path = urlparse(self.path).path
        parts = [unquote(p) for p in path.strip("/").split("/")]
        try:
            data = self._read_json()
            if len(parts) == 3 and parts[0] == "api" and parts[1] == "cms":
                db.update_cms_page(parts[2], data)
                return self._send_json(200, {"data": db.get_admin_data()})

            if len(parts) == 3 and parts[0] == "api" and parts[1] == "pages":
                db.update_page(parts[2], data)
                return self._send_json(200, {"data": db.get_admin_data()})

            if path == "/api/settings":
                if not self._require_role(admin_session, {"Administrateur"}):
                    return
                db.update_settings(data)
                return self._send_json(200, {"data": db.get_admin_data()})

            if path == "/api/me/password":
                session = db.get_session(self._get_session_token())
                db.change_own_password(session["id"], data.get("currentPassword", ""), data.get("newPassword", ""))
                return self._send_json(200, {"ok": True})

            updaters = {
                "services": db.update_service,
                "realisations": db.update_realisation,
                "actualites": db.update_actualite,
                "team": db.update_team_member,
                "testimonials": db.update_testimonial,
                "users": db.update_user,
            }
            if len(parts) == 3 and parts[0] == "api" and parts[1] in updaters:
                if parts[1] == "users" and not self._require_role(admin_session, {"Administrateur"}):
                    return
                updaters[parts[1]](parts[2], data)
                return self._send_json(200, {"data": db.get_admin_data()})

            return self._send_json(404, {"error": "Route API inconnue"})
        except Exception as exc:
            return self._send_json(400, {"error": str(exc)})

    def do_PATCH(self):
        admin_session = self._require_admin()
        if not admin_session:
            return
        path = urlparse(self.path).path
        parts = [unquote(p) for p in path.strip("/").split("/")]
        try:
            data = self._read_json()
            if path == "/api/notifications/read-all":
                db.mark_all_notifications_read()
                return self._send_json(200, {"data": db.get_admin_data()})
            if len(parts) == 3 and parts[0] == "api" and parts[1] == "quotes":
                db.update_quote_status(parts[2], data.get("status", "Nouveau"))
                return self._send_json(200, {"data": db.get_admin_data()})
            if len(parts) == 4 and parts[0] == "api" and parts[3] == "toggle":
                db.toggle_column(parts[1], parts[2])
                return self._send_json(200, {"data": db.get_admin_data()})
            return self._send_json(404, {"error": "Route API inconnue"})
        except Exception as exc:
            return self._send_json(400, {"error": str(exc)})

    def do_DELETE(self):
        admin_session = self._require_admin()
        if not admin_session:
            return
        path = urlparse(self.path).path
        parts = [unquote(p) for p in path.strip("/").split("/")]
        try:
            if path == "/api/gallery":
                data = self._read_json()
                db.delete_gallery_item(data.get("file", ""))
                return self._send_json(200, {"data": db.get_admin_data()})
            if path == "/api/trash":
                if not self._require_role(admin_session, {"Administrateur"}):
                    return
                db.empty_trash()
                return self._send_json(200, {"data": db.get_admin_data()})
            if len(parts) == 3 and parts[0] == "api" and parts[1] == "trash":
                if not self._require_role(admin_session, {"Administrateur"}):
                    return
                db.purge_trash_item(parts[2])
                return self._send_json(200, {"data": db.get_admin_data()})
            if len(parts) == 4 and parts[0] == "api" and parts[1] == "cms":
                db.delete_cms_block(parts[2], parts[3])
                return self._send_json(200, {"data": db.get_admin_data()})
            if len(parts) == 3 and parts[0] == "api" and parts[1] == "review-codes":
                db.revoke_review_code(parts[2])
                return self._send_json(200, {"data": db.get_admin_data()})
            if len(parts) == 3 and parts[0] == "api":
                if parts[1] == "users" and not self._require_role(admin_session, {"Administrateur"}):
                    return
                db.delete_row(parts[1], parts[2])
                return self._send_json(200, {"data": db.get_admin_data()})
            return self._send_json(404, {"error": "Route API inconnue"})
        except Exception as exc:
            return self._send_json(400, {"error": str(exc)})


def run(host=None, port=None):
    if port is None:
        port = int(os.environ.get("PORT", "8766"))
    if host is None:
        host = os.environ.get("HOST", "0.0.0.0" if "PORT" in os.environ else "127.0.0.1")
    db.init_db()
    server = FastThreadingHTTPServer((host, port), DirnexHandler)
    print(f"DIRNEX Python server running at http://{host}:{port} (frontend={FRONTEND_DIR}, db={db.DB_PATH})")
    server.serve_forever()


if __name__ == "__main__":
    run()
