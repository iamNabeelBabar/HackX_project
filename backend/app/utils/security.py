import hmac

from pwdlib import PasswordHash

from app.core.config import settings

passwords = PasswordHash.recommended()
dummy = passwords.hash("unavailable")


def digest(value: str):
    return hmac.digest(settings.session_secret.encode(), value.encode(), "sha256").hex()


def is_admin(email: str):
    return bool(email and email == settings.super_admin_email.strip().lower())
