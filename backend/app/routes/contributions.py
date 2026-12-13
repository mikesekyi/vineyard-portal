from datetime import date, datetime, timezone
from decimal import Decimal
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database.connection import get_db
from app.models.audit import AuditLog
from app.models.church import Branch, Church, Role
from app.models.contribution import Contribution, ContributionCategory, Receipt
from app.models.member import Department, Member
from app.models.user import User
from app.schemas.contributions import (
    ContributionCategoryCreate,
    ContributionCategoryResponse,
    ContributionCategoryUpdate,
    ContributionCreate,
    ContributionReplaceRequest,
    ContributionResponse,
    ContributionVoidRequest,
    ReceiptResponse,
)
from app.security.dependencies import (
    get_current_user,
    require_roles,
    require_writable_church_subscription,
)
from app.security.permissions import apply_rls_scope, get_effective_branch_id

router = APIRouter(
    prefix="/api",
    tags=["Contributions & Receipts"],
    dependencies=[Depends(require_writable_church_subscription)],
)

FINANCE_READ_ROLES = ("super_admin", "church_admin", "branch_admin", "treasurer", "auditor")
FINANCE_WRITE_ROLES = ("super_admin", "church_admin", "treasurer")
CATEGORY_ADMIN_ROLES = ("super_admin", "church_admin")


def _resolve_branch_currency(
    db: Session,
    *,
    church_id: uuid.UUID,
    branch_id: uuid.UUID,
    branch: Branch | None = None,
    church: Church | None = None,
) -> str:
    resolved_branch = branch or db.scalar(
        select(Branch).where(Branch.id == branch_id, Branch.church_id == church_id)
    )
    if resolved_branch and resolved_branch.currency:
        return resolved_branch.currency.strip().upper()
    resolved_church = church or db.scalar(select(Church).where(Church.id == church_id))
    if resolved_church and resolved_church.currency:
        return resolved_church.currency.strip().upper()
    return "GHS"


def _serialize_category(cat: ContributionCategory) -> dict:
    return {
        "id": str(cat.id),
        "church_id": str(cat.church_id),
        "name": cat.name,
        "description": cat.description,
        "is_active": cat.is_active,
        "show_on_member_dashboard": bool(
            getattr(cat, "show_on_member_dashboard", True)
        ),
    }


def _serialize_contribution(
    contrib: Contribution,
    receipt_number: str | None = None,
    currency: str | None = None,
) -> dict:
    return {
        "id": str(contrib.id),
        "church_id": str(contrib.church_id),
        "branch_id": str(contrib.branch_id),
        "currency": currency,
        "contributor_type": contrib.contributor_type,
        "member_id": str(contrib.member_id) if contrib.member_id else None,
        "contributor_name": contrib.contributor_name,
        "department_id": str(contrib.department_id) if contrib.department_id else None,
        "category_id": str(contrib.category_id),
        "amount": str(contrib.amount),
        "payment_method": contrib.payment_method,
        "transaction_date": contrib.transaction_date.isoformat(),
        "reference_number": contrib.reference_number,
        "recorded_by": str(contrib.recorded_by),
        "status": contrib.status,
        "voided_by": str(contrib.voided_by) if contrib.voided_by else None,
        "void_reason": contrib.void_reason,
        "replaces_contribution_id": (
            str(contrib.replaces_contribution_id) if contrib.replaces_contribution_id else None
        ),
        "receipt_number": receipt_number,
    }


def _to_contribution_response(
    db: Session,
    contrib: Contribution,
    branch_currency_map: dict[uuid.UUID, str] | None = None,
) -> ContributionResponse:
    receipt = db.scalar(
        select(Receipt).where(
            Receipt.contribution_id == contrib.id,
            Receipt.church_id == contrib.church_id,
        )
    )
    resolved_currency = (
        branch_currency_map.get(contrib.branch_id)
        if branch_currency_map and contrib.branch_id in branch_currency_map
        else _resolve_branch_currency(db, church_id=contrib.church_id, branch_id=contrib.branch_id)
    )
    resp = ContributionResponse(
        id=contrib.id,
        church_id=contrib.church_id,
        branch_id=contrib.branch_id,
        contributor_type=contrib.contributor_type,
        member_id=contrib.member_id,
        contributor_name=contrib.contributor_name,
        department_id=contrib.department_id,
        category_id=contrib.category_id,
        amount=contrib.amount,
        payment_method=contrib.payment_method,
        transaction_date=contrib.transaction_date,
        reference_number=contrib.reference_number,
        notes=contrib.notes,
        recorded_by=contrib.recorded_by,
        status=contrib.status,
        voided_by=contrib.voided_by,
        voided_at=contrib.voided_at,
        void_reason=contrib.void_reason,
        replaces_contribution_id=contrib.replaces_contribution_id,
        created_at=contrib.created_at,
        receipt=ReceiptResponse.model_validate(receipt) if receipt else None,
    )
    if "currency" in ContributionResponse.model_fields:
        resp.currency = resolved_currency
    return resp


def _enforce_branch_scope_for_write(db: Session, current_user: User, target_branch_id: uuid.UUID) -> None:
    effective_branch = get_effective_branch_id(db, current_user)
    if effective_branch is not None and target_branch_id != effective_branch:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are restricted to recording or modifying contributions in your assigned branch",
        )


def _create_contribution_with_receipt(
    db: Session,
    *,
    church_id: uuid.UUID,
    recorded_by: uuid.UUID,
    branch_id: uuid.UUID,
    contributor_type: str,
    member_id: uuid.UUID | None,
    contributor_name: str | None,
    department_id: uuid.UUID | None,
    category_id: uuid.UUID,
    amount: Decimal,
    payment_method: str,
    transaction_date: date,
    reference_number: str | None,
    notes: str | None,
    replaces_contribution_id: uuid.UUID | None = None,
) -> tuple[Contribution, Receipt]:
    church = db.scalar(
        select(Church).where(Church.id == church_id).with_for_update()
    )
    if church is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Church not found")

    branch = db.scalar(
        select(Branch).where(Branch.id == branch_id, Branch.church_id == church_id)
    )
    if branch is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Branch does not belong to this church",
        )

    category = db.scalar(
        select(ContributionCategory).where(
            ContributionCategory.id == category_id,
            ContributionCategory.church_id == church_id,
        )
    )
    if category is None or not category.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Contribution category is invalid or inactive",
        )

    resolved_contributor_name: str | None = None
    if contributor_type == "member":
        assert member_id is not None
        member = db.scalar(
            select(Member).where(Member.id == member_id, Member.church_id == church_id)
        )
        if member is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Member does not belong to this church",
            )
        resolved_contributor_name = f"{member.first_name} {member.last_name}"
    elif contributor_type == "external":
        resolved_contributor_name = contributor_name.strip() if contributor_name else None
        member_id = None
    else:  # anonymous
        member_id = None
        resolved_contributor_name = contributor_name.strip() if contributor_name else "Anonymous"

    if department_id is not None:
        dept = db.scalar(
            select(Department).where(
                Department.id == department_id,
                Department.church_id == church_id,
            )
        )
        if dept is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Department does not belong to this church",
            )

    church.receipt_sequence += 1
    seq = church.receipt_sequence
    receipt_number = f"VY-{transaction_date.year}-{seq:06d}"
    branch_currency = _resolve_branch_currency(
        db,
        church_id=church_id,
        branch_id=branch_id,
        branch=branch,
        church=church,
    )

    contrib = Contribution(
        church_id=church_id,
        branch_id=branch_id,
        contributor_type=contributor_type,
        member_id=member_id,
        contributor_name=resolved_contributor_name,
        department_id=department_id,
        category_id=category_id,
        amount=amount,
        payment_method=payment_method.strip(),
        transaction_date=transaction_date,
        reference_number=reference_number.strip() if reference_number else None,
        notes=notes.strip() if notes else None,
        recorded_by=recorded_by,
        status="posted",
        replaces_contribution_id=replaces_contribution_id,
    )
    db.add(contrib)
    db.flush()

    receipt = Receipt(
        church_id=church_id,
        contribution_id=contrib.id,
        receipt_number=receipt_number,
        issued_date=date.today(),
    )
    db.add(receipt)
    db.flush()

    db.add(
        AuditLog(
            church_id=church_id,
            branch_id=branch_id,
            user_id=recorded_by,
            action="contribution.recorded",
            table_name="contributions",
            record_id=contrib.id,
            new_value=_serialize_contribution(
                contrib,
                receipt_number=receipt.receipt_number,
                currency=branch_currency,
            ),
        )
    )
    return contrib, receipt


def _is_finance_reader(db: Session, current_user: User) -> bool:
    role_obj = getattr(current_user, "role", None)
    if role_obj and getattr(role_obj, "name", None):
        if role_obj.name.strip().lower() in FINANCE_READ_ROLES:
            return True
    role_row = db.scalar(select(Role).where(Role.id == current_user.role_id))
    return bool(role_row and (role_row.name or "").strip().lower() in FINANCE_READ_ROLES)


# --- Contribution Categories ---

@router.get("/contribution-categories", response_model=list[ContributionCategoryResponse])
def list_categories(
    include_inactive: bool = Query(default=False),
    current_user: User = Depends(require_roles(*FINANCE_READ_ROLES)),
    db: Session = Depends(get_db),
) -> list[ContributionCategory]:
    stmt = apply_rls_scope(
        select(ContributionCategory),
        ContributionCategory,
        db,
        current_user,
    )
    if not include_inactive:
        stmt = stmt.where(ContributionCategory.is_active.is_(True))
    stmt = stmt.order_by(ContributionCategory.name.asc())
    return list(db.scalars(stmt).all())


@router.post(
    "/contribution-categories",
    response_model=ContributionCategoryResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_category(
    payload: ContributionCategoryCreate,
    current_user: User = Depends(require_roles(*CATEGORY_ADMIN_ROLES)),
    db: Session = Depends(get_db),
) -> ContributionCategory:
    category = ContributionCategory(
        church_id=current_user.church_id,
        name=payload.name.strip(),
        description=payload.description.strip() if payload.description else None,
        is_active=payload.is_active,
        show_on_member_dashboard=payload.show_on_member_dashboard,
    )
    db.add(category)

    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A contribution category with this name already exists",
        )

    db.add(
        AuditLog(
            church_id=current_user.church_id,
            branch_id=current_user.branch_id,
            user_id=current_user.id,
            action="contribution_category.created",
            table_name="contribution_categories",
            record_id=category.id,
            new_value=_serialize_category(category),
        )
    )
    db.commit()
    db.refresh(category)
    return category


@router.patch(
    "/contribution-categories/{category_id}",
    response_model=ContributionCategoryResponse,
)
def update_category(
    category_id: uuid.UUID,
    payload: ContributionCategoryUpdate,
    current_user: User = Depends(require_roles(*CATEGORY_ADMIN_ROLES)),
    db: Session = Depends(get_db),
) -> ContributionCategory:
    category = db.scalar(
        select(ContributionCategory).where(
            ContributionCategory.id == category_id,
            ContributionCategory.church_id == current_user.church_id,
        )
    )
    if category is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Category not found")

    old_snapshot = _serialize_category(category)

    if payload.name is not None:
        category.name = payload.name.strip()
    if payload.description is not None:
        category.description = payload.description.strip() or None
    if payload.is_active is not None:
        category.is_active = payload.is_active
    if payload.show_on_member_dashboard is not None:
        category.show_on_member_dashboard = payload.show_on_member_dashboard

    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A contribution category with this name already exists",
        )

    db.add(
        AuditLog(
            church_id=current_user.church_id,
            branch_id=current_user.branch_id,
            user_id=current_user.id,
            action="contribution_category.updated",
            table_name="contribution_categories",
            record_id=category.id,
            old_value=old_snapshot,
            new_value=_serialize_category(category),
        )
    )
    db.commit()
    db.refresh(category)
    return category


# --- Contributions ---

@router.get("/contributions", response_model=list[ContributionResponse])
def list_contributions(
    branch_id: uuid.UUID | None = Query(default=None),
    member_id: uuid.UUID | None = Query(default=None),
    category_id: uuid.UUID | None = Query(default=None),
    status_filter: str | None = Query(default=None, alias="status", pattern="^(posted|voided)$"),
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    current_user: User = Depends(require_roles(*FINANCE_READ_ROLES)),
    db: Session = Depends(get_db),
) -> list[ContributionResponse]:
    stmt = apply_rls_scope(select(Contribution), Contribution, db, current_user)
    if branch_id is not None:
        stmt = stmt.where(Contribution.branch_id == branch_id)
    if member_id is not None:
        stmt = stmt.where(Contribution.member_id == member_id)
    if category_id is not None:
        stmt = stmt.where(Contribution.category_id == category_id)
    if status_filter:
        stmt = stmt.where(Contribution.status == status_filter)
    if date_from is not None:
        stmt = stmt.where(Contribution.transaction_date >= date_from)
    if date_to is not None:
        stmt = stmt.where(Contribution.transaction_date <= date_to)

    stmt = stmt.order_by(Contribution.transaction_date.desc(), Contribution.created_at.desc())
    items = list(db.scalars(stmt).all())

    branches = list(db.scalars(select(Branch).where(Branch.church_id == current_user.church_id)).all())
    branch_currency_map = {
        b.id: (b.currency or "GHS").strip().upper() for b in branches
    }
    return [_to_contribution_response(db, item, branch_currency_map) for item in items]


@router.get("/contributions/{contribution_id}", response_model=ContributionResponse)
def get_contribution(
    contribution_id: uuid.UUID,
    current_user: User = Depends(require_roles(*FINANCE_READ_ROLES)),
    db: Session = Depends(get_db),
) -> ContributionResponse:
    stmt = apply_rls_scope(select(Contribution), Contribution, db, current_user).where(
        Contribution.id == contribution_id
    )
    contrib = db.scalar(stmt)
    if contrib is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Contribution not found")
    return _to_contribution_response(db, contrib)


@router.get("/contributions/{contribution_id}/receipt", response_model=ReceiptResponse)
def get_contribution_receipt(
    contribution_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Receipt:
    contrib = db.scalar(
        select(Contribution).where(
            Contribution.id == contribution_id,
            Contribution.church_id == current_user.church_id,
        )
    )
    if contrib is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Contribution not found")

    if not _is_finance_reader(db, current_user):
        linked_member = db.scalar(
            select(Member).where(
                Member.user_id == current_user.id,
                Member.church_id == current_user.church_id,
            )
        )
        if linked_member is None or contrib.member_id != linked_member.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You are not authorized to view this receipt",
            )
    else:
        effective_branch = get_effective_branch_id(db, current_user)
        if effective_branch is not None and contrib.branch_id != effective_branch:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You are not authorized to view receipts from another branch",
            )

    receipt = db.scalar(
        select(Receipt).where(
            Receipt.contribution_id == contrib.id,
            Receipt.church_id == current_user.church_id,
        )
    )
    if receipt is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Receipt not found")
    return receipt


@router.post(
    "/contributions",
    response_model=ContributionResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_contribution(
    payload: ContributionCreate,
    current_user: User = Depends(require_roles(*FINANCE_WRITE_ROLES)),
    db: Session = Depends(get_db),
) -> ContributionResponse:
    _enforce_branch_scope_for_write(db, current_user, payload.branch_id)
    contrib, _ = _create_contribution_with_receipt(
        db,
        church_id=current_user.church_id,
        recorded_by=current_user.id,
        branch_id=payload.branch_id,
        contributor_type=payload.contributor_type,
        member_id=payload.member_id,
        contributor_name=payload.contributor_name,
        department_id=payload.department_id,
        category_id=payload.category_id,
        amount=payload.amount,
        payment_method=payload.payment_method,
        transaction_date=payload.transaction_date,
        reference_number=payload.reference_number,
        notes=payload.notes,
        replaces_contribution_id=payload.replaces_contribution_id,
    )
    db.commit()
    db.refresh(contrib)
    return _to_contribution_response(db, contrib)


@router.post("/contributions/{contribution_id}/void", response_model=ContributionResponse)
def void_contribution(
    contribution_id: uuid.UUID,
    payload: ContributionVoidRequest,
    current_user: User = Depends(require_roles(*FINANCE_WRITE_ROLES)),
    db: Session = Depends(get_db),
) -> ContributionResponse:
    stmt = apply_rls_scope(select(Contribution), Contribution, db, current_user).where(
        Contribution.id == contribution_id
    )
    contrib = db.scalar(stmt.with_for_update())
    if contrib is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Contribution not found")
    if contrib.status != "posted":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Contribution cannot be voided when status is '{contrib.status}'",
        )

    branch_currency = _resolve_branch_currency(
        db, church_id=contrib.church_id, branch_id=contrib.branch_id
    )
    old_snapshot = _serialize_contribution(contrib, currency=branch_currency)
    contrib.status = "voided"
    contrib.voided_by = current_user.id
    contrib.voided_at = datetime.now(timezone.utc)
    contrib.void_reason = payload.void_reason.strip()

    db.add(
        AuditLog(
            church_id=current_user.church_id,
            branch_id=contrib.branch_id,
            user_id=current_user.id,
            action="contribution.voided",
            table_name="contributions",
            record_id=contrib.id,
            old_value=old_snapshot,
            new_value=_serialize_contribution(contrib, currency=branch_currency),
        )
    )
    db.commit()
    db.refresh(contrib)
    return _to_contribution_response(db, contrib)


@router.post(
    "/contributions/{contribution_id}/replace",
    response_model=ContributionResponse,
    status_code=status.HTTP_201_CREATED,
)
def replace_contribution(
    contribution_id: uuid.UUID,
    payload: ContributionReplaceRequest,
    current_user: User = Depends(require_roles(*FINANCE_WRITE_ROLES)),
    db: Session = Depends(get_db),
) -> ContributionResponse:
    stmt = apply_rls_scope(select(Contribution), Contribution, db, current_user).where(
        Contribution.id == contribution_id
    )
    original = db.scalar(stmt.with_for_update())
    if original is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Contribution not found")
    if original.status != "posted":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Contribution cannot be replaced when status is '{original.status}'",
        )

    target_branch = payload.branch_id or original.branch_id
    _enforce_branch_scope_for_write(db, current_user, target_branch)

    already_replaced = db.scalar(
        select(Contribution).where(Contribution.replaces_contribution_id == original.id)
    )
    if already_replaced is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Contribution has already been replaced",
        )

    orig_currency = _resolve_branch_currency(
        db, church_id=original.church_id, branch_id=original.branch_id
    )
    old_snapshot = _serialize_contribution(original, currency=orig_currency)
    now = datetime.now(timezone.utc)
    original.status = "voided"
    original.voided_by = current_user.id
    original.voided_at = now
    original.void_reason = f"[Replaced] {payload.void_reason.strip()}"

    db.add(
        AuditLog(
            church_id=current_user.church_id,
            branch_id=original.branch_id,
            user_id=current_user.id,
            action="contribution.voided_for_replacement",
            table_name="contributions",
            record_id=original.id,
            old_value=old_snapshot,
            new_value=_serialize_contribution(original, currency=orig_currency),
        )
    )

    new_contributor_type = payload.contributor_type or original.contributor_type
    new_member_id = (
        payload.member_id
        if payload.member_id is not None
        else (original.member_id if new_contributor_type == "member" else None)
    )
    new_contributor_name = (
        payload.contributor_name
        if payload.contributor_name is not None
        else original.contributor_name
    )

    if new_contributor_type == "member" and new_member_id is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="member_id is required when contributor_type is 'member'",
        )
    if new_contributor_type == "external" and not (
        new_contributor_name and new_contributor_name.strip()
    ):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="contributor_name is required when contributor_type is 'external'",
        )

    replacement, _ = _create_contribution_with_receipt(
        db,
        church_id=current_user.church_id,
        recorded_by=current_user.id,
        branch_id=target_branch,
        contributor_type=new_contributor_type,
        member_id=new_member_id,
        contributor_name=new_contributor_name,
        department_id=payload.department_id if payload.department_id is not None else original.department_id,
        category_id=payload.category_id or original.category_id,
        amount=payload.amount if payload.amount is not None else original.amount,
        payment_method=payload.payment_method or original.payment_method,
        transaction_date=payload.transaction_date or original.transaction_date,
        reference_number=(
            payload.reference_number
            if payload.reference_number is not None
            else original.reference_number
        ),
        notes=payload.notes if payload.notes is not None else original.notes,
        replaces_contribution_id=original.id,
    )

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Replacement contribution conflict",
        )

    db.refresh(replacement)
    return _to_contribution_response(db, replacement)


# --- Receipts ---

@router.get("/receipts", response_model=list[ReceiptResponse])
def list_receipts(
    receipt_number: str | None = Query(default=None),
    current_user: User = Depends(require_roles(*FINANCE_READ_ROLES)),
    db: Session = Depends(get_db),
) -> list[Receipt]:
    stmt = (
        select(Receipt)
        .join(Contribution, Contribution.id == Receipt.contribution_id)
        .where(Receipt.church_id == current_user.church_id)
    )
    effective_branch = get_effective_branch_id(db, current_user)
    if effective_branch is not None:
        stmt = stmt.where(Contribution.branch_id == effective_branch)
    if receipt_number and receipt_number.strip():
        stmt = stmt.where(Receipt.receipt_number.ilike(f"%{receipt_number.strip()}%"))
    stmt = stmt.order_by(Receipt.created_at.desc())
    return list(db.scalars(stmt).all())


@router.get("/receipts/{receipt_id}", response_model=ReceiptResponse)
def get_receipt(
    receipt_id: uuid.UUID,
    current_user: User = Depends(require_roles(*FINANCE_READ_ROLES)),
    db: Session = Depends(get_db),
) -> Receipt:
    stmt = (
        select(Receipt)
        .join(Contribution, Contribution.id == Receipt.contribution_id)
        .where(
            Receipt.id == receipt_id,
            Receipt.church_id == current_user.church_id,
        )
    )
    effective_branch = get_effective_branch_id(db, current_user)
    if effective_branch is not None:
        stmt = stmt.where(Contribution.branch_id == effective_branch)
    receipt = db.scalar(stmt)
    if receipt is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Receipt not found")
    return receipt