"""Recover missing interim periods directly from unambiguous comparative statements."""

import re
from collections.abc import Iterator
from dataclasses import dataclass

from src.apps.rag.graph.evidence import references, table_headers
from src.apps.rag.graph.figures import CURRENCIES, NUMBER, SCALES, UNITS, figures
from src.apps.rag.graph.financial import (
    METRIC,
    PERIOD,
    QUARTERS,
    ROW_CELLS,
    YEAR,
    periods,
    statement_issuer,
)
from src.apps.rag.schemas import Claim
from src.apps.retrieval.schemas import Evidence

# Only recover single-company lookups. Reject extra names, segment qualifiers,
# forecasts and calculations even when a relevant statement is available.
LOOKUP_WORD = re.compile(
    r"привет|здравствуйте|подскажи(?:те)?|скажи(?:те)?|покажи(?:те)?|пожалуйста|"
    r"како\w*|сколько|объ[её]м\w*|размер\w*|сумм\w*|величин\w*|общ\w*|"
    r"у|с|компани\w*|групп\w*|был\w*|составил\w*|весь|полный|за|в|г|год[ау]?|"
    r"приведи|подробн\w*|анализ\w*|измен\w*|динамик\w*|как|что|происход\w*|произош\w*|"
    r"analysis|analyze|detailed|change\w*|trend\w*|happened|did|to|with|"
    r"hello|hi|what|how|much|show|give|me|please|the|of|company|was|in|for|full|year|s",
    re.I,
)
ANALYSIS = re.compile(r"\b(?:анализ|измен|динамик|analy|change|trend)", re.I)
METRICS = {
    "revenue": ("Выручка", "Revenue"),
    "net": ("Чистая прибыль", "Net income"),
    "operating": ("Операционная прибыль", "Operating profit"),
}
PERIOD_NAMES = {
    "q1": (3, "первый квартал", "the first quarter"),
    "q2": (3, "второй квартал", "the second quarter"),
    "q3": (3, "третий квартал", "the third quarter"),
    "half": (6, "первое полугодие", "the first half"),
    "nine": (9, "девять месяцев", "the first nine months"),
}


@dataclass(frozen=True)
class Interim:
    issuer: str
    period: str
    value: str
    prior: str
    currency: tuple[str, str]
    scale: tuple[str, str]
    label: str


def _read_row(text: str, query: str, year: str, metric: str, label: str) -> Iterator[Interim]:
    lines = text.strip().splitlines()
    # Limit recovery to statements with explicit units and paired year columns.
    columns = [i for i, line in enumerate(lines) if YEAR.match(line)]
    if len(columns) != 1 or columns[0] < 2:
        return
    i = columns[0]
    name = statement_issuer(lines[:i])
    if not name:
        return
    remainder, count = re.subn(rf"\b{re.escape(name)}(?:а|у|ом|е)?\b", " ", query, flags=re.I)
    words = re.findall(r"\w+|%", METRIC.sub(" ", PERIOD.sub(" ", YEAR.sub(" ", remainder))))
    if count != 1 or any(not LOOKUP_WORD.fullmatch(word) for word in words):
        return
    header = "\n".join(lines[:i])
    currencies = [unit for pattern, unit in CURRENCIES.items() if pattern.search(header)]
    scales = [unit for pattern, unit in SCALES.items() if pattern.search(header)]
    if len(currencies) != 1 or len(scales) != 1:
        return
    headings = periods(lines[i - 1])
    if headings not in (["q1"], ["q2", "half"], ["q3", "nine"]):
        return
    years = lines[i].split()
    if years != [year, str(int(year) - 1)] * len(headings):
        return

    row_label = re.compile(rf"^{re.escape(METRICS[metric][0])}{ROW_CELLS.pattern}", re.I)
    rows = [line[m.end() :] for line in lines[i + 1 :] if (m := row_label.match(line))]
    if len(rows) != 1:
        return
    body = rows[0]
    if NUMBER.sub("", body).strip() or any(unit.search(body) for unit in UNITS):
        return
    values = list(figures(body))
    if len(values) != len(years):
        return
    for offset, period in enumerate(headings):
        current, prior = values[2 * offset : 2 * offset + 2]
        yield Interim(name, period, current, prior, currencies[0], scales[0], label)


def _claim(item: Interim, year: str, metric: str, russian: bool, compare: bool) -> Claim:
    _, ru, en = PERIOD_NAMES[item.period]
    previous = int(year) - 1
    if russian:
        value = item.value.replace(".", ",").replace("-", "−")
        unit = f"{item.scale[0]} {item.currency[0]}"
        sentence = (
            f"{METRICS[metric][0]} компании «{item.issuer}» за {ru} {year} года — {value} {unit}"
        )
        if compare:
            prior = item.prior.replace(".", ",").replace("-", "−")
            sentence += f", за тот же период {previous} года — {prior} {unit}"
    else:
        sentence = (
            f"{METRICS[metric][1]} for {item.issuer} for {en} of {year} was "
            f"{item.currency[1]} {item.value} {item.scale[1]}"
        )
        if compare:
            sentence += f", against {item.currency[1]} {item.prior} {item.scale[1]} for the same period of {previous}"
    return Claim(text=sentence + ".", entity="", chunk_ids=[item.label])


def interim_claims(
    query: str, evidence: list[Evidence], accepted: tuple[Claim, ...], *, russian: bool
) -> list[Claim]:
    """Fill uncovered periods only. Never sum quarters or infer a year-end total."""
    years = set(YEAR.findall(query))
    metrics = {m.lastgroup for m in METRIC.finditer(query)}
    requested = set(periods(query))
    if len(years) != 1 or len(metrics) != 1 or len(requested) != 1:
        return []
    year, metric, period = years.pop(), metrics.pop(), requested.pop()
    if not metric or metric not in METRICS or period not in QUARTERS | {"annual"}:
        return []
    compare = bool(ANALYSIS.search(query))
    if accepted and period == "annual" and not compare:
        return []
    covered = {
        p
        for claim in accepted
        if any(m.lastgroup == metric for m in METRIC.finditer(claim.text))
        for p in periods(claim.text)
    }
    if period in covered:
        return []

    candidates: list[Interim] = []
    for label, row in references(evidence).items():
        text = "\n".join(h.text for h in [*table_headers(row, evidence), row])
        candidates.extend(_read_row(text, query, year, metric, label))
    if not candidates or len({c.issuer.casefold() for c in candidates}) != 1:
        return []

    if period == "annual":
        latest = max(candidates, key=lambda c: PERIOD_NAMES[c.period][0])
        wanted = {latest.period}
        if compare:
            wanted.update(QUARTERS)
    else:
        wanted = {period}
    result = []
    for key in PERIOD_NAMES:
        if key not in wanted or key in covered:
            continue
        rows = [c for c in candidates if c.period == key]
        if len({(c.value, c.prior, c.scale, c.currency) for c in rows}) != 1:
            continue
        result.append(_claim(rows[0], year, metric, russian, compare))
    return result
