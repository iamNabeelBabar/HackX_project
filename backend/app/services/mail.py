import logging

import httpx2
from fastapi import HTTPException

from app.core.config import settings


def send(email: str, subject: str, text: str):
    if not settings.email_from or not settings.resend_api_key:
        raise HTTPException(
            503,
            "Email delivery is not configured. Use Google sign-in or contact the administrator.",
        )
    try:
        result = httpx2.post(
            "https://api.resend.com/emails",
            headers={"Authorization": "Bearer " + settings.resend_api_key},
            json={
                "from": settings.email_from,
                "to": [email],
                "subject": subject,
                "text": text,
            },
            timeout=10,
        )
        result.raise_for_status()
    except httpx2.HTTPError:
        raise HTTPException(
            503, "Email delivery failed. Wait a minute and request another code."
        ) from None


def notify(email: str, subject: str, text: str):
    try:
        send(email, subject, text)
    except HTTPException:
        logging.getLogger(__name__).warning("Account notification delivery failed")
