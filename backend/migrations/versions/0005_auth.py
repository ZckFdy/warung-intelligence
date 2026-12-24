"""Local accounts and revocable sessions."""
from alembic import op

revision = "0005_auth"
down_revision = "0004_expenses"


def upgrade():
    op.execute("""
        CREATE TABLE staff (
            role text PRIMARY KEY CHECK (role IN ('owner', 'helper')),
            salt bytea NOT NULL,
            password_hash bytea NOT NULL,
            failures integer NOT NULL DEFAULT 0,
            locked_until timestamptz
        )
    """)
    op.execute("""
        CREATE TABLE staff_sessions (
            digest bytea PRIMARY KEY,
            role text NOT NULL REFERENCES staff ON DELETE CASCADE,
            expires_at timestamptz NOT NULL
        )
    """)


def downgrade():
    op.execute("""
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM staff) THEN
                RAISE EXCEPTION 'Cannot downgrade a database containing accounts';
            END IF;
        END $$
    """)
    op.drop_table("staff_sessions")
    op.drop_table("staff")
