import json
import re
import sys
import unicodedata
from datetime import datetime
from pathlib import Path


def parse_fields(source):
    text = re.sub(r"[ \t]", "", unicodedata.normalize("NFKC", source))
    fields = {}
    match = re.search(r"(20\d\d)[年./-](\d{1,2})[月./-](\d{1,2})", text)
    if match:
        try:
            fields["date"] = datetime(*map(int, match.groups())).strftime("%Y%m%d")
        except ValueError:
            pass
    elif match := re.search(r"(?<!\d)20\d{6}(?!\d)", text):
        try:
            fields["date"] = datetime.strptime(match[0], "%Y%m%d").strftime("%Y%m%d")
        except ValueError:
            pass
    number = re.search(r"(?:发票号码|票号):?\s*(\d{20}|\d{8})(?!\d)", text)
    if number:
        fields["invoiceNumber"] = number[1]
    elif number := re.search(r"(?<!\d)\d{20}(?!\d)", text):
        fields["invoiceNumber"] = number[0]
    else:
        for value in re.findall(r"(?<!\d)\d{8}(?!\d)", text):
            if value != fields.get("date"):
                fields["invoiceNumber"] = value
                break
    if len(fields.get("invoiceNumber", "")) == 8:
        code = re.search(r"(?<!\d)(?:\d{12}|\d{10})(?!\d)", text)
        if code:
            fields["invoiceCode"] = code[0]
    total = re.search(r"(?:小写\)?|价税合计|总金额)[:¥\s]*(-?\d[\d,]*\.\d{2})", text)
    amounts = re.findall(r"-?\d[\d,]*\.\d{2}(?!\d)", text)
    if amounts:
        fields["amount"] = (total[1] if total else amounts[-1]).replace(",", "")
    return fields


def recognize(path):
    if path.suffix.lower() == ".pdf":
        import pymupdf
        with pymupdf.open(path) as doc:
            page = doc[0]
            text = page.get_text()
            fields = parse_fields(text)
            if all(key in fields for key in ("invoiceNumber", "amount", "date")):
                return text
            scale = min(2.5, 2400 / max(page.rect.width, page.rect.height))
            data = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale)).tobytes("png")
    else:
        from PIL import Image
        with Image.open(path) as image:
            if image.width * image.height > 24000000:
                raise ValueError("image too large")
        data = path.read_bytes()
    try:
        from rapidocr_onnxruntime import RapidOCR
    except ImportError:
        import ddddocr
        return ddddocr.DdddOcr(show_ad=False).classification(data) or ""
    lines, _ = RapidOCR(intra_op_num_threads=2, inter_op_num_threads=1)(data)
    return "\n".join(line[1] for line in (lines or []))


if __name__ == "__main__":
    text = recognize(Path(sys.argv[1]))
    print(json.dumps({"text": text, "fields": parse_fields(text)}, ensure_ascii=False))
