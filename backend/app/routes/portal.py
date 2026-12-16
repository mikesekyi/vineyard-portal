from datetime import date
from decimal import Decimal
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.database.connection import get_db
from app.models.contribution import Contribution, ContributionCategory, Receipt
from app.models.member import Member
from app.models.user import User
from app.schemas.contributions import ReceiptResponse
from app.schemas.members import MemberResponse
from app.schemas.portal import MyContributionResponse, MyPortalSummaryResponse
from app.security.dependencies import get_current_user, require_writable_church_subscription

router = APIRouter(
    prefix="/api/me",
    tags=["Member Self-Service"],
    dependencies=[Depends(require_writable_church_subscription)],
)


def _get_linked_member(
    db: Session,
    user: User,
    *,
    required: bool = True,
) -> Member | None:
    member = db.scalar(
        select(Member).where(
            Member.user_id == user.id,
            Member.church_id == user.church_id,
        )
    )
    if member is None and required:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No member profile is linked to this user account",
        )
    return member


def _get_visible_member_categories(db: Session, church_id: uuid.UUID) -> list[ContributionCategory]:
    return list(
        db.scalars(
            select(ContributionCategory)
            .where(
                ContributionCategory.church_id == church_id,
                ContributionCategory.is_active.is_(True),
                ContributionCategory.show_on_member_dashboard.is_(True),
            )
            .order_by(ContributionCategory.name.asc())
        ).all()
    )


def _format_member_dashboard_label(visible_categories: list[ContributionCategory]) -> str | None:
    if not visible_categories:
        return None
    if len(visible_categories) > 1:
        return "My Contributions"

    cat_name = (visible_categories[0].name or "").strip()
    if not cat_name:
        return "My Contribution"
    lowered = cat_name.lower()
    if lowered.startswith("my "):
        return cat_name
    if lowered.endswith("contribution") or lowered.endswith("contributions"):
        return f"My {cat_name}"
    return f"My {cat_name} Contribution"


@router.get("/member", response_model=MemberResponse | None)
def get_my_member_profile(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Member | None:
    return _get_linked_member(db, current_user, required=False)


@router.get("/summary")
def get_my_portal_summary(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    member = _get_linked_member(db, current_user, required=False)
    visible_categories = _get_visible_member_categories(db, current_user.church_id)
    visible_cat_ids = [cat.id for cat in visible_categories]
    dashboard_label = _format_member_dashboard_label(visible_categories)

    if member is None or not visible_cat_ids:
        return {
            "member": MemberResponse.model_validate(member).model_dump(mode="json")
            if member is not None
            else None,
            "posted_total": "0.00",
            "posted_count": 0,
            "receipt_count": 0,
            "dashboard_label": dashboard_label if member is not None else None,
            "visible_categories": [
                {"id": str(cat.id), "name": cat.name} for cat in visible_categories
            ]
            if member is not None
            else [],
        }

    posted_total = db.scalar(
        select(func.coalesce(func.sum(Contribution.amount), Decimal("0.00"))).where(
            Contribution.church_id == current_user.church_id,
            Contribution.member_id == member.id,
            Contribution.status == "posted",
            Contribution.category_id.in_(visible_cat_ids),
        )
    ) or Decimal("0.00")

    posted_count = int(
        db.scalar(
            select(func.count(Contribution.id)).where(
                Contribution.church_id == current_user.church_id,
                Contribution.member_id == member.id,
                Contribution.status == "posted",
                Contribution.category_id.in_(visible_cat_ids),
            )
        )
        or 0
    )

    receipt_count = int(
        db.scalar(
            select(func.count(Receipt.id))
            .join(Contribution, Contribution.id == Receipt.contribution_id)
            .where(
                Receipt.church_id == current_user.church_id,
                Contribution.member_id == member.id,
                Contribution.category_id.in_(visible_cat_ids),
            )
        )
        or 0
    )

    payload = MyPortalSummaryResponse(
        member=MemberResponse.model_validate(member),
        posted_total=posted_total,
        posted_count=posted_count,
        receipt_count=receipt_count,
    ).model_dump(mode="json")
    payload["dashboard_label"] = dashboard_label
    payload["visible_categories"] = [
        {"id": str(cat.id), "name": cat.name} for cat in visible_categories
    ]
    return payload


@router.get("/contributions", response_model=list[MyContributionResponse])
def list_my_contributions(
    status_filter: str | None = Query(default=None, alias="status", pattern="^(posted|voided)$"),
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[MyContributionResponse]:
    member = _get_linked_member(db, current_user)
    visible_cat_ids = [
        cat.id for cat in _get_visible_member_categories(db, current_user.church_id)
    ]
    if not visible_cat_ids:
        return []

    stmt = (
        select(Contribution, ContributionCategory.name.label("category_name"), Receipt)
        .outerjoin(
            ContributionCategory,
            ContributionCategory.id == Contribution.category_id,
        )
        .outerjoin(Receipt, Receipt.contribution_id == Contribution.id)
        .where(
            Contribution.church_id == current_user.church_id,
            Contribution.member_id == member.id,
            Contribution.category_id.in_(visible_cat_ids),
        )
    )

    if status_filter:
        stmt = stmt.where(Contribution.status == status_filter)
    if date_from is not None:
        stmt = stmt.where(Contribution.transaction_date >= date_from)
    if date_to is not None:
        stmt = stmt.where(Contribution.transaction_date <= date_to)

    stmt = stmt.order_by(Contribution.transaction_date.desc(), Contribution.created_at.desc())
    rows = db.execute(stmt).all()

    return [
        MyContributionResponse(
            id=contrib.id,
            church_id=contrib.church_id,
            branch_id=contrib.branch_id,
            category_id=contrib.category_id,
            category_name=category_name,
            amount=contrib.amount,
            payment_method=contrib.payment_method,
            transaction_date=contrib.transaction_date,
            reference_number=contrib.reference_number,
            notes=contrib.notes,
            status=contrib.status,
            created_at=contrib.created_at,
            receipt=ReceiptResponse.model_validate(receipt) if receipt else None,
        )
        for contrib, category_name, receipt in rows
    ]


@router.get("/statement")
def get_my_statement(
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    category_id: uuid.UUID | None = Query(default=None),
    status_filter: str | None = Query(default=None, alias="status", pattern="^(posted|voided)$"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    member = _get_linked_member(db, current_user)
    visible_categories = _get_visible_member_categories(db, current_user.church_id)
    visible_cat_ids = [cat.id for cat in visible_categories]
    dashboard_label = _format_member_dashboard_label(visible_categories)

    effective_start = start_date or date_from
    effective_end = end_date or date_to

    if not visible_cat_ids or (category_id is not None and category_id not in visible_cat_ids):
        return {
            "member": {
                "id": str(member.id),
                "first_name": member.first_name,
                "last_name": member.last_name,
                "phone": member.phone,
                "email": member.email,
            },
            "filters": {
                "start_date": effective_start.isoformat() if effective_start else None,
                "end_date": effective_end.isoformat() if effective_end else None,
                "category_id": str(category_id) if category_id else None,
                "status": status_filter,
            },
            "dashboard_label": dashboard_label,
            "posted_total": "0.00",
            "posted_count": 0,
            "voided_total": "0.00",
            "voided_count": 0,
            "entries": [],
        }

    stmt = (
        select(Contribution, ContributionCategory.name.label("category_name"), Receipt)
        .outerjoin(
            ContributionCategory,
            ContributionCategory.id == Contribution.category_id,
        )
        .outerjoin(Receipt, Receipt.contribution_id == Contribution.id)
        .where(
            Contribution.church_id == current_user.church_id,
            Contribution.member_id == member.id,
            Contribution.category_id.in_(visible_cat_ids),
        )
    )

    if effective_start is not None:
        stmt = stmt.where(Contribution.transaction_date >= effective_start)
    if effective_end is not None:
        stmt = stmt.where(Contribution.transaction_date <= effective_end)
    if category_id is not None:
        stmt = stmt.where(Contribution.category_id == category_id)
    if status_filter:
        stmt = stmt.where(Contribution.status == status_filter)

    stmt = stmt.order_by(Contribution.transaction_date.desc(), Contribution.created_at.desc())
    rows = db.execute(stmt).all()

    posted_total = Decimal("0.00")
    posted_count = 0
    voided_total = Decimal("0.00")
    voided_count = 0
    entries = []

    for contrib, category_name, receipt in rows:
        amt = Decimal(contrib.amount)
        if contrib.status == "posted":
            posted_total += amt
            posted_count += 1
        elif contrib.status == "voided":
            voided_total += amt
            voided_count += 1

        entries.append(
            {
                "id": str(contrib.id),
                "transaction_date": contrib.transaction_date.isoformat(),
                "receipt_number": receipt.receipt_number if receipt else None,
                "category_id": str(contrib.category_id),
                "category_name": category_name,
                "payment_method": contrib.payment_method,
                "reference_number": contrib.reference_number,
                "notes": contrib.notes,
                "amount": str(amt.quantize(Decimal("0.01"))),
                "status": contrib.status,
            }
        )

    return {
        "member": {
            "id": str(member.id),
            "first_name": member.first_name,
            "last_name": member.last_name,
            "phone": member.phone,
            "email": member.email,
        },
        "filters": {
            "start_date": effective_start.isoformat() if effective_start else None,
            "end_date": effective_end.isoformat() if effective_end else None,
            "category_id": str(category_id) if category_id else None,
            "status": status_filter,
        },
        "dashboard_label": dashboard_label,
        "posted_total": str(posted_total.quantize(Decimal("0.01"))),
        "posted_count": posted_count,
        "voided_total": str(voided_total.quantize(Decimal("0.01"))),
        "voided_count": voided_count,
        "entries": entries,
    }


@router.get("/receipts", response_model=list[ReceiptResponse])
def list_my_receipts(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[Receipt]:
    member = _get_linked_member(db, current_user)
    visible_cat_ids = [
        cat.id for cat in _get_visible_member_categories(db, current_user.church_id)
    ]
    if not visible_cat_ids:
        return []

    stmt = (
        select(Receipt)
        .join(Contribution, Contribution.id == Receipt.contribution_id)
        .where(
            Receipt.church_id == current_user.church_id,
            Contribution.member_id == member.id,
            Contribution.category_id.in_(visible_cat_ids),
        )
        .order_by(Receipt.created_at.desc())
    )
    return list(db.scalars(stmt).all())