"""Opening inventory, independent of cash, receipts and count adjustments."""
from alembic import op

revision = "0013_opening"
down_revision = "0012_counts"


def upgrade():
    op.execute("""
        CREATE TABLE store_mode (
            singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
            practice boolean NOT NULL
        )
    """)
    op.execute("INSERT INTO store_mode(practice) SELECT current_database()='lismatrix_practice_h22'")
    op.execute("""
        CREATE TABLE opening_stock (
            product_id bigint PRIMARY KEY REFERENCES products,
            shelf integer NOT NULL CHECK (shelf >= 0),
            warehouse integer NOT NULL CHECK (warehouse >= 0),
            quantity integer GENERATED ALWAYS AS (shelf + warehouse) STORED,
            cost bigint NOT NULL CHECK (cost > 0),
            expires_on date,
            occurred_at timestamptz NOT NULL DEFAULT now(),
            CHECK (shelf + warehouse > 0),
            UNIQUE (product_id, quantity)
        )
    """)
    op.execute("""
        ALTER TABLE stock_movements DROP CONSTRAINT movement_source,
        ADD opening_id bigint UNIQUE,
        ADD CONSTRAINT opening_line FOREIGN KEY (opening_id, delta) REFERENCES opening_stock(product_id, quantity),
        ADD CONSTRAINT movement_source CHECK (
            num_nonnulls(purchase_item_id, sale_item_id, count_id, opening_id) = 1 AND
            ((opening_id IS NOT NULL AND opening_id = product_id AND delta > 0)
            OR count_id IS NOT NULL OR (purchase_item_id IS NOT NULL AND delta > 0)
            OR (sale_item_id IS NOT NULL AND delta < 0)))
    """)


def downgrade():
    op.execute("""
        DO $$ BEGIN
            IF EXISTS (SELECT FROM opening_stock) THEN
                RAISE EXCEPTION 'Opening inventory exists';
            END IF;
        END $$
    """)
    op.execute("""
        ALTER TABLE stock_movements DROP CONSTRAINT movement_source, DROP COLUMN opening_id,
        ADD CONSTRAINT movement_source CHECK (
            num_nonnulls(purchase_item_id, sale_item_id, count_id) = 1 AND
            (count_id IS NOT NULL OR (purchase_item_id IS NOT NULL AND delta > 0)
            OR (sale_item_id IS NOT NULL AND delta < 0)))
    """)
    op.drop_table("opening_stock")
    op.drop_table("store_mode")
