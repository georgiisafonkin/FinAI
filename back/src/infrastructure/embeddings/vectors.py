import math

from src.shared.errors import ProviderError


def normalize(values: list[float] | None, dimension: int) -> list[float]:
    if values is None or len(values) != dimension:
        raise ProviderError()
    norm = math.hypot(*values)
    if not math.isfinite(norm) or norm == 0:
        raise ProviderError()
    return [value / norm for value in values]
