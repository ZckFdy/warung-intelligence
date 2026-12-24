"""Keep retail barcodes distinct from internal product codes."""
from alembic import op

revision = "0008_barcode"
down_revision = "0007_locations"


def upgrade():
    op.execute("""
        ALTER TABLE products ADD COLUMN barcode text
          CONSTRAINT product_barcode_format CHECK (barcode ~ '^[A-Za-z0-9._/-]{1,64}$'),
          ADD CONSTRAINT product_barcode_unique UNIQUE (barcode)
    """)


def downgrade():
    op.execute("""
        DO $$ BEGIN
            IF EXISTS (SELECT FROM products WHERE barcode IS NOT NULL) THEN
                RAISE EXCEPTION 'Saved barcodes exist';
            END IF;
        END $$
    """)
    op.execute("ALTER TABLE products DROP COLUMN barcode")
