"""Keep a single barcode namespace across all three package levels."""
from alembic import op

revision = "0017_scan"
down_revision = "0016_store"


def upgrade():
    op.execute("""
        ALTER TABLE products
          ADD COLUMN pack_barcode text,
          ADD COLUMN case_barcode text,
          ADD COLUMN brand text,
          ADD COLUMN photo_url text,
          ADD CONSTRAINT scan_sizes CHECK (
            (pack_barcode IS NULL OR (pack_size >= 2 AND lower(trim(unit)) <> 'pak')) AND
            (case_barcode IS NULL OR (case_size >= 2 AND lower(trim(unit)) <> 'dus'))
          );
        CREATE TABLE scan_codes (
            barcode text PRIMARY KEY,
            product_id bigint NOT NULL REFERENCES products(id) ON DELETE CASCADE
        );
        CREATE INDEX scan_product ON scan_codes(product_id);
        INSERT INTO scan_codes SELECT barcode,id FROM products WHERE barcode IS NOT NULL;

        CREATE FUNCTION sync_scan_codes() RETURNS trigger LANGUAGE plpgsql
        SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
        BEGIN
            IF TG_OP = 'UPDATE' THEN
                IF ROW(NEW.barcode,NEW.pack_barcode,NEW.case_barcode) IS NOT DISTINCT FROM
                   ROW(OLD.barcode,OLD.pack_barcode,OLD.case_barcode) THEN RETURN NEW; END IF;
                DELETE FROM public.scan_codes WHERE product_id=NEW.id;
            END IF;
            INSERT INTO public.scan_codes(barcode,product_id)
                SELECT value,NEW.id FROM unnest(ARRAY[NEW.barcode,NEW.pack_barcode,NEW.case_barcode])
                AS value WHERE value IS NOT NULL ORDER BY value;
            RETURN NEW;
        END $$;
        REVOKE ALL ON FUNCTION sync_scan_codes() FROM PUBLIC;
        CREATE TRIGGER sync_scan AFTER INSERT OR UPDATE OF barcode,pack_barcode,case_barcode
            ON products FOR EACH ROW EXECUTE FUNCTION sync_scan_codes();
    """)


def downgrade():
    op.execute("""
        DROP TRIGGER sync_scan ON products;
        DROP FUNCTION sync_scan_codes();
        DROP TABLE scan_codes;
        ALTER TABLE products DROP CONSTRAINT scan_sizes, DROP COLUMN pack_barcode,
            DROP COLUMN case_barcode, DROP COLUMN brand, DROP COLUMN photo_url;
    """)
