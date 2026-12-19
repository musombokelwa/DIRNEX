"""Security regression tests for DIRNEX (stdlib unittest, no pytest required)."""

import base64
import hashlib
import os
import sqlite3
import sys
import tempfile
import unittest

_TMP = tempfile.mkdtemp(prefix="dirnex-test-")
os.environ["DIRNEX_DB_PATH"] = os.path.join(_TMP, "test.db")
os.environ["DIRNEX_KEK"] = base64.b64encode(b"k" * 32).decode("ascii")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from database import db  # noqa: E402


class DirnexSecurityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        db.init_db()

    def test_password_hash_and_verify(self):
        from database.db import DirnexDatabase
        h = DirnexDatabase.hash_password("MotDePasse!123")
        self.assertTrue(h.startswith("pbkdf2-sha256$600000$"))
        self.assertTrue(DirnexDatabase.verify_password("MotDePasse!123", h))
        self.assertFalse(DirnexDatabase.verify_password("mauvais", h))
        self.assertFalse(DirnexDatabase.password_needs_rehash(h))

        salt = "abcd1234"
        legacy_dk = hashlib.pbkdf2_hmac("sha256", b"legacy", salt.encode(), 120_000).hex()
        legacy = f"pbkdf2${salt}${legacy_dk}"
        self.assertTrue(DirnexDatabase.verify_password("legacy", legacy))
        self.assertTrue(DirnexDatabase.password_needs_rehash(legacy))

    def test_login_lockout_after_five_failures(self):
        username = "lockout_user"
        db.clear_login_failures(username)
        for _ in range(4):
            status = db.record_login_failure(username)
            self.assertFalse(status["locked"])
        status = db.record_login_failure(username)
        self.assertTrue(status["locked"])
        self.assertGreaterEqual(status["retry_after"], 3500)
        self.assertTrue(db.login_lock_status(username)["locked"])
        db.clear_login_failures(username)
        self.assertFalse(db.login_lock_status(username)["locked"])

    def test_quote_fields_are_encrypted_at_rest_and_decrypted_for_admin(self):
        quote = db.create_quote({
            "client": "Client Secret",
            "email": "secret@example.com",
            "phone": "+243 000",
            "service": "Construction",
            "budget": "12345",
            "message": "Message confidentiel",
        })
        conn = sqlite3.connect(db.DB_PATH)
        conn.row_factory = sqlite3.Row
        row = conn.execute("SELECT client, contact_ref, budget, message, dek_wrapped FROM quotes WHERE id = ?", (quote.id,)).fetchone()
        conn.close()
        self.assertTrue(row["client"].startswith("enc:v1."))
        self.assertTrue(row["contact_ref"].startswith("enc:v1."))
        self.assertTrue(row["budget"].startswith("enc:v1."))
        self.assertTrue(row["message"].startswith("enc:v1."))
        self.assertTrue(row["dek_wrapped"].startswith("dek:v1."))

        admin = db.get_admin_data()
        item = next(q for q in admin["quotes"] if q["id"] == quote.id)
        self.assertEqual(item["client"], "Client Secret")
        self.assertEqual(item["message"], "Message confidentiel")
        self.assertEqual(item["budget"], "12345")

    def test_quote_reply_is_encrypted_at_rest_and_decrypted_for_admin(self):
        quote = db.create_quote({"client": "A", "email": "a@b.c", "phone": "1", "service": "S", "budget": "1", "message": "m"})
        db.add_quote_reply(quote.id, "from@x", "to@y", "Sujet secret", "Corps secret", "saved_only")
        conn = sqlite3.connect(db.DB_PATH)
        conn.row_factory = sqlite3.Row
        row = conn.execute("SELECT subject, body, dek_wrapped FROM quote_replies WHERE quote_id = ? ORDER BY id DESC LIMIT 1", (quote.id,)).fetchone()
        conn.close()
        self.assertTrue(row["subject"].startswith("enc:v1."))
        self.assertTrue(row["body"].startswith("enc:v1."))
        self.assertTrue(row["dek_wrapped"].startswith("dek:v1."))

        admin = db.get_admin_data()
        item = next(q for q in admin["quotes"] if q["id"] == quote.id)
        reply = item["replies"][0]
        self.assertEqual(reply["subject"], "Sujet secret")
        self.assertEqual(reply["body"], "Corps secret")


if __name__ == "__main__":
    unittest.main(verbosity=2)
