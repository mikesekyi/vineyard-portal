import uuid
from datetime import datetime, timezone
from sqlalchemy import Column, DateTime, ForeignKey, String, Text
from sqlalchemy.dialects.postgresql import UUID

from app.database.connection import Base


class WelfareReport(Base):
    __tablename__ = "welfare_reports"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    church_id = Column(UUID(as_uuid=True), ForeignKey("churches.id", ondelete="CASCADE"), nullable=False, index=True)
    branch_id = Column(UUID(as_uuid=True), ForeignKey("branches.id", ondelete="CASCADE"), nullable=False, index=True)
    department_id = Column(UUID(as_uuid=True), ForeignKey("departments.id", ondelete="CASCADE"), nullable=False, index=True)
    member_id = Column(UUID(as_uuid=True), ForeignKey("members.id", ondelete="CASCADE"), nullable=False, index=True)

    wellbeing_status = Column(String(30), nullable=False, default="needs_support")  # okay | needs_support | urgent
    category = Column(String(50), nullable=False, default="pastoral")  # health | financial | bereavement | pastoral | other
    summary = Column(String(250), nullable=False)
    details = Column(Text, nullable=True)

    # Escalation pipeline: hod -> welfare_admin -> church_admin -> resolved
    stage = Column(String(30), nullable=False, default="hod", index=True)
    status = Column(String(30), nullable=False, default="open", index=True)  # open | escalated | resolved

    hod_notes = Column(Text, nullable=True)
    hod_reviewed_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    hod_reviewed_at = Column(DateTime(timezone=True), nullable=True)

    welfare_admin_notes = Column(Text, nullable=True)
    welfare_reviewed_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    welfare_reviewed_at = Column(DateTime(timezone=True), nullable=True)

    church_admin_notes = Column(Text, nullable=True)
    church_admin_reviewed_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    church_admin_reviewed_at = Column(DateTime(timezone=True), nullable=True)

    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)
    updated_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc), nullable=False)