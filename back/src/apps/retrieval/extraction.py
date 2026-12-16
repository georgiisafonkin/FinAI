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


def header(line: str) -> bool:
    return (
        len(line) <= 120
        and not re.search(r"\d", YEAR.sub("", line))
        and (len(YEAR.findall(line)) >= 2 or bool(SCALE.search(line)))
    )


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
        labels = [
            (match.start(), match.group())
            for match in re.finditer(r"[^\n]+", text)
            if header(match.group())
        ]
        reserve = min(self.size // 4, self.size - self.overlap - 1) if labels else 0
        splitter = RecursiveCharacterTextSplitter(
            chunk_size=self.size - reserve,
            chunk_overlap=self.overlap,
            separators=["\n\n", "\n", " ", ""],
            keep_separator=True,
            add_start_index=True,
        )
        for part in splitter.create_documents([text]):
            chunk = part.page_content
            start = part.metadata["start_index"]
            prefix = ""
            if reserve and not any(header(line) for line in chunk.splitlines()):
                for index, line in reversed(labels):
                    if index >= start:
                        continue
                    if start - index > self.size * 3 or len(prefix) + len(line) + 1 > reserve:
                        break
                    prefix = line + "\n" + prefix
                    if prefix.count("\n") == 2:
                        break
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
