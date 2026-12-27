import json
import logging
import os
import uuid
from typing import Iterable, Optional

from pywebpush import WebPushException, webpush
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.models.member import Member, MemberDepartment
from app.models.push_subscription import PushSubscription
from app.models.user import User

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
    sub_list = list(subscriptions)
    if not private_key:
        logger.warning(
            "VAPID_PRIVATE_KEY not set; skipping Web Push dispatch (tag=%s, subs=%d)",
            tag,
            len(sub_list),
        )
        return stats

    payload = json.dumps({"title": title, "body": body, "url": url, "tag": tag})
    vapid_claims = {"sub": subject}

    for sub in sub_list:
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
                logger.warning(
                    "Web Push failed for subscription %s (status=%s): %s",
                    sub.id,
                    status,
                    exc,
                )
        except Exception as exc:
            stats["failed"] += 1
            logger.warning("Unexpected Web Push error for subscription %s: %s", sub.id, exc)

    if stats["removed"]:
        db.commit()

    logger.info(
        "Web Push summary tag=%s sent=%d removed=%d failed=%d",
        tag,
        stats["sent"],
        stats["removed"],
        stats["failed"],
    )
    return stats


def notify_church_subscribers(
    db: Session,
    *,
    church_id: uuid.UUID,
    title: str,
    body: str,
    url: str = "/",
    tag: str = "vineyard-general",
    branch_id: Optional[uuid.UUID] = None,
    department_id: Optional[uuid.UUID] = None,
    exclude_user_id: Optional[uuid.UUID] = None,
    include_user_id: Optional[uuid.UUID] = None,
) -> dict[str, int]:
    """Send Web Push notifications to opted-in subscribers scoped to church/branch/department."""
    user_stmt = select(User.id).where(
        User.church_id == church_id,
        User.is_active.is_(True) if hasattr(User, "is_active") else True,
    )

    scoped_condition = None
    if department_id is not None:
        dept_user_ids = (
            select(Member.user_id)
            .join(MemberDepartment, MemberDepartment.member_id == Member.id)
            .where(
                Member.church_id == church_id,
                MemberDepartment.church_id == church_id,
                MemberDepartment.department_id == department_id,
                Member.user_id.isnot(None),
            )
        )
        if branch_id is not None:
            dept_user_ids = dept_user_ids.where(Member.branch_id == branch_id)
        scoped_condition = User.id.in_(dept_user_ids)
    elif branch_id is not None:
        branch_member_user_ids = select(Member.user_id).where(
            Member.church_id == church_id,
            Member.branch_id == branch_id,
            Member.user_id.isnot(None),
        )
        if hasattr(User, "branch_id"):
            scoped_condition = or_(
                User.branch_id == branch_id,
                User.branch_id.is_(None),
                User.id.in_(branch_member_user_ids),
            )
        else:
            scoped_condition = User.id.in_(branch_member_user_ids)

    if scoped_condition is not None:
        if include_user_id is not None:
            user_stmt = user_stmt.where(or_(scoped_condition, User.id == include_user_id))
        else:
            user_stmt = user_stmt.where(scoped_condition)

    if exclude_user_id is not None:
        user_stmt = user_stmt.where(User.id != exclude_user_id)

    recipient_ids = list(db.scalars(user_stmt).all())
    if not recipient_ids:
        logger.info(
            "Web Push skipped (no recipients): church=%s branch=%s dept=%s tag=%s",
            church_id,
            branch_id,
            department_id,
            tag,
        )
        return {"sent": 0, "removed": 0, "failed": 0}

    subs = (
        db.query(PushSubscription)
        .filter(
            PushSubscription.church_id == church_id,
            PushSubscription.user_id.in_(recipient_ids),
        )
        .all()
    )
    if not subs:
        logger.info(
            "Web Push skipped (no subscriptions): church=%s recipients=%d tag=%s",
            church_id,
            len(recipient_ids),
            tag,
        )
        return {"sent": 0, "removed": 0, "failed": 0}

    logger.info(
        "Web Push dispatching: church=%s recipients=%d subs=%d tag=%s",
        church_id,
        len(recipient_ids),
        len(subs),
        tag,
    )

    return send_push_to_subscriptions(
        db,
        subs,
        title=title,
        body=body,
        url=url,
        tag=tag,
    )