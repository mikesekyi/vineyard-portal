from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database.connection import get_db
from app.models.push_subscription import PushSubscription
from app.security.dependencies import get_current_user
from app.services.push_notifications import get_vapid_public_key, send_push_to_subscriptions

router = APIRouter(prefix="/api/push", tags=["push"])


class PushKeys(BaseModel):
    p256dh: str = Field(..., min_length=1)
    auth: str = Field(..., min_length=1)


class PushSubscriptionIn(BaseModel):
    endpoint: str = Field(..., min_length=1)
    keys: PushKeys


class PushUnsubscribeIn(BaseModel):
    endpoint: str = Field(..., min_length=1)


@router.get("/vapid-public-key")
def vapid_public_key():
    key = get_vapid_public_key()
    if not key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="VAPID public key not configured",
        )
    return {"publicKey": key}


@router.get("/status", status_code=status.HTTP_200_OK)
def push_status(
    endpoint: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    base_query = db.query(PushSubscription).filter(PushSubscription.user_id == current_user.id)
    device_count = base_query.count()

    if endpoint:
        sub = base_query.filter(PushSubscription.endpoint == endpoint).first()
        return {
            "subscribed": bool(sub),
            "device_count": device_count,
        }

    return {
        "subscribed": device_count > 0,
        "device_count": device_count,
    }


@router.post("/subscribe", status_code=status.HTTP_200_OK)
def subscribe(
    payload: PushSubscriptionIn,
    request: Request,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    existing = db.query(PushSubscription).filter(PushSubscription.endpoint == payload.endpoint).first()
    user_agent = request.headers.get("user-agent")

    if existing:
        existing.user_id = current_user.id
        existing.church_id = getattr(current_user, "church_id", None)
        existing.p256dh = payload.keys.p256dh
        existing.auth = payload.keys.auth
        existing.user_agent = user_agent
    else:
        db.add(
            PushSubscription(
                user_id=current_user.id,
                church_id=getattr(current_user, "church_id", None),
                endpoint=payload.endpoint,
                p256dh=payload.keys.p256dh,
                auth=payload.keys.auth,
                user_agent=user_agent,
            )
        )

    db.commit()
    return {"subscribed": True}


@router.delete("/subscribe", status_code=status.HTTP_200_OK)
def unsubscribe(
    payload: PushUnsubscribeIn,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    deleted = (
        db.query(PushSubscription)
        .filter(
            PushSubscription.endpoint == payload.endpoint,
            PushSubscription.user_id == current_user.id,
        )
        .delete(synchronize_session=False)
    )
    db.commit()
    return {"removed": deleted}


@router.delete("/subscriptions", status_code=status.HTTP_200_OK)
def unsubscribe_all_devices(
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    deleted = (
        db.query(PushSubscription)
        .filter(PushSubscription.user_id == current_user.id)
        .delete(synchronize_session=False)
    )
    db.commit()
    return {"removed": deleted}


@router.post("/test", status_code=status.HTTP_200_OK)
def test_push(
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    subs = db.query(PushSubscription).filter(PushSubscription.user_id == current_user.id).all()
    if not subs:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No push subscriptions found for user",
        )
    stats = send_push_to_subscriptions(
        db,
        subs,
        title="The VineYard",
        body="Push notifications are active on this device.",
        url="/",
        tag="vineyard-test",
    )
    return stats