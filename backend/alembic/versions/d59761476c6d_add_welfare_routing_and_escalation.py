"""add welfare routing and escalation

Revision ID: d59761476c6d
Revises: 7f4b2c9e1a8d
Create Date: 2026-12-31 01:18:29.011765

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'd59761476c6d'
down_revision: Union[str, Sequence[str], None] = '7f4b2c9e1a8d'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.alter_column("welfare_reports", "department_id", existing_type=sa.UUID(), nullable=True)
    op.add_column(
        "welfare_reports",
        sa.Column("recipient_type", sa.String(length=30), nullable=False, server_default="welfare_officer"),
    )
    op.add_column(
        "welfare_reports",
        sa.Column("escalated_from_hod", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.create_index("ix_welfare_reports_recipient_type", "welfare_reports", ["recipient_type"])
    op.create_index("ix_welfare_reports_escalated_from_hod", "welfare_reports", ["escalated_from_hod"])
    op.execute(
        """
        UPDATE welfare_reports
        SET
            recipient_type = CASE WHEN stage = 'hod' THEN 'hod' ELSE 'welfare_officer' END,
            escalated_from_hod = CASE WHEN stage = 'escalated_welfare' THEN true ELSE false END
        """
    )


def downgrade() -> None:
    op.drop_index("ix_welfare_reports_escalated_from_hod", table_name="welfare_reports")
    op.drop_index("ix_welfare_reports_recipient_type", table_name="welfare_reports")
    op.drop_column("welfare_reports", "escalated_from_hod")
    op.drop_column("welfare_reports", "recipient_type")
    op.alter_column("welfare_reports", "department_id", existing_type=sa.UUID(), nullable=False)