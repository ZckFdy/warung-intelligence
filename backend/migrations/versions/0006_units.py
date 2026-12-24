"""Preserve purchase prices per package and movements in base units."""
from alembic import op

revision = "0006_units"
down_revision = "0005_auth"
fk = "stock_movements_purchase_item_id_product_id_delta_fkey"


def upgrade():
    op.execute("""
        ALTER TABLE products
            ADD COLUMN pack_size integer NOT NULL DEFAULT 0 CHECK (pack_size = 0 OR pack_size >= 2),
            ADD COLUMN case_size integer NOT NULL DEFAULT 0 CHECK (case_size = 0 OR case_size >= 2)
    """)
    op.execute("""
        ALTER TABLE purchase_items
            ADD COLUMN factor integer NOT NULL DEFAULT 1 CHECK (factor >= 1),
            ADD COLUMN base_unit text
    """)
    op.execute("UPDATE purchase_items SET base_unit = unit")
    op.execute("""
        ALTER TABLE purchase_items ALTER COLUMN base_unit SET NOT NULL,
            ADD COLUMN stock_quantity integer GENERATED ALWAYS AS (quantity * factor) STORED,
            ADD UNIQUE (id, product_id, stock_quantity)
    """)
    op.execute(f"""
        ALTER TABLE stock_movements DROP CONSTRAINT {fk},
            ADD CONSTRAINT movement_purchase_line FOREIGN KEY (purchase_item_id, product_id, delta)
                REFERENCES purchase_items (id, product_id, stock_quantity)
    """)


def downgrade():
    op.execute("""
        DO $$ BEGIN
            IF EXISTS (SELECT FROM purchase_items WHERE factor <> 1)
               OR EXISTS (SELECT FROM products WHERE pack_size <> 0 OR case_size <> 0) THEN
                RAISE EXCEPTION 'Conversion data exists';
            END IF;
        END $$
    """)
    op.execute(f"""
        ALTER TABLE stock_movements DROP CONSTRAINT movement_purchase_line,
            ADD CONSTRAINT {fk} FOREIGN KEY (purchase_item_id, product_id, delta)
                REFERENCES purchase_items (id, product_id, quantity)
    """)
    op.execute("ALTER TABLE purchase_items DROP stock_quantity, DROP base_unit, DROP factor")
    op.execute("ALTER TABLE products DROP pack_size, DROP case_size")
