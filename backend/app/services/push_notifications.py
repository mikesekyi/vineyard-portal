import json
import logging
import os
from typing import Iterable

from pywebpush import WebPushException, webpush
from sqlalchemy.orm import Session

from app.models.push_subscription import PushSubscription

logger = logging.getLogger(__name__)


def get_vapid_public_key() -> str:
    return os.getenv("VAPID_PUBLIC_KEY", "").strip()


def send_push_to_subscriptions(
    db: Session,
    subscriptions: Iterable[PushSubscription],
    *,
    title: str,
    body: str,
    url: str = "/",
    tag: str = "vineyard-general",
) -> dict[str, int]:
    private_key = os.getenv("VAPID_PRIVATE_KEY", "").strip()
    subject = os.getenv("VAPID_SUBJECT", "mailto:admin@vineyard.local").strip()

    stats = {"sent": 0, "removed": 0, "failed": 0}
    if not private_key:
        logger.warning("VAPID_PRIVATE_KEY not set; skipping Web Push dispatch")
        return stats

    payload = json.dumps({"title": title, "body": body, "url": url, "tag": tag})
    vapid_claims = {"sub": subject}

    for sub in subscriptions:
        subscription_info = {
            "endpoint": sub.endpoint,
            "keys": {"p256dh": sub.p256dh, "auth": sub.auth},
        }
        try:
            webpush(
                subscription_info=subscription_info,
                data=payload,
                vapid_private_key=private_key,
                vapid_claims=vapid_claims,
                ttl=3600,
            )
            stats["sent"] += 1
        except WebPushException as exc:
            status = exc.response.status_code if exc.response is not None else None
            if status in (404, 410):
                db.delete(sub)
                stats["removed"] += 1
                logger.info("Removed expired push subscription %s (status=%s)", sub.id, status)
            else:
                stats["failed"] += 1
                logger.warning("Web Push failed for subscription %s (status=%s): %s", sub.id, status, exc)
        except Exception as exc:
            stats["failed"] += 1
            logger.warning("Unexpected Web Push error for subscription %s: %s", sub.id, exc)

    if stats["removed"]:
        db.commit()

    return stats