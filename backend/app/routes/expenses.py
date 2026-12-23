from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Optional
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.database.connection import get_db
from app.models.audit import AuditLog
from app.models.church import Branch, Church, Role
from app.models.contribution import Contribution
from app.models.expense import Expense, ExpenseCategory
from app.models.member import Department
from app.models.user import User
from app.security.dependencies import require_roles, require_writable_church_subscription

router = APIRouter(
    prefix="/api/expenses",
    tags=["Expenses & Finance"],
    dependencies=[Depends(require_writable_church_subscription)],
)

FINANCE_VIEW_ROLES = ("super_admin", "church_admin", "branch_admin", "treasurer", "auditor")
FINANCE_WRITE_ROLES = ("super_admin", "church_admin", "branch_admin", "treasurer")
CHURCH_WIDE_ROLES = {"super_admin", "church_admin"}


class ExpenseCategoryCreateRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    description: Optional[str] = Field(default=None, max_length=500)
    branch_id: Optional[uuid.UUID] = None
    is_active: bool = True


class ExpenseCategoryUpdateRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    description: Optional[str] = Field(default=None, max_length=500)
    is_active: Optional[bool] = None


class ExpenseCreateRequest(BaseModel):
    branch_id: Optional[uuid.UUID] = None
    department_id: Optional[uuid.UUID] = None
    expense_category_id: Optional[uuid.UUID] = None
    title: str = Field(..., min_length=1, max_length=200)
    payee_name: Optional[str] = Field(default=None, max_length=200)
    amount: Decimal = Field(..., gt=Decimal("0.00"))
    payment_method: str = Field(default="cash", min_length=1, max_length=40)
    expense_date: Optional[date] = None
    reference_number: Optional[str] = Field(default=None, max_length=120)
    notes: Optional[str] = None


class ExpenseVoidRequest(BaseModel):
    reason: str = Field(..., min_length=1, max_length=500)


def _get_user_role_name(db: Session, user: User) -> str:
    role = db.scalar(select(Role).where(Role.id == user.role_id))
    return (role.name if role else "").strip().lower()


def _resolve_effective_branch_id(
    db: Session,
    *,
    user: User,
    requested_branch_id: Optional[uuid.UUID],
    require_branch: bool = False,
) -> Optional[uuid.UUID]:
    role_name = _get_user_role_name(db, user)
    is_church_wide = role_name in CHURCH_WIDE_ROLES

    if not is_church_wide and user.branch_id is not None:
        if requested_branch_id is not None and requested_branch_id != user.branch_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only access finance records for your assigned branch",
            )
        target_branch_id = user.branch_id
    else:
        target_branch_id = requested_branch_id

    if target_branch_id is not None:
        branch = db.scalar(
            select(Branch).where(
                Branch.id == target_branch_id,
                Branch.church_id == user.church_id,
            )
        )
        if branch is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Branch not found in this church",
            )
        return branch.id

    if require_branch:
        main_branch = db.scalar(
            select(Branch)
            .where(Branch.church_id == user.church_id, Branch.status == "active")
            .order_by(Branch.is_main.desc(), Branch.name.asc())
        )
        if main_branch is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="No branch available for this expense",
            )
        return main_branch.id

    return None


def _normalize_method_key(raw_method: Optional[str]) -> str:
    cleaned = (raw_method or "cash").strip().lower().replace("-", "_").replace(" ", "_")
    if cleaned in ("momo", "mobile_money", "mobilemoney"):
        return "mobile_money"
    if cleaned in ("bank", "bank_transfer", "banktransfer", "transfer"):
        return "bank_transfer"
    if cleaned in ("cash",):
        return "cash"
    return cleaned or "other"


def _serialize_category(category: ExpenseCategory) -> dict:
    return {
        "id": str(category.id),
        "church_id": str(category.church_id),
        "branch_id": str(category.branch_id) if category.branch_id else None,
        "name": category.name,
        "description": category.description,
        "is_active": category.is_active,
        "created_at": category.created_at.isoformat(),
        "updated_at": category.updated_at.isoformat(),
    }


def _serialize_expense(
    expense: Expense,
    branch: Optional[Branch] = None,
    department: Optional[Department] = None,
    category: Optional[ExpenseCategory] = None,
) -> dict:
    return {
        "id": str(expense.id),
        "church_id": str(expense.church_id),
        "branch_id": str(expense.branch_id),
        "branch_name": branch.name if branch else None,
        "department_id": str(expense.department_id) if expense.department_id else None,
        "department_name": department.name if department else None,
        "expense_category_id": str(expense.expense_category_id) if expense.expense_category_id else None,
        "expense_category_name": category.name if category else None,
        "title": expense.title,
        "payee_name": expense.payee_name,
        "amount": str(Decimal(expense.amount).quantize(Decimal("0.01"))),
        "payment_method": expense.payment_method,
        "expense_date": expense.expense_date.isoformat(),
        "reference_number": expense.reference_number,
        "notes": expense.notes,
        "status": expense.status,
        "void_reason": expense.void_reason,
        "voided_by": str(expense.voided_by) if expense.voided_by else None,
        "voided_at": expense.voided_at.isoformat() if expense.voided_at else None,
        "recorded_by": str(expense.recorded_by) if expense.recorded_by else None,
        "created_at": expense.created_at.isoformat(),
        "updated_at": expense.updated_at.isoformat(),
    }


@router.get("/categories")
def list_expense_categories(
    include_inactive: bool = Query(default=False),
    current_user: User = Depends(require_roles(*FINANCE_VIEW_ROLES)),
    db: Session = Depends(get_db),
) -> list[dict]:
    stmt = select(ExpenseCategory).where(ExpenseCategory.church_id == current_user.church_id)
    if not include_inactive:
        stmt = stmt.where(ExpenseCategory.is_active.is_(True))
    rows = db.scalars(stmt.order_by(ExpenseCategory.name.asc())).all()
    return [_serialize_category(cat) for cat in rows]


@router.post("/categories", status_code=status.HTTP_201_CREATED)
def create_expense_category(
    payload: ExpenseCategoryCreateRequest,
    current_user: User = Depends(require_roles(*FINANCE_WRITE_ROLES)),
    db: Session = Depends(get_db),
) -> dict:
    clean_name = payload.name.strip()
    existing = db.scalar(
        select(ExpenseCategory).where(
            ExpenseCategory.church_id == current_user.church_id,
            func.lower(ExpenseCategory.name) == clean_name.lower(),
        )
    )
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An expense category with this name already exists",
        )

    target_branch_id = _resolve_effective_branch_id(
        db,
        user=current_user,
        requested_branch_id=payload.branch_id,
        require_branch=False,
    )

    category = ExpenseCategory(
        church_id=current_user.church_id,
        branch_id=target_branch_id,
        name=clean_name,
        description=payload.description.strip() if payload.description else None,
        is_active=payload.is_active,
    )
    db.add(category)
    db.flush()

    db.add(
        AuditLog(
            church_id=current_user.church_id,
            branch_id=target_branch_id,
            user_id=current_user.id,
            action="expense_category.created",
            table_name="expense_categories",
            record_id=category.id,
            new_value={"name": category.name, "is_active": category.is_active},
        )
    )
    db.commit()
    db.refresh(category)
    return _serialize_category(category)


@router.patch("/categories/{category_id}")
def update_expense_category(
    category_id: uuid.UUID,
    payload: ExpenseCategoryUpdateRequest,
    current_user: User = Depends(require_roles(*FINANCE_WRITE_ROLES)),
    db: Session = Depends(get_db),
) -> dict:
    category = db.scalar(
        select(ExpenseCategory).where(
            ExpenseCategory.id == category_id,
            ExpenseCategory.church_id == current_user.church_id,
        )
    )
    if category is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Expense category not found",
        )

    if payload.name is not None:
        clean_name = payload.name.strip()
        duplicate = db.scalar(
            select(ExpenseCategory).where(
                ExpenseCategory.church_id == current_user.church_id,
                func.lower(ExpenseCategory.name) == clean_name.lower(),
                ExpenseCategory.id != category.id,
            )
        )
        if duplicate is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="An expense category with this name already exists",
            )
        category.name = clean_name
    if payload.description is not None:
        category.description = payload.description.strip() or None
    if payload.is_active is not None:
        category.is_active = payload.is_active

    db.commit()
    db.refresh(category)
    return _serialize_category(category)


@router.get("/summary")
def get_finance_summary(
    branch_id: Optional[uuid.UUID] = Query(default=None),
    current_user: User = Depends(require_roles(*FINANCE_VIEW_ROLES)),
    db: Session = Depends(get_db),
) -> dict:
    effective_branch_id = _resolve_effective_branch_id(
        db,
        user=current_user,
        requested_branch_id=branch_id,
        require_branch=False,
    )

    church = db.scalar(select(Church).where(Church.id == current_user.church_id))
    default_currency = (
        church.currency.strip().upper()
        if church and getattr(church, "currency", None)
        else "GHS"
    )
    branch_name: Optional[str] = None
    currency = default_currency
    if effective_branch_id is not None:
        branch = db.scalar(select(Branch).where(Branch.id == effective_branch_id))
        if branch:
            branch_name = branch.name
            currency = (branch.currency or default_currency).strip().upper()

    contrib_filters = [
        Contribution.church_id == current_user.church_id,
        Contribution.status == "posted",
    ]
    expense_filters = [
        Expense.church_id == current_user.church_id,
    ]
    if effective_branch_id is not None:
        contrib_filters.append(Contribution.branch_id == effective_branch_id)
        expense_filters.append(Expense.branch_id == effective_branch_id)

    method_rows = db.execute(
        select(
            Contribution.payment_method,
            func.coalesce(func.sum(Contribution.amount), Decimal("0.00")),
            func.count(Contribution.id),
        )
        .where(*contrib_filters)
        .group_by(Contribution.payment_method)
    ).all()

    asset_totals: dict[str, Decimal] = {
        "cash": Decimal("0.00"),
        "mobile_money": Decimal("0.00"),
        "bank_transfer": Decimal("0.00"),
    }
    asset_counts: dict[str, int] = {
        "cash": 0,
        "mobile_money": 0,
        "bank_transfer": 0,
    }
    other_assets: list[dict] = []

    total_inflow = Decimal("0.00")
    for raw_method, amt_sum, tx_count in method_rows:
        amt = Decimal(amt_sum or Decimal("0.00"))
        cnt = int(tx_count or 0)
        total_inflow += amt
        key = _normalize_method_key(raw_method)
        if key in asset_totals:
            asset_totals[key] += amt
            asset_counts[key] += cnt
        else:
            other_assets.append(
                {
                    "key": key,
                    "label": (raw_method or "Other").replace("_", " ").title(),
                    "amount": str(amt.quantize(Decimal("0.01"))),
                    "count": cnt,
                }
            )

    posted_expense_total, posted_expense_count = db.execute(
        select(
            func.coalesce(func.sum(Expense.amount), Decimal("0.00")),
            func.count(Expense.id),
        ).where(*expense_filters, Expense.status == "posted")
    ).one()

    voided_expense_total, voided_expense_count = db.execute(
        select(
            func.coalesce(func.sum(Expense.amount), Decimal("0.00")),
            func.count(Expense.id),
        ).where(*expense_filters, Expense.status == "voided")
    ).one()

    total_outflow = Decimal(posted_expense_total or Decimal("0.00"))
    current_balance = total_inflow - total_outflow

    assets_list = [
        {
            "key": "cash",
            "label": "Cash",
            "amount": str(asset_totals["cash"].quantize(Decimal("0.01"))),
            "count": asset_counts["cash"],
        },
        {
            "key": "mobile_money",
            "label": "Mobile Money (MoMo)",
            "amount": str(asset_totals["mobile_money"].quantize(Decimal("0.01"))),
            "count": asset_counts["mobile_money"],
        },
        {
            "key": "bank_transfer",
            "label": "Bank",
            "amount": str(asset_totals["bank_transfer"].quantize(Decimal("0.01"))),
            "count": asset_counts["bank_transfer"],
        },
        *other_assets,
    ]

    return {
        "currency": currency,
        "branch_id": str(effective_branch_id) if effective_branch_id else None,
        "branch_name": branch_name,
        "assets": assets_list,
        "cash_total": str(asset_totals["cash"].quantize(Decimal("0.01"))),
        "momo_total": str(asset_totals["mobile_money"].quantize(Decimal("0.01"))),
        "bank_total": str(asset_totals["bank_transfer"].quantize(Decimal("0.01"))),
        "total_inflow": str(total_inflow.quantize(Decimal("0.01"))),
        "total_outflow": str(total_outflow.quantize(Decimal("0.01"))),
        "expenses_total": str(total_outflow.quantize(Decimal("0.01"))),
        "expenses_count": int(posted_expense_count or 0),
        "voided_expenses_total": str(Decimal(voided_expense_total or Decimal("0.00")).quantize(Decimal("0.01"))),
        "voided_expenses_count": int(voided_expense_count or 0),
        "current_balance": str(current_balance.quantize(Decimal("0.01"))),
    }


@router.get("")
def list_expenses(
    branch_id: Optional[uuid.UUID] = Query(default=None),
    expense_category_id: Optional[uuid.UUID] = Query(default=None),
    status_filter: Optional[str] = Query(default=None, alias="status", pattern="^(posted|voided)$"),
    current_user: User = Depends(require_roles(*FINANCE_VIEW_ROLES)),
    db: Session = Depends(get_db),
) -> list[dict]:
    effective_branch_id = _resolve_effective_branch_id(
        db,
        user=current_user,
        requested_branch_id=branch_id,
        require_branch=False,
    )

    stmt = (
        select(Expense, Branch, Department, ExpenseCategory)
        .outerjoin(Branch, Branch.id == Expense.branch_id)
        .outerjoin(Department, Department.id == Expense.department_id)
        .outerjoin(ExpenseCategory, ExpenseCategory.id == Expense.expense_category_id)
        .where(Expense.church_id == current_user.church_id)
    )
    if effective_branch_id is not None:
        stmt = stmt.where(Expense.branch_id == effective_branch_id)
    if expense_category_id is not None:
        stmt = stmt.where(Expense.expense_category_id == expense_category_id)
    if status_filter:
        stmt = stmt.where(Expense.status == status_filter)

    rows = db.execute(stmt.order_by(Expense.expense_date.desc(), Expense.created_at.desc())).all()
    return [_serialize_expense(exp, br, dept, cat) for exp, br, dept, cat in rows]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_expense(
    payload: ExpenseCreateRequest,
    current_user: User = Depends(require_roles(*FINANCE_WRITE_ROLES)),
    db: Session = Depends(get_db),
) -> dict:
    target_branch_id = _resolve_effective_branch_id(
        db,
        user=current_user,
        requested_branch_id=payload.branch_id,
        require_branch=True,
    )

    dept: Optional[Department] = None
    if payload.department_id is not None:
        dept = db.scalar(
            select(Department).where(
                Department.id == payload.department_id,
                Department.church_id == current_user.church_id,
            )
        )
        if dept is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Department not found in this church",
            )

    category: Optional[ExpenseCategory] = None
    if payload.expense_category_id is not None:
        category = db.scalar(
            select(ExpenseCategory).where(
                ExpenseCategory.id == payload.expense_category_id,
                ExpenseCategory.church_id == current_user.church_id,
            )
        )
        if category is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Expense category not found in this church",
            )

    clean_method = payload.payment_method.strip().lower().replace(" ", "_") or "cash"
    exp_date = payload.expense_date or date.today()
    quantized_amount = Decimal(payload.amount).quantize(Decimal("0.01"))

    expense = Expense(
        church_id=current_user.church_id,
        branch_id=target_branch_id,
        department_id=dept.id if dept else None,
        expense_category_id=category.id if category else None,
        title=payload.title.strip(),
        payee_name=payload.payee_name.strip() if payload.payee_name else None,
        amount=quantized_amount,
        payment_method=clean_method,
        expense_date=exp_date,
        reference_number=payload.reference_number.strip() if payload.reference_number else None,
        notes=payload.notes.strip() if payload.notes else None,
        status="posted",
        recorded_by=current_user.id,
    )
    db.add(expense)
    db.flush()

    db.add(
        AuditLog(
            church_id=current_user.church_id,
            branch_id=target_branch_id,
            user_id=current_user.id,
            action="expense.created",
            table_name="expenses",
            record_id=expense.id,
            new_value={
                "title": expense.title,
                "amount": str(quantized_amount),
                "payment_method": expense.payment_method,
                "expense_date": exp_date.isoformat(),
                "expense_category_id": str(category.id) if category else None,
            },
        )
    )
    db.commit()
    db.refresh(expense)

    branch = db.scalar(select(Branch).where(Branch.id == expense.branch_id))
    return _serialize_expense(expense, branch, dept, category)


@router.post("/{expense_id}/void")
def void_expense(
    expense_id: uuid.UUID,
    payload: ExpenseVoidRequest,
    current_user: User = Depends(require_roles(*FINANCE_WRITE_ROLES)),
    db: Session = Depends(get_db),
) -> dict:
    expense = db.scalar(
        select(Expense).where(
            Expense.id == expense_id,
            Expense.church_id == current_user.church_id,
        )
    )
    if expense is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Expense not found",
        )

    _resolve_effective_branch_id(
        db,
        user=current_user,
        requested_branch_id=expense.branch_id,
        require_branch=False,
    )

    if expense.status == "voided":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Expense is already voided",
        )

    now = datetime.now(timezone.utc)
    old_status = expense.status
    expense.status = "voided"
    expense.void_reason = payload.reason.strip()
    expense.voided_by = current_user.id
    expense.voided_at = now

    db.add(
        AuditLog(
            church_id=current_user.church_id,
            branch_id=expense.branch_id,
            user_id=current_user.id,
            action="expense.voided",
            table_name="expenses",
            record_id=expense.id,
            old_value={"status": old_status},
            new_value={"status": "voided", "void_reason": expense.void_reason},
        )
    )
    db.commit()
    db.refresh(expense)

    branch = db.scalar(select(Branch).where(Branch.id == expense.branch_id))
    dept = (
        db.scalar(select(Department).where(Department.id == expense.department_id))
        if expense.department_id
        else None
    )
    category = (
        db.scalar(select(ExpenseCategory).where(ExpenseCategory.id == expense.expense_category_id))
        if expense.expense_category_id
        else None
    )
    return _serialize_expense(expense, branch, dept, category)