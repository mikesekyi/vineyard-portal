from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from typing import Literal, Optional
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.database.connection import get_db
from app.models.audit import AuditLog
from app.models.church import Branch, Church, Role
from app.models.contribution import Contribution, ContributionCategory
from app.models.expense import Budget, BudgetLine, Expense, ExpenseCategory
from app.models.user import User
from app.security.dependencies import require_roles, require_writable_church_subscription

router = APIRouter(
    prefix="/api/budgets",
    tags=["Budgets & Variance"],
    dependencies=[Depends(require_writable_church_subscription)],
)

FINANCE_VIEW_ROLES = ("super_admin", "church_admin", "branch_admin", "treasurer", "auditor")
FINANCE_WRITE_ROLES = ("super_admin", "church_admin", "branch_admin", "treasurer")
CHURCH_WIDE_ROLES = {"super_admin", "church_admin"}

ZERO = Decimal("0.00")
TWO_DP = Decimal("0.01")


class BudgetLineInput(BaseModel):
    line_type: Literal["revenue", "expense"]
    contribution_category_id: Optional[uuid.UUID] = None
    expense_category_id: Optional[uuid.UUID] = None
    budgeted_amount: Decimal = Field(..., ge=ZERO)
    notes: Optional[str] = Field(default=None, max_length=500)

    @model_validator(mode="after")
    def validate_category_link(self) -> "BudgetLineInput":
        if self.line_type == "revenue":
            if not self.contribution_category_id or self.expense_category_id:
                raise ValueError(
                    "Revenue budget lines must set contribution_category_id and omit expense_category_id"
                )
        else:
            if not self.expense_category_id or self.contribution_category_id:
                raise ValueError(
                    "Expense budget lines must set expense_category_id and omit contribution_category_id"
                )
        return self


class BudgetCreateRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=160)
    branch_id: Optional[uuid.UUID] = None
    period_type: Literal["monthly", "quarterly", "yearly", "custom"] = "monthly"
    start_date: date
    end_date: date
    status: Literal["draft", "active", "closed"] = "active"
    notes: Optional[str] = None
    lines: list[BudgetLineInput] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_dates(self) -> "BudgetCreateRequest":
        if self.end_date < self.start_date:
            raise ValueError("end_date must be on or after start_date")
        return self


class BudgetUpdateRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=160)
    period_type: Optional[Literal["monthly", "quarterly", "yearly", "custom"]] = None
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    status: Optional[Literal["draft", "active", "closed"]] = None
    notes: Optional[str] = None
    lines: Optional[list[BudgetLineInput]] = None


def _fmt_money(value: Decimal) -> str:
    return str(Decimal(value).quantize(TWO_DP, rounding=ROUND_HALF_UP))


def _usage_pct(actual: Decimal, budgeted: Decimal) -> Optional[float]:
    if budgeted <= ZERO:
        return None
    pct = (actual / budgeted) * Decimal("100")
    return float(pct.quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))


def _get_user_role_name(db: Session, user: User) -> str:
    role = db.scalar(select(Role).where(Role.id == user.role_id))
    return (role.name if role else "").strip().lower()


def _resolve_effective_branch_id(
    db: Session,
    *,
    user: User,
    requested_branch_id: Optional[uuid.UUID],
) -> Optional[uuid.UUID]:
    role_name = _get_user_role_name(db, user)
    is_church_wide = role_name in CHURCH_WIDE_ROLES

    if not is_church_wide and user.branch_id is not None:
        if requested_branch_id is not None and requested_branch_id != user.branch_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only access budgets for your assigned branch",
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

    return None


def _validate_and_save_lines(
    db: Session,
    *,
    church_id: uuid.UUID,
    budget_id: uuid.UUID,
    lines: list[BudgetLineInput],
) -> None:
    rev_ids = {l.contribution_category_id for l in lines if l.contribution_category_id}
    exp_ids = {l.expense_category_id for l in lines if l.expense_category_id}

    if rev_ids:
        found_rev = set(
            db.scalars(
                select(ContributionCategory.id).where(
                    ContributionCategory.church_id == church_id,
                    ContributionCategory.id.in_(rev_ids),
                )
            ).all()
        )
        missing_rev = rev_ids - found_rev
        if missing_rev:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="One or more contribution categories do not belong to this church",
            )

    if exp_ids:
        found_exp = set(
            db.scalars(
                select(ExpenseCategory.id).where(
                    ExpenseCategory.church_id == church_id,
                    ExpenseCategory.id.in_(exp_ids),
                )
            ).all()
        )
        missing_exp = exp_ids - found_exp
        if missing_exp:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="One or more expense categories do not belong to this church",
            )

    db.query(BudgetLine).filter(BudgetLine.budget_id == budget_id).delete()
    for line in lines:
        db.add(
            BudgetLine(
                budget_id=budget_id,
                church_id=church_id,
                line_type=line.line_type,
                contribution_category_id=line.contribution_category_id,
                expense_category_id=line.expense_category_id,
                budgeted_amount=Decimal(line.budgeted_amount).quantize(TWO_DP),
                notes=line.notes.strip() if line.notes else None,
            )
        )


@router.get("/revenue-categories")
def list_revenue_categories(
    current_user: User = Depends(require_roles(*FINANCE_VIEW_ROLES)),
    db: Session = Depends(get_db),
) -> list[dict]:
    rows = db.scalars(
        select(ContributionCategory)
        .where(
            ContributionCategory.church_id == current_user.church_id,
            ContributionCategory.is_active.is_(True),
        )
        .order_by(ContributionCategory.name.asc())
    ).all()
    return [
        {
            "id": str(cat.id),
            "name": cat.name,
            "description": cat.description,
            "is_active": cat.is_active,
        }
        for cat in rows
    ]


@router.get("")
def list_budgets(
    branch_id: Optional[uuid.UUID] = Query(default=None),
    status_filter: Optional[str] = Query(default=None, alias="status", pattern="^(draft|active|closed)$"),
    current_user: User = Depends(require_roles(*FINANCE_VIEW_ROLES)),
    db: Session = Depends(get_db),
) -> list[dict]:
    effective_branch_id = _resolve_effective_branch_id(
        db, user=current_user, requested_branch_id=branch_id
    )

    stmt = (
        select(Budget, Branch)
        .outerjoin(Branch, Branch.id == Budget.branch_id)
        .where(Budget.church_id == current_user.church_id)
    )
    if effective_branch_id is not None:
        stmt = stmt.where(Budget.branch_id == effective_branch_id)
    if status_filter:
        stmt = stmt.where(Budget.status == status_filter)

    rows = db.execute(stmt.order_by(Budget.start_date.desc(), Budget.created_at.desc())).all()
    budget_ids = [b.id for b, _ in rows]
    lines_by_budget: dict[uuid.UUID, list[BudgetLine]] = {bid: [] for bid in budget_ids}
    if budget_ids:
        for line in db.scalars(select(BudgetLine).where(BudgetLine.budget_id.in_(budget_ids))).all():
            lines_by_budget[line.budget_id].append(line)

    result = []
    for budget, branch in rows:
        lines = lines_by_budget.get(budget.id, [])
        rev_total = sum(
            (Decimal(l.budgeted_amount) for l in lines if l.line_type == "revenue"), ZERO
        )
        exp_total = sum(
            (Decimal(l.budgeted_amount) for l in lines if l.line_type == "expense"), ZERO
        )
        result.append(
            {
                "id": str(budget.id),
                "name": budget.name,
                "branch_id": str(budget.branch_id) if budget.branch_id else None,
                "branch_name": branch.name if branch else "All Branches",
                "period_type": budget.period_type,
                "start_date": budget.start_date.isoformat(),
                "end_date": budget.end_date.isoformat(),
                "status": budget.status,
                "notes": budget.notes,
                "budgeted_revenue": _fmt_money(rev_total),
                "budgeted_expense": _fmt_money(exp_total),
                "budgeted_net": _fmt_money(rev_total - exp_total),
                "line_count": len(lines),
            }
        )
    return result


@router.post("", status_code=status.HTTP_201_CREATED)
def create_budget(
    payload: BudgetCreateRequest,
    current_user: User = Depends(require_roles(*FINANCE_WRITE_ROLES)),
    db: Session = Depends(get_db),
) -> dict:
    target_branch_id = _resolve_effective_branch_id(
        db, user=current_user, requested_branch_id=payload.branch_id
    )

    budget = Budget(
        church_id=current_user.church_id,
        branch_id=target_branch_id,
        name=payload.name.strip(),
        period_type=payload.period_type,
        start_date=payload.start_date,
        end_date=payload.end_date,
        status=payload.status,
        notes=payload.notes.strip() if payload.notes else None,
        created_by=current_user.id,
    )
    db.add(budget)
    db.flush()

    _validate_and_save_lines(
        db,
        church_id=current_user.church_id,
        budget_id=budget.id,
        lines=payload.lines,
    )

    db.add(
        AuditLog(
            church_id=current_user.church_id,
            branch_id=target_branch_id,
            user_id=current_user.id,
            action="budget.created",
            table_name="budgets",
            record_id=budget.id,
            new_value={
                "name": budget.name,
                "start_date": budget.start_date.isoformat(),
                "end_date": budget.end_date.isoformat(),
                "line_count": len(payload.lines),
            },
        )
    )
    db.commit()
    db.refresh(budget)
    return {"id": str(budget.id), "name": budget.name, "status": budget.status}


@router.patch("/{budget_id}")
def update_budget(
    budget_id: uuid.UUID,
    payload: BudgetUpdateRequest,
    current_user: User = Depends(require_roles(*FINANCE_WRITE_ROLES)),
    db: Session = Depends(get_db),
) -> dict:
    budget = db.scalar(
        select(Budget).where(Budget.id == budget_id, Budget.church_id == current_user.church_id)
    )
    if budget is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Budget not found")

    _resolve_effective_branch_id(db, user=current_user, requested_branch_id=budget.branch_id)

    new_start = payload.start_date or budget.start_date
    new_end = payload.end_date or budget.end_date
    if new_end < new_start:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="end_date must be on or after start_date",
        )

    if payload.name is not None:
        budget.name = payload.name.strip()
    if payload.period_type is not None:
        budget.period_type = payload.period_type
    budget.start_date = new_start
    budget.end_date = new_end
    if payload.status is not None:
        budget.status = payload.status
    if payload.notes is not None:
        budget.notes = payload.notes.strip() or None

    if payload.lines is not None:
        _validate_and_save_lines(
            db,
            church_id=current_user.church_id,
            budget_id=budget.id,
            lines=payload.lines,
        )

    db.commit()
    db.refresh(budget)
    return {"id": str(budget.id), "name": budget.name, "status": budget.status}


@router.get("/{budget_id}/variance")
def get_budget_variance(
    budget_id: uuid.UUID,
    as_of_date: Optional[date] = Query(default=None),
    current_user: User = Depends(require_roles(*FINANCE_VIEW_ROLES)),
    db: Session = Depends(get_db),
) -> dict:
    budget = db.scalar(
        select(Budget).where(Budget.id == budget_id, Budget.church_id == current_user.church_id)
    )
    if budget is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Budget not found")

    _resolve_effective_branch_id(db, user=current_user, requested_branch_id=budget.branch_id)

    church = db.scalar(select(Church).where(Church.id == current_user.church_id))
    currency = (church.currency if church and church.currency else "GHS").strip().upper()

    effective_end = min(as_of_date, budget.end_date) if as_of_date else budget.end_date
    is_period_completed = effective_end >= budget.end_date

    contrib_filters = [
        Contribution.church_id == current_user.church_id,
        Contribution.status == "posted",
        Contribution.transaction_date >= budget.start_date,
        Contribution.transaction_date <= effective_end,
    ]
    expense_filters = [
        Expense.church_id == current_user.church_id,
        Expense.status == "posted",
        Expense.expense_date >= budget.start_date,
        Expense.expense_date <= effective_end,
    ]
    if budget.branch_id is not None:
        contrib_filters.append(Contribution.branch_id == budget.branch_id)
        expense_filters.append(Expense.branch_id == budget.branch_id)

    rev_actual_rows = db.execute(
        select(Contribution.category_id, func.coalesce(func.sum(Contribution.amount), ZERO))
        .where(*contrib_filters)
        .group_by(Contribution.category_id)
    ).all()
    actual_rev_by_cat = {cat_id: Decimal(amt) for cat_id, amt in rev_actual_rows}

    exp_actual_rows = db.execute(
        select(Expense.expense_category_id, func.coalesce(func.sum(Expense.amount), ZERO))
        .where(*expense_filters, Expense.expense_category_id.is_not(None))
        .group_by(Expense.expense_category_id)
    ).all()
    actual_exp_by_cat = {cat_id: Decimal(amt) for cat_id, amt in exp_actual_rows}

    rev_names = dict(
        db.execute(
            select(ContributionCategory.id, ContributionCategory.name).where(
                ContributionCategory.church_id == current_user.church_id
            )
        ).all()
    )
    exp_names = dict(
        db.execute(
            select(ExpenseCategory.id, ExpenseCategory.name).where(
                ExpenseCategory.church_id == current_user.church_id
            )
        ).all()
    )

    lines = db.scalars(select(BudgetLine).where(BudgetLine.budget_id == budget.id)).all()

    revenue_rows = []
    expense_rows = []
    total_budgeted_rev = ZERO
    total_actual_rev = ZERO
    total_budgeted_exp = ZERO
    total_actual_exp = ZERO

    for line in lines:
        budgeted = Decimal(line.budgeted_amount)
        if line.line_type == "revenue":
            actual = actual_rev_by_cat.get(line.contribution_category_id, ZERO)
            variance = actual - budgeted  # positive = surplus, negative = shortfall
            pct = _usage_pct(actual, budgeted)
            total_budgeted_rev += budgeted
            total_actual_rev += actual
            revenue_rows.append(
                {
                    "line_id": str(line.id),
                    "category_id": str(line.contribution_category_id),
                    "category_name": rev_names.get(line.contribution_category_id, "Category"),
                    "budgeted": _fmt_money(budgeted),
                    "actual": _fmt_money(actual),
                    "variance": _fmt_money(variance),
                    "usage_pct": pct,
                    "status": "ahead" if actual >= budgeted and budgeted > ZERO else "in_progress",
                }
            )
        else:
            actual = actual_exp_by_cat.get(line.expense_category_id, ZERO)
            variance = budgeted - actual  # positive = under budget, negative = over budget
            pct = _usage_pct(actual, budgeted)
            total_budgeted_exp += budgeted
            total_actual_exp += actual
            row_status = "over_budget" if actual > budgeted else ("near_limit" if pct is not None and pct >= 85 else "on_track")
            expense_rows.append(
                {
                    "line_id": str(line.id),
                    "category_id": str(line.expense_category_id),
                    "category_name": exp_names.get(line.expense_category_id, "Category"),
                    "budgeted": _fmt_money(budgeted),
                    "actual": _fmt_money(actual),
                    "variance": _fmt_money(variance),
                    "usage_pct": pct,
                    "status": row_status,
                }
            )

    rev_variance = total_actual_rev - total_budgeted_rev
    exp_variance = total_budgeted_exp - total_actual_exp
    budgeted_net = total_budgeted_rev - total_budgeted_exp
    actual_net = total_actual_rev - total_actual_exp

    return {
        "budget": {
            "id": str(budget.id),
            "name": budget.name,
            "period_type": budget.period_type,
            "start_date": budget.start_date.isoformat(),
            "end_date": budget.end_date.isoformat(),
            "effective_end_date": effective_end.isoformat(),
            "is_period_completed": is_period_completed,
            "status": budget.status,
            "currency": currency,
        },
        "overview": {
            "budgeted_revenue": _fmt_money(total_budgeted_rev),
            "actual_revenue": _fmt_money(total_actual_rev),
            "revenue_variance": _fmt_money(rev_variance),
            "revenue_usage_pct": _usage_pct(total_actual_rev, total_budgeted_rev),
            "budgeted_expense": _fmt_money(total_budgeted_exp),
            "actual_expense": _fmt_money(total_actual_exp),
            "expense_variance": _fmt_money(exp_variance),
            "expense_usage_pct": _usage_pct(total_actual_exp, total_budgeted_exp),
            "budgeted_net": _fmt_money(budgeted_net),
            "actual_net": _fmt_money(actual_net),
            "net_variance": _fmt_money(actual_net - budgeted_net),
        },
        "revenue_lines": revenue_rows,
        "expense_lines": expense_rows,
    }