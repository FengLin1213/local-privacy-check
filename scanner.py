"""In-memory, read-only candidate scanner. No content is logged or sent.

The 18-character ID rule checks shape, NOT identity, date or checksum.
This deliberately catches mistyped IDs as well as unrelated long numbers.
Text positions are one-based character offsets, not byte offsets.
"""
from __future__ import annotations

import codecs
import csv
import hashlib
import io
from pathlib import Path
import re

MAX_BYTES = 5 * 1024 * 1024
MAX_LOCATIONS = 200
_FORMATS = frozenset({".txt", ".md", ".csv", ".tsv"})
_VALUES = {"phone": "[PHONE]", "email": "[EMAIL]", "id": "[ID]"}
_SEP = r"[ \t-]{0,3}"
_LOCAL = r"A-Za-z0-9.!#$%&'*+/=?^_`{|}~-"
_LABEL = r"[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?"
_PATTERNS = {
    "email": (rf"(?<![{_LOCAL}])[{_LOCAL}]{{1,64}}@"
              rf"(?:{_LABEL}\.){{1,32}}[A-Za-z]{{2,63}}(?![A-Za-z0-9_-])"),
    "id": (rf"(?<![0-9])[0-9]{{6}}{_SEP}[0-9]{{8}}{_SEP}"
           r"[0-9]{3}[0-9Xx](?![0-9])"),
    "phone": (rf"(?<![0-9])(?:(?:\+?86|0086){_SEP})?1[3-9][0-9]{_SEP}"
              rf"[0-9]{{4}}{_SEP}[0-9]{{4}}(?![0-9])"),
}
# One-to-one folding keeps original positions, punctuation and unmatched text.
_FOLD = {n: n - 0xFEE0 for n in range(0xFF01, 0xFF5F)}
_FOLD.update({ord(c): " " for c in "\u00a0\u3000\u2009\u202f"})
_FOLD.update({ord(c): "-" for c in "‐‑–—"})


def _read(path):
    try:
        if not path.is_file():
            raise ValueError("请选择一个可读取的普通文件。")
        with path.open("rb") as stream:
            raw = stream.read(MAX_BYTES + 1)
    except OSError:
        raise ValueError("文件无法读取，请检查文件是否存在及读取权限。") from None
    return raw


def _decode(raw):
    if len(raw) > MAX_BYTES:
        raise ValueError("文件超过 5 MiB，请先在本机拆分文件。")
    if b"\0" in raw or raw.startswith((codecs.BOM_UTF16_LE, codecs.BOM_UTF16_BE)):
        raise ValueError("文件不是支持的文本格式，请另存为 UTF-8 后重试。")
    options = ("utf-8-sig",) if raw.startswith(codecs.BOM_UTF8) else ("utf-8", "gb18030")
    for encoding in options:
        try:
            return raw, raw.decode(encoding), encoding
        except UnicodeError:
            pass
    raise ValueError("无法识别文本编码，请另存为 UTF-8 后重试。")


def _table(text, delimiter, replace):
    """Parse logical rows; only reserialize rows that actually need redaction."""
    stream = io.StringIO(text, newline="")
    out = io.StringIO(newline="")
    writer = csv.writer(out, delimiter=delimiter, lineterminator="\r\n")
    start = unchanged = 0
    try:
        for row, fields in enumerate(csv.reader(stream, delimiter=delimiter, strict=True), 1):
            end = stream.tell()
            altered = False
            for i, field in enumerate(fields):
                if len(field) >= 6:
                    new = replace(field, row, i + 1)
                    if new != field:
                        fields[i] = new
                        altered = True
            if altered:
                out.write(text[unchanged:start])
                # Quote correctly for either LF or CR in multiline records;
                # restore exactly the original terminator including no final EOL.
                if text[max(start, end - 2):end] == "\r\n":
                    eol = "\r\n"
                elif text[end - 1:end] in ("\n", "\r"):
                    eol = text[end - 1:end]
                else:
                    eol = ""
                writer.writerow(fields)
                if eol != "\r\n":
                    out.seek(out.tell() - 2)
                    out.truncate()
                    out.write(eol)
                unchanged = end
            start = end
    except csv.Error:
        raise ValueError("表格引号格式异常或字段过长，请检查后重新导出 CSV / TSV。") from None
    out.write(text[unchanged:])
    return out.getvalue()


def process(source: Path, kinds: set[str] | None = None) -> tuple[dict, bytes, str]:
    """Return anonymous findings, masked file bytes, and the source SHA-256.

    None selects all kinds. An empty set selects none. Neither source contents
    nor the digest are included in the shareable report. Nothing is written.
    """
    path = Path(source)
    if path.suffix.lower() not in _FORMATS:
        raise ValueError("仅支持 TXT、MD、CSV 和 TSV 文件。")
    return scan_bytes(_read(path), path.suffix, kinds)


def scan_bytes(raw: bytes, extension: str, kinds: set[str] | None = None) -> tuple[dict, bytes, str]:
    """Inspect the same immutable bytes an adapter would send."""
    if not isinstance(raw, bytes):
        raise ValueError("发送前检查要求不可变字节内容。")
    ext = extension.lower()
    if ext not in _FORMATS:
        raise ValueError("仅支持 TXT、MD、CSV 和 TSV 文件。")
    selected = set(_VALUES) if kinds is None else set(kinds)
    if not selected.issubset(_VALUES):
        raise ValueError("不支持所选检测类型。")
    _, text, encoding = _decode(raw)
    digest = hashlib.sha256(raw).hexdigest()
    counts = dict.fromkeys(_VALUES, 0)
    locations = []
    matcher = re.compile("|".join(f"(?P<{k}>{p})" for k, p in _PATTERNS.items() if k in selected))

    def replace(value, row, column=None):
        if len(value) < 6 or not selected:
            return value
        folded = value if value.isascii() else value.translate(_FOLD)
        pieces = []
        last = 0
        for match in matcher.finditer(folded):
            kind = match.lastgroup
            counts[kind] += 1
            if len(locations) < MAX_LOCATIONS:
                locations.append({"kind": kind, "row": row, "column": column or match.start() + 1})
            pieces.extend((value[last:match.start()], _VALUES[kind]))
            last = match.end()
        if not pieces:
            return value
        pieces.append(value[last:])
        return "".join(pieces)

    if ext in {".csv", ".tsv"}:
        redacted = _table(text, "," if ext == ".csv" else "\t", replace)
    else:
        lines = io.StringIO(text, newline="")
        redacted = "".join(replace(line, row) for row, line in enumerate(lines, 1))
    total = sum(counts.values())
    report = {"counts": counts, "locations": locations, "total": total,
              "truncated": total > MAX_LOCATIONS}
    try:
        data = redacted.encode(encoding) if total else raw
    except UnicodeError:
        raise ValueError("副本编码转换失败，请先将文件另存为 UTF-8。") from None
    return report, data, digest
