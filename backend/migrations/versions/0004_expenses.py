"""Record operating expenses independently from inventory purchases."""
from alembic import op

revision = "0004_expenses"
down_revision = "0003_sales"


def upgrade():
    op.execute("""
        CREATE TABLE expenses (
            id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            request_id bigint UNIQUE NOT NULL REFERENCES requests,
            category text NOT NULL CHECK (category ~ '[^[:space:]]'),
            amount bigint NOT NULL CHECK (amount > 0),
            note text,
            occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
            actor text NOT NULL DEFAULT 'operator'
        )
    """)
    op.execute("CREATE INDEX expenses_time ON expenses (occurred_at, id)")


def downgrade():
    op.execute("""
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM expenses) THEN
                RAISE EXCEPTION 'Cannot downgrade a database containing expenses';
            END IF;
        END $$
    """)
    op.drop_table("expenses")
