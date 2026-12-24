"""church-scoped auth, slugs, and partial unique indexes

Revision ID: <new_rev_id>
Revises: 8862879c40a3
Create Date: 2026-12-24 00:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "<new_rev_id>"
down_revision: Union[str, Sequence[str], None] = "8862879c40a3"  # replace with `alembic heads` if later revisions exist
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # 1. Ensure churches.slug exists, backfill any missing/blank values, and enforce case-insensitive uniqueness
    op.execute(
        """
        ALTER TABLE churches
        ADD COLUMN IF NOT EXISTS slug VARCHAR(120);
        """
    )
    op.execute(
        """
        WITH base_slugs AS (
            SELECT
                id,
                COALESCE(
                    NULLIF(
                        TRIM(BOTH '-' FROM REGEXP_REPLACE(LOWER(name), '[^a-z0-9]+', '-', 'g')),
                        ''
                    ),
                    'church'
                ) AS base
            FROM churches
            WHERE slug IS NULL OR btrim(slug) = ''
        ),
        ranked AS (
            SELECT
                id,
                base,
                ROW_NUMBER() OVER (PARTITION BY base ORDER BY id) AS rn
            FROM base_slugs
        )
        UPDATE churches c
        SET slug = CASE
            WHEN r.rn = 1 AND NOT EXISTS (
                SELECT 1 FROM churches other
                WHERE other.id <> c.id AND LOWER(other.slug) = r.base
            ) THEN r.base
            ELSE LEFT(r.base, 100) || '-' || r.rn::text
        END
        FROM ranked r
        WHERE c.id = r.id;
        """
    )
    op.execute("UPDATE churches SET slug = LOWER(TRIM(slug)) WHERE slug IS NOT NULL;")
    op.alter_column(
        "churches",
        "slug",
        existing_type=sa.String(length=120),
        nullable=False,
    )
    op.execute("ALTER TABLE churches DROP CONSTRAINT IF EXISTS churches_slug_key;")
    op.execute(
        """
        CREATE UNIQUE INDEX IF NOT EXISTS uq_churches_slug_lower
        ON churches (LOWER(slug));
        """
    )

    # 2. Replace global users email/phone uniqueness with church-scoped active partial indexes
    op.execute("ALTER TABLE users DROP CONSTRAINT IF EXISTS users_email_key;")
    op.execute("ALTER TABLE users DROP CONSTRAINT IF EXISTS users_phone_key;")
    op.execute(
        """
        CREATE UNIQUE INDEX IF NOT EXISTS uq_users_church_email_active
        ON users (church_id, LOWER(email))
        WHERE email IS NOT NULL AND status = 'active';
        """
    )
    op.execute(
        """
        CREATE UNIQUE INDEX IF NOT EXISTS uq_users_church_phone_active
        ON users (church_id, phone)
        WHERE phone IS NOT NULL AND phone <> '' AND status = 'active';
        """
    )

    # 3. Allow per-church role names while keeping global (church_id IS NULL) role names unique
    op.execute("ALTER TABLE roles ADD COLUMN IF NOT EXISTS church_id UUID;")
    op.execute("ALTER TABLE roles DROP CONSTRAINT IF EXISTS roles_name_key;")
    op.execute(
        """
        CREATE UNIQUE INDEX IF NOT EXISTS uq_roles_global_name
        ON roles (name)
        WHERE church_id IS NULL;
        """
    )

    # 4. Member lookup index
    op.execute(
        """
        CREATE INDEX IF NOT EXISTS ix_members_church_branch_status
        ON members (church_id, branch_id, membership_status);
        """
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_members_church_branch_status;")
    op.execute("DROP INDEX IF EXISTS uq_roles_global_name;")
    op.execute("DROP INDEX IF EXISTS uq_users_church_phone_active;")
    op.execute("DROP INDEX IF EXISTS uq_users_church_email_active;")
    op.execute("DROP INDEX IF EXISTS uq_churches_slug_lower;")
    op.execute("ALTER TABLE churches DROP COLUMN IF EXISTS slug;")