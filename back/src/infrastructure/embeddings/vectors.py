import math

from src.shared.errors import ProviderError


def normalize(values: list[float] | None, dimension: int) -> list[float]:
    if values is None or len(values) != dimension:
        raise ProviderError("embedding_dimension_mismatch")
    norm = math.hypot(*values)
    if not math.isfinite(norm) or norm == 0:
        raise ProviderError("invalid_embedding_norm")
    return [value / norm for value in values]
