"""Recover a reported interim amount when generation yields no verifiable claim."""

import re
from dataclasses import dataclass

from src.apps.rag.graph.evidence import references, table_headers
from src.apps.rag.graph.figures import CURRENCIES, NUMBER, SCALES, UNITS, figures
from src.apps.rag.graph.financial import METRIC, YEAR, periods
from src.apps.rag.schemas import Claim
from src.apps.retrieval.schemas import Evidence

# Only recover simple company-wide lookups. Extra names, segment qualifiers,
# comparisons, forecasts and calculations require an explicit model answer.
LOOKUP_WORD = re.compile(
    r"привет|здравствуйте|подскажи(?:те)?|скажи(?:те)?|покажи(?:те)?|пожалуйста|"
    r"како\w*|сколько|объ[её]м\w*|размер\w*|сумм\w*|величин\w*|общ\w*|"
    r"у|компани\w*|групп\w*|был\w*|составил\w*|весь|полный|за|в|г|год[ау]?|"
    r"hello|hi|what|how|much|show|give|me|please|the|of|company|was|in|for|full|year|s",
    re.I,
)
ISSUER = re.compile(r'(?:МКПАО|ПАО|АО|ООО|ОАО|ЗАО)\s+[«"]([\w -]{3,60})[»"]', re.I)
METRICS = {
    "revenue": ("Выручка", "Revenue"),
    "net": ("Чистая прибыль", "Net income"),
    "operating": ("Операционная прибыль", "Operating profit"),
}
DURATIONS = {
    "q1": (3, "первый квартал", "the first quarter"),
    "half": (6, "первое полугодие", "the first half"),
    "nine": (9, "девять месяцев", "the first nine months"),
}


@dataclass(frozen=True)
class Interim:
    issuer: str
    period: str
    value: str
    currency: tuple[str, str]
    scale: tuple[str, str]
    label: str


def _read_row(text: str, query: str, year: str, metric: str, label: str) -> Interim | None:
    lines = text.strip().splitlines()
    if not lines or not (issuer := ISSUER.fullmatch(lines[0].strip())):
        return None
    name = issuer[1]
    remainder, count = re.subn(rf"\b{re.escape(name)}(?:а|у|ом|е)?\b", " ", query, flags=re.I)
    words = re.findall(r"\w+|%", METRIC.sub(" ", YEAR.sub(" ", remainder)))
    if count != 1 or any(not LOOKUP_WORD.fullmatch(word) for word in words):
        return None
    # Limit recovery to statements with explicit units and paired year columns.
    columns = [i for i, line in enumerate(lines) if YEAR.match(line)]
    if len(columns) != 1 or columns[0] < 2:
        return None
    i = columns[0]
    header = "\n".join(lines[:i])
    if not re.search(r"консолидированн\w* отч[её]т\w* о прибыл", header, re.I):
        return None
    currencies = [unit for pattern, unit in CURRENCIES.items() if pattern.search(header)]
    scales = [unit for pattern, unit in SCALES.items() if pattern.search(header)]
    if len(currencies) != 1 or len(scales) != 1:
        return None
    headings = periods(lines[i - 1])
    if headings not in (["q1"], ["q2", "half"], ["q3", "nine"]):
        return None
    years = lines[i].split()
    if years != [year, str(int(year) - 1)] * len(headings):
        return None

    row_label = re.compile(rf"^{re.escape(METRICS[metric][0])}\s+", re.I)
    rows = [line[m.end() :] for line in lines[i + 1 :] if (m := row_label.match(line))]
    if len(rows) != 1:
        return None
    body = rows[0]
    if NUMBER.sub("", body).strip() or any(unit.search(body) for unit in UNITS):
        return None
    values = list(figures(body))
    if len(values) != len(years):
        return None
    # The last pair is the explicitly reported cumulative period.
    return Interim(name, headings[-1], values[-2], currencies[0], scales[0], label)


def interim_claim(query: str, evidence: list[Evidence], *, russian: bool) -> Claim | None:
    """Only copy one unambiguous reported amount. Never add up quarters."""
    years = set(YEAR.findall(query))
    metrics = {m.lastgroup for m in METRIC.finditer(query)}
    if len(years) != 1 or len(metrics) != 1 or set(periods(query)) != {"annual"}:
        return None
    year, metric = years.pop(), metrics.pop()
    if not metric or metric not in METRICS:
        return None
    candidates = []
    for label, row in references(evidence).items():
        text = "\n".join(h.text for h in [*table_headers(row, evidence), row])
        if item := _read_row(text, query, year, metric, label):
            candidates.append(item)
    if not candidates or len({c.issuer.casefold() for c in candidates}) != 1:
        return None
    best = max(candidates, key=lambda c: DURATIONS[c.period][0])
    if any(
        c.period == best.period
        and (c.value, c.scale, c.currency) != (best.value, best.scale, best.currency)
        for c in candidates
    ):
        return None
    _, ru, en = DURATIONS[best.period]
    if russian:
        value = best.value.replace(".", ",").replace("-", "−")
        sentence = f"{METRICS[metric][0]} компании «{best.issuer}» за {ru} {year} года — {value} {best.scale[0]} {best.currency[0]}."
    else:
        sentence = f"{METRICS[metric][1]} for {best.issuer} for {en} of {year} was {best.currency[1]} {best.value} {best.scale[1]}."
    return Claim(text=sentence, entity="", chunk_ids=[best.label])
