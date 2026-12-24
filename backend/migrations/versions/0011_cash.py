"""Append-only daily cash drawer events."""
from alembic import op

revision = "0011_cash"
down_revision = "0010_payables"


def upgrade():
    op.execute("""
        CREATE TABLE cash_events (
            request_id bigint PRIMARY KEY REFERENCES requests,
            business_day date NOT NULL,
            kind text NOT NULL CHECK (kind IN ('open','in','out','withdraw','close')),
            amount bigint NOT NULL CHECK (amount >= 0 AND (amount > 0 OR kind IN ('open','close'))),
            note text,
            expected bigint,
            movements bigint,
            occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
            CHECK ((kind = 'close' AND expected IS NOT NULL AND movements IS NOT NULL)
                OR (kind <> 'close' AND expected IS NULL AND movements IS NULL))
        )
    """)
    op.execute("CREATE UNIQUE INDEX cash_open_once ON cash_events(business_day) WHERE kind = 'open'")
    op.execute("CREATE INDEX cash_day ON cash_events(business_day, occurred_at)")


def downgrade():
    op.execute("""
        DO $$ BEGIN
            IF EXISTS (SELECT FROM cash_events) THEN
                RAISE EXCEPTION 'Cash history exists';
            END IF;
        END $$
    """)
    op.drop_table("cash_events")
