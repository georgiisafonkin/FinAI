"""Index existing passage text for Russian and English keyword search."""

import sqlalchemy as sa
from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_index(
        "ix_document_chunks_keywords",
        "document_chunks",
        [
            sa.text(
                "(to_tsvector('russian'::regconfig, text) || to_tsvector('english'::regconfig, text))"
            )
        ],
        postgresql_using="gin",
    )


def downgrade() -> None:
    op.drop_index("ix_document_chunks_keywords", table_name="document_chunks")
