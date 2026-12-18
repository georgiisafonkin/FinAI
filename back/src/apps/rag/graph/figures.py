import re
from collections.abc import Iterator
from decimal import Decimal

# Horizontal spaces only. Never combine amounts from consecutive PDF rows.
SPACE = r"[ \u00a0\u2009\u202f]"
MINUS = r"(?:[-−﹣－‒–]|—(?=\d))"
SIGN = rf"(?:{MINUS}|\+|\b(?:минус|minus|negative|плюс|plus)\b)"
# Avoid merging adjacent integer columns such as "125 320". A decimal
# suffix, a narrow/nonbreaking space or repeated groups disambiguate them.
MAGNITUDE = re.compile(
    r"\d{1,3}(?:,\d{3})+\.\d+|\d{1,3}(?:\.\d{3})+,\d+"
    r"|\d{1,3}(?:(?:,\d{3}){2,}|(?:\.\d{3}){2,})(?!\d|[.,]\d)"
    rf"|\d{{1,3}}(?:{SPACE}\d{{3}})+[.,]\d+"
    r"|\d{1,3}(?:[\u00a0\u2009\u202f]\d{3})+(?!\d)"
    r"|\d{1,3}(?: \d{3}){2,}(?!\d)|\d{1,2} \d{3}(?!\d)"
    r"|\d{3} \d{3}(?=\s*(?:₽|€|\$|руб|RUB|USD|EUR|\)))"
    r"|\d+(?:[.,]\d+)*"
)
CURRENCY = r"(?:[$€₽]|руб\.?|рублей|рубля|рубль|RUB|USD|EUR)"
SIGNED = rf"(?:{SIGN}{SPACE}*)?(?:{CURRENCY}{SPACE}*)?(?:{MAGNITUDE.pattern})"
NUMBER = re.compile(
    rf"\({SPACE}*{SIGNED}{SPACE}*(?:(?:млн|млрд|тыс|million|billion)\.?{SPACE}*)?"
    rf"(?:{CURRENCY}|%)?{SPACE}*\)"
    rf"|(?<!\d)(?:{SIGNED})",
    re.I,
)
OPERAND = r"\d{1,18}(?:[.,]\d{1,2})?"
AMOUNT = rf"(?:\({OPERAND}\)|(?:{SIGN} *)?{OPERAND})"
DIFFERENCE = re.compile(
    rf"(?<![\d.,−+(-])(?<!\d )({AMOUNT}) +[−-] +({AMOUNT}) *= *({AMOUNT})(?!\d|[.,]\d)", re.I
)


CURRENCIES = {
    re.compile(r"\b(?:RUB|RUR|rubles?|roubles?|руб\w*)\b|₽", re.I): ("рублей", "RUB"),
    re.compile(r"\b(?:USD|dollars?|доллар\w*)\b|\$", re.I): ("долларов", "USD"),
    re.compile(r"\b(?:EUR|euros?|евро)\b|€", re.I): ("евро", "EUR"),
}
SCALES = {
    re.compile(r"\b(?:thousands?|тыс|тысяч\w*)\b", re.I): ("тыс.", "thousand"),
    re.compile(r"\b(?:millions?|mln|млн|миллион\w*)\b", re.I): ("млн", "million"),
    re.compile(r"\b(?:billions?|bln|млрд|миллиард\w*)\b", re.I): ("млрд", "billion"),
}
UNITS = [*CURRENCIES, *SCALES, re.compile(r"\b(?:percent|процент\w*)\b|%", re.I)]


def _figure(number: str) -> str:
    """Canonicalize one signed amount without rounding or converting units."""
    match = MAGNITUDE.search(number)
    if not match:
        return number
    sign = number[: match.start()]
    negative = "(" in sign or re.search(r"[-−﹣－‒–—]|минус|minus|negative", sign, re.I)
    digits = "".join(match.group().split())
    if "," in digits and "." in digits:
        group = "," if digits.rfind(".") > digits.rfind(",") else "."
        digits = digits.replace(group, "")
    elif re.fullmatch(r"\d{1,3}(?:[.,]\d{3}){2,}", digits):
        digits = re.sub(r"[.,]", "", digits)
    # Keep compound dates and ambiguous single thousands separators literal.
    if not re.fullmatch(r"\d+(?:[.,]\d+)?", digits) or re.search(r"[.,]\d{3}$", digits):
        return ("-" if negative else "") + digits
    value = Decimal(digits.replace(",", "."))
    canonical = format(value, "f")
    if "." in canonical:
        canonical = canonical.rstrip("0").rstrip(".")
    return ("-" if negative and value else "") + canonical


# A loss stated in prose uses a positive magnitude. Do not apply this
# interpretation to a combined statement label such as "profit/(loss)".
LOSS = re.compile(
    r"\b(?:убыток|убытка|убытком|loss)\b(?!\))"
    r"(?:\s+(?:за|в|размере|сумме|составил\w*|равен|компании|группы|"
    r"перв\w*|втор\w*|трет\w*|четв[её]рт\w*|квартал\w*|год\w*|(?:19|20)\d{2}|"
    r"of|was|for|the|quarter|first|second|third|fourth|amounted|to)){0,12}[\s:—]*$",
    re.I,
)


def figures(text: str, *, mark_percent: bool = False) -> Iterator[str]:
    for match in NUMBER.finditer(text):
        value = _figure(match.group())
        prefix = text[max(0, match.start() - 100) : match.start()].split("\n")[-1]
        if (
            not value.startswith("-")
            and value != "0"
            and not re.fullmatch(r"(?:19|20)\d{2}", value)
            and LOSS.search(prefix)
        ):
            value = "-" + value
        if mark_percent and (
            "%" in match.group()
            or re.match(r"\s*(?:%|percent\b|процент\w*)", text[match.end() :], re.I)
        ):
            value += "%"
        yield value


def _figures(text: str) -> set[str]:
    return set(figures(text))


def supported_figures(answer: str, text: str) -> bool:
    reported = _figures(text)
    # Only an explicit, exact change may introduce a new value at the result position.
    start = 0
    for match in DIFFERENCE.finditer(answer):
        later, earlier, change = map(_figure, match.groups())
        if not {later, earlier} <= reported or Decimal(later) - Decimal(earlier) != Decimal(change):
            return False
        if not _figures(answer[start : match.start()]) <= reported:
            return False
        start = match.end()
    return _figures(answer[start:]) <= reported
