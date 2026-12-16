"""Allow Cloud.ru vectors while retaining existing embedding spaces."""

from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None

PREVIOUS = (
    "(embedding_provider = 'google_genai' AND dimension = 768) OR "
    "(embedding_provider = 'gigachat' AND embedding_model = 'EmbeddingsGigaR' AND dimension = 2560)"
)
CLOUDRU = "(embedding_provider = 'cloudru' AND embedding_model = 'ai-sage/Giga-Embeddings-instruct-480M' AND dimension = 1024)"


def replace_constraint(condition: str) -> None:
    op.drop_constraint("valid_embedding_space", "document_chunks", type_="check")
    op.create_check_constraint("valid_embedding_space", "document_chunks", condition)


def upgrade() -> None:
    replace_constraint(f"{CLOUDRU} OR {PREVIOUS}")


def downgrade() -> None:
    # PostgreSQL rejects the transaction if Cloud.ru rows still exist.
    replace_constraint(PREVIOUS)
