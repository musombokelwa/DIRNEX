"""Object-Oriented Python SMTP mailer for DIRNEX."""

from email.message import EmailMessage
import os
import smtplib


class DirnexMailer:
    """Handles SMTP email delivery for client messages and quote requests."""

    def __init__(self):
        self.host = os.environ.get("SMTP_HOST", "").strip()
        self.port = int(os.environ.get("SMTP_PORT", "587"))
        self.user = os.environ.get("SMTP_USER", "").strip()
        self.password = os.environ.get("SMTP_PASS", "").strip()
        self.recipient = os.environ.get("SMTP_TO", "").strip()

    @property
    def is_configured(self):
        return bool(self.host and self.user and self.password and self.recipient)

    def send_quote_notification(self, quote):
        """Send an email notification for a MessageQuote object or dict."""
        if not self.is_configured:
            return ("saved_only", "Enregistré sur le serveur (SMTP non configuré)")

        qid = quote.id if hasattr(quote, "id") else quote["id"]
        client = quote.client if hasattr(quote, "client") else quote["client"]
        contact_ref = quote.contact_ref if hasattr(quote, "contact_ref") else quote["contact_ref"]
        service = quote.service if hasattr(quote, "service") else quote["service"]
        budget = quote.budget if hasattr(quote, "budget") else quote["budget"]
        message = quote.message if hasattr(quote, "message") else quote["message"]

        msg = EmailMessage()
        msg["Subject"] = f"[DIRNEX {qid}] Nouvelle demande : {service}"
        msg["From"] = self.user
        msg["To"] = self.recipient
        msg.set_content(
            f"Référence : {qid}\n"
            f"Client : {client}\n"
            f"Contact : {contact_ref}\n"
            f"Type / Service : {service}\n"
            f"Budget : {budget}\n\n"
            f"Message :\n{message}\n"
        )

        try:
            if self.port == 465:
                with smtplib.SMTP_SSL(self.host, self.port, timeout=10) as server:
                    server.login(self.user, self.password)
                    server.send_message(msg)
            else:
                with smtplib.SMTP(self.host, self.port, timeout=10) as server:
                    server.starttls()
                    server.login(self.user, self.password)
                    server.send_message(msg)
            return ("sent", "E-mail envoyé via SMTP")
        except Exception as exc:
            return ("smtp_error", f"Enregistré en base (erreur SMTP : {exc})")

    def send_reply_email(self, from_email, to_email, subject, body):
        """Send a direct admin reply to a client using the configured company email."""
        if not self.host or not self.user or not self.password:
            return ("saved_only", "Réponse enregistrée (SMTP non configuré sur le serveur)")

        msg = EmailMessage()
        msg["Subject"] = subject or "Réponse DIRNEX"
        msg["From"] = from_email or self.user
        msg["Reply-To"] = from_email or self.user
        msg["To"] = to_email
        msg.set_content(body or "")

        try:
            if self.port == 465:
                with smtplib.SMTP_SSL(self.host, self.port, timeout=10) as server:
                    server.login(self.user, self.password)
                    server.send_message(msg)
            else:
                with smtplib.SMTP(self.host, self.port, timeout=10) as server:
                    server.starttls()
                    server.login(self.user, self.password)
                    server.send_message(msg)
            return ("sent", f"E-mail envoyé à {to_email} depuis {msg['From']}")
        except Exception as exc:
            return ("smtp_error", f"Réponse enregistrée en base (erreur SMTP : {exc})")


_default_mailer = DirnexMailer()


def send_quote_email(quote_id, client, contact_ref, service, budget, message):
    return _default_mailer.send_quote_notification({
        "id": quote_id,
        "client": client,
        "contact_ref": contact_ref,
        "service": service,
        "budget": budget,
        "message": message,
    })
