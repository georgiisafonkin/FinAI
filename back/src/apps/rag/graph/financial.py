"""Conservative checks for common financial statements and comparative tables."""

import re
from collections.abc import Iterator

from src.apps.rag.graph.figures import DIFFERENCE, UNITS, figures
from src.apps.rag.schemas import Claim, Gap
from src.apps.retrieval.schemas import Evidence

YEAR = re.compile(r"\b(?:19|20)\d{2}\b")
PREVIOUS_YEAR = re.compile(
    r"\b(?:годом (?:ранее|раньше)|год назад|(?:прошл|предыдущ|минувш)\w* год\w*|"
    r"(?:last|previous|prior) year|year (?:earlier|ago))\b",
    re.I,
)
SAME_PERIOD = re.compile(
    r"\b(?:аналогичн\w* (?:период|квартал)\w*|тот же (?:период|квартал)|"
    r"(?:same|comparable|corresponding) (?:period|quarter))\b",
    re.I,
)
ISSUER = re.compile(r'(?:МКПАО|ПАО|АО|ООО|ОАО|ЗАО)\s+[«"]([\w -]{3,60})[»"]', re.I)
CONSOLIDATED = re.compile(r"консолидированн\w* отч[её]т\w* о прибыл", re.I)
ROW_CELLS = re.compile(r"(?:\s*/\s*\((?:убыток|loss)\))?\s+(?=[(−+\d-])", re.I)
METRIC = re.compile(
    r"\b(?P<adjusted>скорректированн\w* (?:чист\w* )?прибыл\w*|adjusted (?:net )?(?:income|profit|earnings))"
    r"|\b(?P<operating>операционн\w* прибыл\w*|operating (?:income|profit))"
    r"|\b(?P<net>чист\w* (?:прибыл\w*|убыт\w*)|net (?:income|profit|earnings|loss)|прибыл(?:ью|[ьи])\b|profit\b)"
    r"|\b(?P<revenue>выручк\w*|revenues?|net sales)"
    r"|\b(?P<ebitda>EBITDA)\b",
    re.I,
)
PERIOD = re.compile(
    r"\b(?P<q1>(?:перв\w*|first|I|1-?й?) (?:квартал\w*|quarter)|Q1|1Q)"
    r"|\b(?P<q2>(?:втор\w*|second|II|2-?й?) (?:квартал\w*|quarter)|Q2|2Q)"
    r"|\b(?P<q3>(?:трет\w*|third|III|3-?й?) (?:квартал\w*|quarter)|Q3|3Q)"
    r"|\b(?P<q4>(?:четв[её]рт\w*|fourth|IV|4-?й?) (?:квартал\w*|quarter)|Q4|4Q)"
    r"|\b(?P<quarter>(?:три|тр[её]х|three|3) (?:месяц\w*|months))"
    r"|\b(?P<half>полугод\w*|(?:шест\w*|six|6) (?:месяц\w*|months)|first half)"
    r"|\b(?P<nine>(?:девят\w*|nine|9) (?:месяц\w*|months)|(?:три|three|3) (?:квартала|quarters))"
    r"|\b(?P<annual>(?:за|в) (?:весь |полный )?\d{4} г(?:од|оду)?\b|за (?:весь |полный )?год\b|"
    r"годов\w* итог|full[- ]year|(?:for|in) (?:the year )?\d{4}\b|year ended|(?:12|twelve|двенадцать) (?:месяц\w*|months))",
    re.I,
)
ENDS = ("март|march", "июн|june", "сентябр|september", "декабр|december")
QUARTERS = {"q1", "q2", "q3", "q4"}


def statement_issuer(header: list[str]) -> str | None:
    """Only a named consolidated statement can identify a company-wide row."""
    if not header or not (issuer := ISSUER.fullmatch(header[0].strip())):
        return None
    return issuer[1] if CONSOLIDATED.search("\n".join(header[1:])) else None


def periods(text: str) -> list[str]:
    """Preserve the order of period headings for repeated year columns."""
    result = []
    for match in PERIOD.finditer(text):
        period = match.lastgroup
        if period == "quarter":
            date = text[match.end() : match.end() + 55]
            for i, month in enumerate(ENDS, 1):
                if re.search(month, date, re.I):
                    period = f"q{i}"
                    break
        if period:
            result.append(period)
    return result


def normalize_period_numbers(text: str, source: str) -> str:
    """A duration such as nine months can be written in words in a table header."""
    available = set(periods(source))
    return PERIOD.sub(
        lambda m: " " if m.lastgroup in available and not YEAR.search(m.group()) else m.group(),
        text,
    )


def coverage_gaps(query: str, content: str) -> list[Gap]:
    requested, answered = set(periods(query)), set(periods(content))
    gaps: list[Gap] = []
    if "annual" in requested and answered and "annual" not in answered:
        gaps.append("full_year")
    if (requested & QUARTERS) - answered or (
        re.search(
            r"по кварталам|кажд\w* квартал|поквартальн|each quarter|quarter by quarter", query, re.I
        )
        and not requested & QUARTERS
        and not QUARTERS <= answered
    ):
        gaps.append("period")
    asked = {m.lastgroup for m in METRIC.finditer(query)}
    given = {m.lastgroup for m in METRIC.finditer(content)}
    if asked and given and asked - given:
        gaps.append("metric")
    return gaps


def _pages(cited: list[Evidence]) -> Iterator[str]:
    # Never carry a heading or a segment across documents, pages or gaps.
    block: list[str] = []
    previous = None
    for hit in sorted(cited, key=lambda h: (h.document_id, h.chunk_index)):
        if previous and (
            previous.document_id != hit.document_id
            or previous.page_start != hit.page_start
            or previous.chunk_index + 1 != hit.chunk_index
        ):
            yield "\n".join(block)
            block.clear()
        block.append(hit.text)
        previous = hit
    if block:
        yield "\n".join(block)


def _row_values(line: str, years: list[str], headings: list[str], claim: str) -> set[str]:
    """Match unambiguous table columns by year and period, skipping growth columns."""
    values = list(figures(line, mark_percent=True))
    if not years:
        # Multiple table columns with no cited heading cannot establish the
        # claimed reporting period. A year elsewhere on the page is insufficient.
        if len(values) > 1 and periods(claim) and not periods(line) and not YEAR.search(line):
            return set()
        return set(values)
    cells = [v for v in values if not v.endswith("%")]
    if len(cells) != len(years):
        return set(values)
    requested_years = set(YEAR.findall(claim))
    if len(requested_years) == 1:
        year = next(iter(requested_years))
        prior = str(int(year) - 1)
        # "The same period" is meaningful only in a two-value comparison
        # against an actual prior-year column in this table.
        pair = SAME_PERIOD.search(claim) and len(set(figures(claim)) & set(cells)) >= 2
        if {year, prior} <= set(years) and (PREVIOUS_YEAR.search(claim) or pair):
            requested_years.add(prior)
    requested_periods = set(periods(claim))
    if len(set(headings)) > 1 and not requested_periods:
        # A year alone cannot identify the quarter or the year-to-date column.
        return set()
    allowed = set(values) - set(cells)
    for i, (year, value) in enumerate(zip(years, cells, strict=True)):
        if requested_years and year not in requested_years:
            continue
        if headings and len(years) % len(headings) == 0 and requested_periods:
            heading = headings[i * len(headings) // len(years)]
            if heading not in requested_periods and not (
                heading == "quarter" and requested_periods & QUARTERS
            ):
                continue
        allowed.add(value)
    return allowed


def supported_scope(claim: Claim, cited: list[Evidence]) -> bool:
    """Check each amount against its own metric and segment in the cited context."""
    requested = {m.lastgroup for m in METRIC.finditer(claim.text)}
    entity = claim.entity.casefold().strip()
    company = ISSUER.fullmatch(entity)
    issuer_name = company[1] if company else entity
    if not requested and not entity and not periods(claim.text):
        return True
    # Arithmetic is checked separately. Only its operands require source rows.
    text = DIFFERENCE.sub(r"\1 and \2", claim.text)
    needed = set(figures(PERIOD.sub("", text), mark_percent=True)) - set(YEAR.findall(text))
    if not needed:
        return True
    matched_metrics: set[str | None] = set()
    matched_values: set[str] = set()
    claim_periods = set(periods(claim.text))
    for page in _pages(cited):
        if any(unit.search(text) and not unit.search(page) for unit in UNITS):
            continue
        years: list[str] = []
        headings: list[str] = []
        metric = None
        lines = page.splitlines()
        company_table = False
        header_start = 0
        for index, line in enumerate(lines):
            if YEAR.search(line) and not re.search(r"\d", YEAR.sub("", line)):
                years = YEAR.findall(line)
                headings = periods("\n".join(lines[max(0, index - 2) : index + 1]))
                issuer = statement_issuer(lines[header_start:index])
                company_table = bool(issuer and issuer.casefold() == issuer_name)
                header_start = index + 1
                metric = None
                continue
            labels = list(METRIC.finditer(line))
            if labels:
                metric = labels[-1].lastgroup
            elif re.match(r"^(?:налог|процентн|расход|прочие|interest |tax |other )", line, re.I):
                metric = None
            if requested and metric not in requested:
                continue
            if entity and entity not in line.casefold():
                # Never borrow the issuer for a segment row under a metric heading.
                label = METRIC.match(line)
                if not company_table or not label or not ROW_CELLS.match(line, label.end()):
                    continue
            if not re.search(r"\d", line):
                continue
            scope = set(periods(line) or headings)
            if (
                claim_periods
                and scope
                and not scope & claim_periods
                and not ("quarter" in scope and claim_periods & QUARTERS)
            ):
                continue
            if (
                "annual" in claim_periods
                and "annual" not in scope
                and set(periods(page)) - {"annual"}
            ):
                continue
            values = _row_values(line, years, headings, claim.text)
            if needed & values:
                matched_metrics.add(metric)
                matched_values.update(values)
                if needed <= matched_values and requested <= matched_metrics:
                    return True
    return False
