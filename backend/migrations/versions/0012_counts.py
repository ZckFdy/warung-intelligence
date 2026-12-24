"""Audited physical counts per lot and location."""
from alembic import op

revision = "0012_counts"
down_revision = "0011_cash"


def upgrade():
    op.execute("""
        CREATE TABLE stock_counts (
            request_id bigint PRIMARY KEY REFERENCES requests,
            product_id bigint NOT NULL REFERENCES products,
            lot_id bigint NOT NULL REFERENCES stock_lots,
            location text NOT NULL CHECK (location IN ('shelf','warehouse')),
            expected integer NOT NULL CHECK (expected >= 0),
            counted integer NOT NULL CHECK (counted >= 0),
            delta integer GENERATED ALWAYS AS (counted - expected) STORED,
            reason text NOT NULL CHECK (reason IN ('count','damaged','expired','missing','family')),
            note text NOT NULL CHECK (length(btrim(note)) BETWEEN 1 AND 200),
            unit_cost numeric(24,6) NOT NULL CHECK (unit_cost >= 0),
            amount bigint GENERATED ALWAYS AS (round(abs(counted - expected) * unit_cost)) STORED,
            occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
            CHECK (reason = 'count' OR counted < expected),
            UNIQUE (request_id, product_id, delta)
        )
    """)
    op.execute("CREATE INDEX counts_time ON stock_counts(occurred_at)")
    op.execute("""
        ALTER TABLE stock_movements DROP CONSTRAINT movement_source,
            ADD count_id bigint UNIQUE,
            ADD CONSTRAINT movement_count FOREIGN KEY (count_id, product_id, delta)
                REFERENCES stock_counts(request_id, product_id, delta),
            ADD CONSTRAINT movement_source CHECK (
                num_nonnulls(purchase_item_id, sale_item_id, count_id) = 1 AND
                (count_id IS NOT NULL OR (purchase_item_id IS NOT NULL AND delta > 0)
                    OR (sale_item_id IS NOT NULL AND delta < 0)))
    """)


def downgrade():
    op.execute("""
        DO $$ BEGIN
            IF EXISTS (SELECT FROM stock_counts) THEN
                RAISE EXCEPTION 'Stock count history exists';
            END IF;
        END $$
    """)
    op.execute("""
        ALTER TABLE stock_movements DROP CONSTRAINT movement_source, DROP COLUMN count_id,
            ADD CONSTRAINT movement_source CHECK (
                (purchase_item_id IS NOT NULL AND sale_item_id IS NULL AND delta > 0)
                OR (purchase_item_id IS NULL AND sale_item_id IS NOT NULL AND delta < 0))
    """)
    op.drop_table("stock_counts")
