import logging
import re
from collections.abc import Generator, Iterator
from dataclasses import dataclass
from io import BufferedReader
from typing import BinaryIO, cast

import pdfplumber
from langchain_text_splitters import RecursiveCharacterTextSplitter

from src.core.logging import event
from src.shared.errors import AppError

# Repeat short scale notes and year columns, never rows containing amounts.
YEAR = re.compile(r"\b(?:19|20)\d{2}\b")
SCALE = re.compile(
    r"\b(?:thousands|millions|billions|млн|млрд|тыс|тысяч\w*|миллион\w*|миллиард\w*)\b", re.I
)
DATE = re.compile(
    r"\b(?:\d{1,2}[./-]\d{1,2}[./-](?:19|20)\d{2}|(?:19|20)\d{2}-\d{2}-\d{2}"
    r"|\d{1,2}\s+(?:января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)"
    r"\s+(?:19|20)\d{2})\b",
    re.I,
)
CURRENCY = re.compile(r"\b(?:RUB|USD|EUR|руб\w*|доллар\w*|евро|rubles?|dollars?)\b|[₽$€]", re.I)
PERIOD = re.compile(
    r"\b(?:year|period|ended|as of|год\w*|период\w*|показател\w*|наименование|metric|item)\b", re.I
)


def header(line: str) -> bool:
    # Amount rows must never become repeated labels.
    if len(line) > 120 or re.search(r"\d", YEAR.sub("", DATE.sub("", line))):
        return False
    years = YEAR.findall(line)
    return bool(
        len(years) >= 2
        or DATE.search(line)
        or (years and PERIOD.search(line))
        or SCALE.search(line)
        or CURRENCY.fullmatch(line.strip(" ()."))
    )


def sections(text: str) -> Iterator[tuple[str, str]]:
    """Separate consecutive heading lines and their rows from ordinary prose."""
    lines = text.splitlines()
    start = i = 0
    while i < len(lines):
        if not header(lines[i]):
            i += 1
            continue
        heading = i
        while i < len(lines) and header(lines[i]):
            i += 1
        rows = i
        while i < len(lines) and not header(lines[i]) and re.search(r"\d", lines[i]):
            i += 1
        if rows == i:
            continue
        if start < heading:
            yield "", "\n".join(lines[start:heading])
        yield "\n".join(lines[heading:rows]), "\n".join(lines[rows:i])
        start = i
    if start < len(lines):
        yield "", "\n".join(lines[start:])


@dataclass(frozen=True)
class Passage:
    page: int
    text: str


class Extractor:
    def __init__(self, size: int, overlap: int) -> None:
        self.size = size
        self.overlap = overlap
        self.page_count = 0
        self.current_page: int | None = None

    def split(self, text: str) -> Iterator[str]:
        # Short pages already contain all labels and nearby notes.
        if len(text) <= self.size:
            if text.strip():
                yield text.strip()
            return
        for heading, body in sections(text):
            prefix = heading + "\n" if heading else ""
            # Respect the configured overlap and keep the original text if the
            # heading would leave too little room for a complete row.
            if len(prefix) > min(self.size // 2, self.size - self.overlap - 1):
                body, prefix = prefix + body, ""
            splitter = RecursiveCharacterTextSplitter(
                chunk_size=self.size - len(prefix),
                chunk_overlap=self.overlap,
                separators=["\n", " ", ""] if prefix else ["\n\n", "\n", " ", ""],
                keep_separator=True,
            )
            for chunk in splitter.split_text(body):
                yield prefix + chunk

    def passages(self, file: BinaryIO) -> Generator[Passage]:
        try:
            with pdfplumber.open(cast(BufferedReader, file)) as pdf:
                self.page_count = len(pdf.pages)
                event("pdf.opened", pages=self.page_count)
                for page in pdf.pages:
                    self.current_page = page.page_number
                    try:
                        # A single spatial text pass includes table rows and nearby notes.
                        text = page.dedupe_chars().extract_text(x_tolerance=2, y_tolerance=3)
                        count = 0
                        for chunk in self.split(text.replace("\x00", "")):
                            count += 1
                            yield Passage(page.page_number, chunk)
                        event(
                            "pdf.page.extracted",
                            level=logging.DEBUG,
                            page=page.page_number,
                            chunks=count,
                        )
                    finally:
                        page.close()
        except Exception:
            raise AppError(
                "PDF_EXTRACTION_FAILED",
                "The PDF could not be read. Check for damage or encryption.",
            ) from None
