"""Allow both existing Gemini vectors and new GigaChat vectors without conversion."""

from alembic import op
from pgvector.sqlalchemy import Vector

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Keep the existing valid_dimension check tying dimension to vector_dims(embedding).
    op.alter_column("document_chunks", "embedding", existing_type=Vector(768), type_=Vector())
    op.create_check_constraint(
        "valid_embedding_space",
        "document_chunks",
        "(embedding_provider = 'google_genai' AND dimension = 768) OR "
        "(embedding_provider = 'gigachat' AND embedding_model = 'EmbeddingsGigaR' AND dimension = 2560)",
    )


def downgrade() -> None:
    op.execute(
        """
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM document_chunks WHERE dimension <> 768) THEN
                RAISE EXCEPTION 'Reindex all documents with 768-dimensional Gemini embeddings before downgrading.';
            END IF;
        END $$;
        """
    )
    op.drop_constraint("valid_embedding_space", "document_chunks", type_="check")
    op.alter_column("document_chunks", "embedding", existing_type=Vector(), type_=Vector(768))
