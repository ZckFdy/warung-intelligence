"""Cash sales, historical costs and signed stock movements."""
from alembic import op

revision = "0003_sales"
down_revision = "0002_purchases"


def upgrade():
    op.execute("""
        CREATE TABLE sales (
            id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            number text UNIQUE NOT NULL,
            occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
            total bigint NOT NULL CHECK (total > 0),
            paid bigint NOT NULL CHECK (paid >= total),
            change_due bigint GENERATED ALWAYS AS (paid - total) STORED,
            request_id bigint UNIQUE NOT NULL REFERENCES requests,
            actor text NOT NULL DEFAULT 'operator'
        )
    """)
    op.execute("CREATE INDEX sales_time ON sales(occurred_at, id)")
    op.execute("""
        CREATE TABLE sale_items (
            id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            sale_id bigint NOT NULL REFERENCES sales,
            product_id bigint NOT NULL REFERENCES products,
            code text NOT NULL, name text NOT NULL, unit text NOT NULL,
            quantity integer NOT NULL CHECK (quantity > 0),
            unit_price bigint NOT NULL CHECK (unit_price > 0),
            unit_cost numeric(24,6) NOT NULL CHECK (unit_cost >= 0 AND unit_cost <> 'NaN'::numeric),
            subtotal bigint GENERATED ALWAYS AS (quantity * unit_price) STORED,
            cogs numeric(28,0) GENERATED ALWAYS AS (round(quantity * unit_cost)) STORED,
            delta integer GENERATED ALWAYS AS (-quantity) STORED,
            UNIQUE (sale_id, product_id),
            UNIQUE (id, product_id, delta)
        )
    """)
    op.execute("""
        ALTER TABLE stock_movements
            DROP CONSTRAINT stock_movements_delta_check,
            ALTER COLUMN purchase_item_id DROP NOT NULL,
            ADD COLUMN sale_item_id bigint UNIQUE,
            ADD CONSTRAINT movement_source CHECK (
                (purchase_item_id IS NOT NULL AND sale_item_id IS NULL AND delta > 0)
                OR (purchase_item_id IS NULL AND sale_item_id IS NOT NULL AND delta < 0)
            ),
            ADD CONSTRAINT movement_sale_line FOREIGN KEY (sale_item_id, product_id, delta)
                REFERENCES sale_items (id, product_id, delta)
    """)


def downgrade():
    # Refuse a destructive reversal when saved sales would leave balances inconsistent.
    op.execute("""
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM sales) THEN
                RAISE EXCEPTION 'Cannot downgrade a database containing sales';
            END IF;
        END $$
    """)
    op.execute("""
        ALTER TABLE stock_movements
            DROP CONSTRAINT movement_sale_line,
            DROP CONSTRAINT movement_source,
            DROP COLUMN sale_item_id,
            ALTER COLUMN purchase_item_id SET NOT NULL,
            ADD CONSTRAINT stock_movements_delta_check CHECK (delta > 0)
    """)
    op.drop_table("sale_items")
    op.drop_table("sales")
