from typing import Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.database.connection import get_db
from app.models.asset import Asset, AssetCategory, AssetLog
from app.models.audit import AuditLog
from app.models.church import Branch, Role
from app.models.member import Department, Member
from app.models.user import User
from app.schemas.asset import (
    AssetCategoryCreate,
    AssetCategoryResponse,
    AssetCreate,
    AssetLogCreate,
    AssetLogResponse,
    AssetResponse,
    AssetUpdate,
)
from app.security.dependencies import (
    get_current_user,
    require_writable_church_subscription,
)
from app.security.permissions import get_effective_branch_id

router = APIRouter(
    prefix="/api/assets",
    tags=["Asset Registry"],
    dependencies=[Depends(require_writable_church_subscription)],
)

ASSET_READ_ROLES = {
    "super_admin",
    "church_admin",
    "branch_admin",
    "treasurer",
    "auditor",
}
ASSET_WRITE_ROLES = {
    "super_admin",
    "church_admin",
    "branch_admin",
    "treasurer",
}


def _get_role_name(db: Session, user: User) -> str:
    if getattr(user, "role", None) and getattr(user.role, "name", None):
        return str(user.role.name).strip().lower()
    if getattr(user, "role_id", None):
        role = db.scalar(select(Role).where(Role.id == user.role_id))
        if role and role.name:
            return str(role.name).strip().lower()
    return ""


def _require_asset_read(db: Session, user: User) -> str:
    role_name = _get_role_name(db, user)
    if role_name not in ASSET_READ_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Insufficient permissions to view assets.",
        )
    return role_name


def _require_asset_write(db: Session, user: User) -> str:
    role_name = _get_role_name(db, user)
    if role_name not in ASSET_WRITE_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Insufficient permissions to manage assets.",
        )
    return role_name


def _resolve_branch_filter(
    db: Session, user: User, requested_branch_id: UUID | None
) -> UUID | None:
    effective_branch = get_effective_branch_id(db, user)
    if effective_branch is not None:
        if requested_branch_id is not None and requested_branch_id != effective_branch:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access to assets for another branch is not permitted.",
            )
        return effective_branch
    return requested_branch_id


def _enforce_branch_access(db: Session, user: User, target_branch_id: UUID) -> None:
    effective_branch = get_effective_branch_id(db, user)
    if effective_branch is not None and target_branch_id != effective_branch:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only manage assets in your assigned branch.",
        )


def _validate_asset_relations(
    db: Session,
    church_id: UUID,
    branch_id: UUID,
    category_id: UUID | None,
    department_id: UUID | None,
    assigned_member_id: UUID | None,
) -> None:
    branch = db.scalar(
        select(Branch).where(Branch.id == branch_id, Branch.church_id == church_id)
    )
    if not branch:
        raise HTTPException(status_code=404, detail="Branch not found.")

    if category_id is not None:
        cat = db.scalar(
            select(AssetCategory).where(
                AssetCategory.id == category_id, AssetCategory.church_id == church_id
            )
        )
        if not cat:
            raise HTTPException(status_code=404, detail="Asset category not found.")

    if department_id is not None:
        dept = db.scalar(
            select(Department).where(
                Department.id == department_id,
                Department.church_id == church_id,
                Department.branch_id == branch_id,
            )
        )
        if not dept:
            raise HTTPException(
                status_code=400,
                detail="Department does not exist or belongs to a different branch.",
            )

    if assigned_member_id is not None:
        member = db.scalar(
            select(Member).where(
                Member.id == assigned_member_id,
                Member.church_id == church_id,
                Member.branch_id == branch_id,
            )
        )
        if not member:
            raise HTTPException(
                status_code=400,
                detail="Assigned member does not exist or belongs to a different branch.",
            )


def _serialize_asset(db: Session, asset: Asset) -> AssetResponse:
    branch = db.scalar(select(Branch).where(Branch.id == asset.branch_id))
    category = (
        db.scalar(select(AssetCategory).where(AssetCategory.id == asset.category_id))
        if asset.category_id
        else None
    )
    dept = (
        db.scalar(select(Department).where(Department.id == asset.department_id))
        if asset.department_id
        else None
    )
    member = (
        db.scalar(select(Member).where(Member.id == asset.assigned_member_id))
        if asset.assigned_member_id
        else None
    )
    return AssetResponse(
        id=asset.id,
        church_id=asset.church_id,
        branch_id=asset.branch_id,
        branch_name=branch.name if branch else None,
        category_id=asset.category_id,
        category_name=category.name if category else None,
        department_id=asset.department_id,
        department_name=dept.name if dept else None,
        assigned_member_id=asset.assigned_member_id,
        assigned_member_name=(
            f"{member.first_name} {member.last_name}".strip() if member else None
        ),
        name=asset.name,
        asset_tag=asset.asset_tag,
        serial_number=asset.serial_number,
        location_detail=asset.location_detail,
        condition=asset.condition,
        status=asset.status,
        quantity=asset.quantity,
        purchase_date=asset.purchase_date,
        purchase_cost=asset.purchase_cost,
        currency=asset.currency or (branch.currency if branch else "GHS"),
        warranty_expiry=asset.warranty_expiry,
        notes=asset.notes,
        created_at=asset.created_at,
        updated_at=asset.updated_at,
    )


def _serialize_log(db: Session, log: AssetLog) -> AssetLogResponse:
    dept = (
        db.scalar(select(Department).where(Department.id == log.to_department_id))
        if log.to_department_id
        else None
    )
    member = (
        db.scalar(select(Member).where(Member.id == log.to_member_id))
        if log.to_member_id
        else None
    )
    return AssetLogResponse(
        id=log.id,
        asset_id=log.asset_id,
        branch_id=log.branch_id,
        action=log.action,
        condition_after=log.condition_after,
        status_after=log.status_after,
        to_department_id=log.to_department_id,
        to_department_name=dept.name if dept else None,
        to_member_id=log.to_member_id,
        to_member_name=(
            f"{member.first_name} {member.last_name}".strip() if member else None
        ),
        recorded_by_user_id=log.recorded_by_user_id,
        cost=log.cost,
        notes=log.notes,
        logged_at=log.logged_at,
    )


@router.get("/categories", response_model=list[AssetCategoryResponse])
def list_asset_categories(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_asset_read(db, current_user)
    rows = db.scalars(
        select(AssetCategory)
        .where(AssetCategory.church_id == current_user.church_id)
        .order_by(AssetCategory.name.asc())
    ).all()
    return list(rows)


@router.post(
    "/categories",
    response_model=AssetCategoryResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_asset_category(
    payload: AssetCategoryCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_asset_write(db, current_user)
    clean_name = payload.name.strip()
    existing = db.scalar(
        select(AssetCategory).where(
            AssetCategory.church_id == current_user.church_id,
            AssetCategory.name.ilike(clean_name),
        )
    )
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An asset category with that name already exists.",
        )

    cat = AssetCategory(
        church_id=current_user.church_id,
        name=clean_name,
        description=payload.description.strip() if payload.description else None,
    )
    db.add(cat)
    db.flush()
    db.add(
        AuditLog(
            church_id=current_user.church_id,
            user_id=current_user.id,
            action="asset_category.created",
            table_name="asset_categories",
            record_id=cat.id,
            new_value={"name": cat.name},
        )
    )
    db.commit()
    db.refresh(cat)
    return cat


@router.get("/summary")
def get_assets_summary(
    branch_id: Optional[UUID] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_asset_read(db, current_user)
    target_branch = _resolve_branch_filter(db, current_user, branch_id)

    q = select(Asset).where(Asset.church_id == current_user.church_id)
    if target_branch is not None:
        q = q.filter(Asset.branch_id == target_branch)

    items = list(db.scalars(q).all())
    total_items = sum(int(a.quantity or 1) for a in items)
    total_records = len(items)
    active_count = sum(1 for a in items if a.status == "active")
    in_repair_count = sum(
        1 for a in items if a.status == "in_repair" or a.condition in ("needs_repair", "damaged")
    )
    disposed_count = sum(1 for a in items if a.status in ("disposed", "retired", "missing"))
    total_value = sum((a.purchase_cost or 0) * int(a.quantity or 1) for a in items)

    return {
        "total_records": total_records,
        "total_units": total_items,
        "active_count": active_count,
        "needs_attention_count": in_repair_count,
        "retired_or_disposed_count": disposed_count,
        "total_purchase_value": float(total_value),
    }


@router.get("", response_model=list[AssetResponse])
def list_assets(
    branch_id: Optional[UUID] = Query(default=None),
    category_id: Optional[UUID] = Query(default=None),
    department_id: Optional[UUID] = Query(default=None),
    status_filter: Optional[str] = Query(default=None, alias="status"),
    condition: Optional[str] = Query(default=None),
    q: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_asset_read(db, current_user)
    target_branch = _resolve_branch_filter(db, current_user, branch_id)

    stmt = select(Asset).where(Asset.church_id == current_user.church_id)
    if target_branch is not None:
        stmt = stmt.where(Asset.branch_id == target_branch)
    if category_id is not None:
        stmt = stmt.where(Asset.category_id == category_id)
    if department_id is not None:
        stmt = stmt.where(Asset.department_id == department_id)
    if status_filter:
        stmt = stmt.where(Asset.status == status_filter.strip().lower())
    if condition:
        stmt = stmt.where(Asset.condition == condition.strip().lower())
    if q and q.strip():
        pattern = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                Asset.name.ilike(pattern),
                Asset.asset_tag.ilike(pattern),
                Asset.serial_number.ilike(pattern),
                Asset.location_detail.ilike(pattern),
            )
        )

    assets = db.scalars(stmt.order_by(Asset.created_at.desc())).all()
    return [_serialize_asset(db, a) for a in assets]


@router.post("", response_model=AssetResponse, status_code=status.HTTP_201_CREATED)
def create_asset(
    payload: AssetCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_asset_write(db, current_user)
    _enforce_branch_access(db, current_user, payload.branch_id)
    _validate_asset_relations(
        db,
        current_user.church_id,
        payload.branch_id,
        payload.category_id,
        payload.department_id,
        payload.assigned_member_id,
    )

    clean_tag = payload.asset_tag.strip() if payload.asset_tag else None
    if clean_tag:
        dup = db.scalar(
            select(Asset).where(
                Asset.church_id == current_user.church_id,
                Asset.asset_tag == clean_tag,
            )
        )
        if dup:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Asset tag '{clean_tag}' is already in use.",
            )

    asset = Asset(
        church_id=current_user.church_id,
        branch_id=payload.branch_id,
        category_id=payload.category_id,
        department_id=payload.department_id,
        assigned_member_id=payload.assigned_member_id,
        name=payload.name.strip(),
        asset_tag=clean_tag,
        serial_number=payload.serial_number.strip() if payload.serial_number else None,
        location_detail=payload.location_detail.strip() if payload.location_detail else None,
        condition=payload.condition,
        status=payload.status,
        quantity=payload.quantity,
        purchase_date=payload.purchase_date,
        purchase_cost=payload.purchase_cost,
        currency=payload.currency.strip().upper() if payload.currency else None,
        warranty_expiry=payload.warranty_expiry,
        notes=payload.notes.strip() if payload.notes else None,
    )
    db.add(asset)
    db.flush()

    db.add(
        AssetLog(
            church_id=current_user.church_id,
            branch_id=asset.branch_id,
            asset_id=asset.id,
            action="registered",
            condition_after=asset.condition,
            status_after=asset.status,
            to_department_id=asset.department_id,
            to_member_id=asset.assigned_member_id,
            recorded_by_user_id=current_user.id,
            cost=asset.purchase_cost,
            notes=f"Registered asset '{asset.name}'",
        )
    )
    db.add(
        AuditLog(
            church_id=current_user.church_id,
            user_id=current_user.id,
            action="asset.created",
            table_name="assets",
            record_id=asset.id,
            new_value={
                "name": asset.name,
                "asset_tag": asset.asset_tag,
                "branch_id": str(asset.branch_id),
                "status": asset.status,
            },
        )
    )
    db.commit()
    db.refresh(asset)
    return _serialize_asset(db, asset)


@router.patch("/{asset_id}", response_model=AssetResponse)
def update_asset(
    asset_id: UUID,
    payload: AssetUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_asset_write(db, current_user)
    asset = db.scalar(
        select(Asset).where(Asset.id == asset_id, Asset.church_id == current_user.church_id)
    )
    if not asset:
        raise HTTPException(status_code=404, detail="Asset not found.")

    _enforce_branch_access(db, current_user, asset.branch_id)
    updates = payload.model_dump(exclude_unset=True)

    next_cat = updates.get("category_id", asset.category_id)
    next_dept = updates.get("department_id", asset.department_id)
    next_mem = updates.get("assigned_member_id", asset.assigned_member_id)
    _validate_asset_relations(
        db, current_user.church_id, asset.branch_id, next_cat, next_dept, next_mem
    )

    if "asset_tag" in updates and updates["asset_tag"]:
        clean_tag = updates["asset_tag"].strip()
        dup = db.scalar(
            select(Asset).where(
                Asset.church_id == current_user.church_id,
                Asset.asset_tag == clean_tag,
                Asset.id != asset.id,
            )
        )
        if dup:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Asset tag '{clean_tag}' is already in use.",
            )
        updates["asset_tag"] = clean_tag

    for field, val in updates.items():
        if isinstance(val, str) and field in ("name", "serial_number", "location_detail", "notes"):
            val = val.strip() or None
        if field == "currency" and isinstance(val, str):
            val = val.strip().upper()
        setattr(asset, field, val)

    db.add(
        AssetLog(
            church_id=current_user.church_id,
            branch_id=asset.branch_id,
            asset_id=asset.id,
            action="updated",
            condition_after=asset.condition,
            status_after=asset.status,
            to_department_id=asset.department_id,
            to_member_id=asset.assigned_member_id,
            recorded_by_user_id=current_user.id,
            notes="Updated asset details",
        )
    )
    db.add(
        AuditLog(
            church_id=current_user.church_id,
            user_id=current_user.id,
            action="asset.updated",
            table_name="assets",
            record_id=asset.id,
            new_value={k: str(v) if isinstance(v, UUID) else v for k, v in updates.items()},
        )
    )
    db.commit()
    db.refresh(asset)
    return _serialize_asset(db, asset)


@router.get("/{asset_id}/logs", response_model=list[AssetLogResponse])
def list_asset_logs(
    asset_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_asset_read(db, current_user)
    asset = db.scalar(
        select(Asset).where(Asset.id == asset_id, Asset.church_id == current_user.church_id)
    )
    if not asset:
        raise HTTPException(status_code=404, detail="Asset not found.")
    _enforce_branch_access(db, current_user, asset.branch_id)

    logs = db.scalars(
        select(AssetLog)
        .where(AssetLog.asset_id == asset.id, AssetLog.church_id == current_user.church_id)
        .order_by(AssetLog.logged_at.desc())
    ).all()
    return [_serialize_log(db, entry) for entry in logs]


@router.post("/{asset_id}/logs", response_model=AssetLogResponse, status_code=status.HTTP_201_CREATED)
def add_asset_log(
    asset_id: UUID,
    payload: AssetLogCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_asset_write(db, current_user)
    asset = db.scalar(
        select(Asset).where(Asset.id == asset_id, Asset.church_id == current_user.church_id)
    )
    if not asset:
        raise HTTPException(status_code=404, detail="Asset not found.")
    _enforce_branch_access(db, current_user, asset.branch_id)

    _validate_asset_relations(
        db,
        current_user.church_id,
        asset.branch_id,
        asset.category_id,
        payload.to_department_id,
        payload.to_member_id,
    )

    if payload.condition_after:
        asset.condition = payload.condition_after
    if payload.status_after:
        asset.status = payload.status_after
    if payload.to_department_id is not None:
        asset.department_id = payload.to_department_id
    if payload.to_member_id is not None:
        asset.assigned_member_id = payload.to_member_id

    entry = AssetLog(
        church_id=current_user.church_id,
        branch_id=asset.branch_id,
        asset_id=asset.id,
        action=payload.action.strip().lower(),
        condition_after=asset.condition,
        status_after=asset.status,
        to_department_id=payload.to_department_id,
        to_member_id=payload.to_member_id,
        recorded_by_user_id=current_user.id,
        cost=payload.cost,
        notes=payload.notes.strip() if payload.notes else None,
    )
    db.add(entry)
    db.flush()
    db.add(
        AuditLog(
            church_id=current_user.church_id,
            user_id=current_user.id,
            action=f"asset.{entry.action}",
            table_name="asset_logs",
            record_id=entry.id,
            new_value={
                "asset_id": str(asset.id),
                "action": entry.action,
                "status_after": entry.status_after,
                "condition_after": entry.condition_after,
            },
        )
    )
    db.commit()
    db.refresh(entry)
    return _serialize_log(db, entry)