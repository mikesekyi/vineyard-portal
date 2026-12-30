import logging
from typing import Optional
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.database.connection import get_db
from app.models.announcement import Announcement, AnnouncementComment, AnnouncementLike
from app.models.audit import AuditLog
from app.models.church import Branch, Role
from app.models.member import Department, Member, MemberDepartment
from app.models.user import User
from app.security.dependencies import (
    get_current_user,
    require_writable_church_subscription,
)
from app.security.permissions import get_effective_branch_id
from app.services.push_notifications import notify_church_subscribers

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/api/announcements",
    tags=["Newsletter & Announcements"],
    dependencies=[Depends(require_writable_church_subscription)],
)

EDITOR_ROLES = ("super_admin", "church_admin", "branch_admin")
DEPT_LEADER_ROLES = ("hod", "assistant_hod")


class AnnouncementCreate(BaseModel):
    branch_id: Optional[uuid.UUID] = None
    department_id: Optional[uuid.UUID] = None
    category: str = Field(
        default="announcement",
        pattern="^(announcement|scripture|flier|newsletter)$",
    )
    title: str = Field(..., min_length=2, max_length=200)
    scripture_reference: Optional[str] = Field(default=None, max_length=120)
    scripture_text: Optional[str] = None
    flier_url: Optional[str] = None
    body: str = Field(..., min_length=1)


class AnnouncementUpdate(BaseModel):
    branch_id: Optional[uuid.UUID] = None
    department_id: Optional[uuid.UUID] = None
    category: Optional[str] = Field(
        default=None,
        pattern="^(announcement|scripture|flier|newsletter)$",
    )
    title: Optional[str] = Field(default=None, min_length=2, max_length=200)
    scripture_reference: Optional[str] = Field(default=None, max_length=120)
    scripture_text: Optional[str] = None
    flier_url: Optional[str] = None
    body: Optional[str] = Field(default=None, min_length=1)


class CommentCreate(BaseModel):
    content: str = Field(..., min_length=1, max_length=2000)


def _get_user_role_name(db: Session, user: User) -> str:
    if getattr(user, "role", None) and getattr(user.role, "name", None):
        return str(user.role.name).strip().lower()
    if getattr(user, "role_id", None):
        role = db.scalar(select(Role).where(Role.id == user.role_id))
        if role and role.name:
            return str(role.name).strip().lower()
    return ""


def _user_department_links(
    db: Session, current_user: User
) -> list[MemberDepartment]:
    member = db.scalar(
        select(Member).where(
            Member.user_id == current_user.id,
            Member.church_id == current_user.church_id,
        )
    )
    if member is None:
        return []
    return list(
        db.scalars(
            select(MemberDepartment).where(
                MemberDepartment.member_id == member.id,
                MemberDepartment.church_id == current_user.church_id,
            )
        ).all()
    )


def _enforce_branch_access(
    db: Session,
    current_user: User,
    post_branch_id: Optional[uuid.UUID],
) -> None:
    effective_branch = get_effective_branch_id(db, current_user)
    if (
        effective_branch is not None
        and post_branch_id is not None
        and post_branch_id != effective_branch
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access to announcements for another branch is not permitted",
        )


def _enforce_department_read_access(
    db: Session,
    current_user: User,
    department_id: Optional[uuid.UUID],
) -> None:
    if department_id is None:
        return
    role_name = _get_user_role_name(db, current_user)
    if role_name in EDITOR_ROLES:
        return
    dept_ids = {link.department_id for link in _user_department_links(db, current_user)}
    if department_id not in dept_ids:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not belong to this department",
        )


def _can_manage_announcement(
    db: Session,
    current_user: User,
    department_id: Optional[uuid.UUID],
    branch_id: Optional[uuid.UUID] = None,
) -> bool:
    _enforce_branch_access(db, current_user, branch_id)
    role_name = _get_user_role_name(db, current_user)
    if role_name in EDITOR_ROLES:
        return True

    if department_id is None:
        return False

    for link in _user_department_links(db, current_user):
        if link.department_id == department_id:
            return str(link.role or "").strip().lower() in DEPT_LEADER_ROLES

    return False


def _author_name_map(db: Session, church_id: uuid.UUID) -> dict[uuid.UUID, str]:
    users = list(db.scalars(select(User).where(User.church_id == church_id)).all())
    return {
        u.id: (u.full_name or u.email or u.phone or "Church Member") for u in users
    }


def _department_name_map(db: Session, church_id: uuid.UUID) -> dict[uuid.UUID, str]:
    depts = list(
        db.scalars(select(Department).where(Department.church_id == church_id)).all()
    )
    return {d.id: d.name for d in depts}


def _serialize_announcement(
    post: Announcement,
    current_user_id: uuid.UUID,
    user_names: dict[uuid.UUID, str],
    dept_names: dict[uuid.UUID, str],
) -> dict:
    liked_by_me = any(lk.user_id == current_user_id for lk in post.likes)
    return {
        "id": str(post.id),
        "church_id": str(post.church_id),
        "branch_id": str(post.branch_id) if post.branch_id else None,
        "department_id": str(post.department_id) if post.department_id else None,
        "department_name": (
            dept_names.get(post.department_id) if post.department_id else None
        ),
        "author_id": str(post.author_id) if post.author_id else None,
        "author_name": (
            user_names.get(post.author_id, "Church Admin")
            if post.author_id
            else "Church Admin"
        ),
        "category": post.category,
        "title": post.title,
        "scripture_reference": post.scripture_reference,
        "scripture_text": post.scripture_text,
        "flier_url": post.flier_url,
        "body": post.body,
        "likes_count": len(post.likes),
        "liked_by_me": liked_by_me,
        "comments": [
            {
                "id": str(c.id),
                "user_id": str(c.user_id) if c.user_id else None,
                "author_name": c.author_name,
                "content": c.content,
                "created_at": c.created_at.isoformat(),
            }
            for c in post.comments
        ],
        "created_at": post.created_at.isoformat(),
        "updated_at": post.updated_at.isoformat(),
    }


@router.get("")
def list_announcements(
    branch_id: Optional[uuid.UUID] = Query(default=None),
    department_id: Optional[uuid.UUID] = Query(default=None),
    scope: Optional[str] = Query(
        default=None, pattern="^(all|church|department)$"
    ),
    category: Optional[str] = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict]:
    effective_branch = get_effective_branch_id(db, current_user)
    if (
        effective_branch is not None
        and branch_id is not None
        and branch_id != effective_branch
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access to announcements for another branch is not permitted",
        )

    target_branch = effective_branch if effective_branch is not None else branch_id
    role_name = _get_user_role_name(db, current_user)
    is_editor = role_name in EDITOR_ROLES

    stmt = select(Announcement).where(Announcement.church_id == current_user.church_id)
    if target_branch is not None:
        stmt = stmt.where(
            or_(
                Announcement.branch_id == target_branch,
                Announcement.branch_id.is_(None),
            )
        )

    if department_id is not None:
        _enforce_department_read_access(db, current_user, department_id)
        stmt = stmt.where(Announcement.department_id == department_id)
    elif scope == "church":
        stmt = stmt.where(Announcement.department_id.is_(None))
    elif scope == "department":
        if is_editor:
            stmt = stmt.where(Announcement.department_id.is_not(None))
        else:
            dept_ids = [
                link.department_id for link in _user_department_links(db, current_user)
            ]
            if not dept_ids:
                return []
            stmt = stmt.where(Announcement.department_id.in_(dept_ids))
    elif not is_editor:
        dept_ids = [
            link.department_id for link in _user_department_links(db, current_user)
        ]
        if dept_ids:
            stmt = stmt.where(
                or_(
                    Announcement.department_id.is_(None),
                    Announcement.department_id.in_(dept_ids),
                )
            )
        else:
            stmt = stmt.where(Announcement.department_id.is_(None))

    if category and category != "all":
        stmt = stmt.where(Announcement.category == category.strip().lower())

    posts = list(db.scalars(stmt.order_by(Announcement.created_at.desc())).all())
    names = _author_name_map(db, current_user.church_id)
    dept_names = _department_name_map(db, current_user.church_id)
    return [
        _serialize_announcement(p, current_user.id, names, dept_names) for p in posts
    ]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_announcement(
    payload: AnnouncementCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    effective_branch = get_effective_branch_id(db, current_user)
    target_branch_id = (
        effective_branch if effective_branch is not None else payload.branch_id
    )

    if not _can_manage_announcement(
        db, current_user, payload.department_id, target_branch_id
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Insufficient permissions to publish this announcement",
        )

    if target_branch_id is not None:
        branch = db.scalar(
            select(Branch).where(
                Branch.id == target_branch_id,
                Branch.church_id == current_user.church_id,
            )
        )
        if branch is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Branch does not belong to this church",
            )

    if payload.department_id is not None:
        dept = db.scalar(
            select(Department).where(
                Department.id == payload.department_id,
                Department.church_id == current_user.church_id,
            )
        )
        if dept is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Department does not belong to this church",
            )
        if target_branch_id is not None and dept.branch_id != target_branch_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Department does not belong to the selected branch",
            )
        if target_branch_id is None:
            target_branch_id = dept.branch_id

    post = Announcement(
        church_id=current_user.church_id,
        branch_id=target_branch_id,
        department_id=payload.department_id,
        author_id=current_user.id,
        category=payload.category.strip().lower(),
        title=payload.title.strip(),
        scripture_reference=(
            payload.scripture_reference.strip() if payload.scripture_reference else None
        ),
        scripture_text=(
            payload.scripture_text.strip() if payload.scripture_text else None
        ),
        flier_url=payload.flier_url.strip() if payload.flier_url else None,
        body=payload.body.strip(),
    )
    db.add(post)
    db.flush()

    db.add(
        AuditLog(
            church_id=current_user.church_id,
            branch_id=post.branch_id,
            user_id=current_user.id,
            action="announcement.created",
            table_name="announcements",
            record_id=post.id,
            new_value={
                "title": post.title,
                "category": post.category,
                "department_id": str(post.department_id) if post.department_id else None,
            },
        )
    )
    db.commit()
    db.refresh(post)

    try:
        snippet = (post.scripture_reference or post.body or "").strip()
        if len(snippet) > 140:
            snippet = f"{snippet[:137]}..."
        notify_church_subscribers(
            db,
            church_id=post.church_id,
            title=f"{post.category.title()}: {post.title}",
            body=snippet or "New announcement posted.",
            url="/?tab=announcements",
            tag=f"announcement-{post.id}",
            branch_id=post.branch_id,
            department_id=post.department_id,
            include_user_id=current_user.id,  # temporary for testing
            exclude_user_id=None,
        )
    except Exception:
        logger.exception("Failed to dispatch push notification for announcement %s", post.id)

    names = _author_name_map(db, current_user.church_id)
    dept_names = _department_name_map(db, current_user.church_id)
    return _serialize_announcement(post, current_user.id, names, dept_names)


@router.patch("/{announcement_id}")
def update_announcement(
    announcement_id: uuid.UUID,
    payload: AnnouncementUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    post = db.scalar(
        select(Announcement).where(
            Announcement.id == announcement_id,
            Announcement.church_id == current_user.church_id,
        )
    )
    if post is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Announcement not found"
        )

    _enforce_branch_access(db, current_user, post.branch_id)

    effective_branch = get_effective_branch_id(db, current_user)
    next_branch_id = (
        effective_branch
        if effective_branch is not None
        else (payload.branch_id if payload.branch_id is not None else post.branch_id)
    )

    target_dept_id = (
        payload.department_id if payload.department_id is not None else post.department_id
    )
    if not _can_manage_announcement(
        db, current_user, target_dept_id, next_branch_id
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Insufficient permissions to update this announcement",
        )

    if next_branch_id is not None:
        branch = db.scalar(
            select(Branch).where(
                Branch.id == next_branch_id,
                Branch.church_id == current_user.church_id,
            )
        )
        if branch is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Branch does not belong to this church",
            )
        post.branch_id = next_branch_id

    if payload.department_id is not None:
        dept = db.scalar(
            select(Department).where(
                Department.id == payload.department_id,
                Department.church_id == current_user.church_id,
            )
        )
        if dept is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Department does not belong to this church",
            )
        if post.branch_id is not None and dept.branch_id != post.branch_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Department does not belong to this announcement's branch",
            )
        post.department_id = payload.department_id

    if payload.category is not None:
        post.category = payload.category.strip().lower()
    if payload.title is not None:
        post.title = payload.title.strip()
    if payload.scripture_reference is not None:
        post.scripture_reference = payload.scripture_reference.strip() or None
    if payload.scripture_text is not None:
        post.scripture_text = payload.scripture_text.strip() or None
    if payload.flier_url is not None:
        post.flier_url = payload.flier_url.strip() or None
    if payload.body is not None:
        post.body = payload.body.strip()

    db.add(
        AuditLog(
            church_id=current_user.church_id,
            branch_id=post.branch_id,
            user_id=current_user.id,
            action="announcement.updated",
            table_name="announcements",
            record_id=post.id,
            new_value={
                "title": post.title,
                "category": post.category,
                "department_id": str(post.department_id) if post.department_id else None,
            },
        )
    )
    db.commit()
    db.refresh(post)
    names = _author_name_map(db, current_user.church_id)
    dept_names = _department_name_map(db, current_user.church_id)
    return _serialize_announcement(post, current_user.id, names, dept_names)


@router.delete("/{announcement_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_announcement(
    announcement_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    post = db.scalar(
        select(Announcement).where(
            Announcement.id == announcement_id,
            Announcement.church_id == current_user.church_id,
        )
    )
    if post is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Announcement not found"
        )

    if not _can_manage_announcement(
        db, current_user, post.department_id, post.branch_id
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Insufficient permissions to delete this announcement",
        )

    db.delete(post)
    db.add(
        AuditLog(
            church_id=current_user.church_id,
            branch_id=post.branch_id,
            user_id=current_user.id,
            action="announcement.deleted",
            table_name="announcements",
            record_id=post.id,
        )
    )
    db.commit()


@router.post("/{announcement_id}/like")
def toggle_like(
    announcement_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    post = db.scalar(
        select(Announcement).where(
            Announcement.id == announcement_id,
            Announcement.church_id == current_user.church_id,
        )
    )
    if post is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Announcement not found"
        )

    _enforce_branch_access(db, current_user, post.branch_id)
    _enforce_department_read_access(db, current_user, post.department_id)

    existing = db.scalar(
        select(AnnouncementLike).where(
            AnnouncementLike.announcement_id == post.id,
            AnnouncementLike.user_id == current_user.id,
        )
    )
    if existing:
        db.delete(existing)
    else:
        db.add(
            AnnouncementLike(
                announcement_id=post.id,
                church_id=current_user.church_id,
                user_id=current_user.id,
            )
        )

    db.commit()
    db.refresh(post)
    names = _author_name_map(db, current_user.church_id)
    dept_names = _department_name_map(db, current_user.church_id)
    return _serialize_announcement(post, current_user.id, names, dept_names)


@router.post("/{announcement_id}/comments", status_code=status.HTTP_201_CREATED)
def add_comment(
    announcement_id: uuid.UUID,
    payload: CommentCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    post = db.scalar(
        select(Announcement).where(
            Announcement.id == announcement_id,
            Announcement.church_id == current_user.church_id,
        )
    )
    if post is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Announcement not found"
        )

    _enforce_branch_access(db, current_user, post.branch_id)
    _enforce_department_read_access(db, current_user, post.department_id)

    display_name = (
        current_user.full_name
        or current_user.email
        or current_user.phone
        or "Church Member"
    )
    comment = AnnouncementComment(
        announcement_id=post.id,
        church_id=current_user.church_id,
        user_id=current_user.id,
        author_name=display_name,
        content=payload.content.strip(),
    )
    db.add(comment)
    db.commit()
    db.refresh(post)
    names = _author_name_map(db, current_user.church_id)
    dept_names = _department_name_map(db, current_user.church_id)
    return _serialize_announcement(post, current_user.id, names, dept_names)