"""One receipt profile per database."""
from alembic import op

revision = "0016_store"
down_revision = "0015_partial"


def upgrade():
    op.execute("""
        CREATE TABLE store_profile (
            singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
            name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 64),
            address text NOT NULL CHECK (length(address)<=120),
            contact text NOT NULL CHECK (length(contact)<=40),
            footer text NOT NULL CHECK (length(footer)<=100),
            confirmed boolean NOT NULL DEFAULT false
        );
        INSERT INTO store_profile(name,address,contact,footer)
        VALUES ('Lisma Jaya SRC','','','Terima kasih');
    """)


def downgrade():
    op.execute("DROP TABLE store_profile")
    op.execute("""
        DO $store$ BEGIN
            IF EXISTS (SELECT FROM pg_roles WHERE rolname='warung_app') THEN
                REVOKE UPDATE (salt,password_hash) ON staff FROM warung_app;
            END IF;
        END $store$;
    """)
