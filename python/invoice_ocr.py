import sys
import re
import json
import ddddocr


def pdf_to_image(path):
    import fitz
    doc = fitz.open(path)
    try:
        pix = doc[0].get_pixmap(dpi=200)
        return pix.tobytes("png")
    finally:
        doc.close()


def to_bytes(path):
    low = path.lower()
    if low.endswith(".pdf"):
        return pdf_to_image(path)
    return open(path, "rb").read()


def parse_fields(t):
    fields = {}
    m = re.search(r"\d{20}", t)
    if m:
        fields["invoiceNumber"] = m.group(0)
    else:
        m = re.search(r"(?<!\d)\d{8}(?!\d)", t)
        if m:
            fields["invoiceNumber"] = m.group(0)
    code = None
    for cand in re.findall(r"(?<!\d)(?:\d{12}|\d{10})(?!\d)", t):
        if cand != fields.get("invoiceNumber"):
            code = cand
            break
    if code:
        fields["invoiceCode"] = code
    m = re.search(r"(20\d{2})\s*[年\-/]\s*(\d{1,2})\s*[月\-/]\s*(\d{1,2})", t)
    if m:
        fields["date"] = "%s%02d%02d" % (m.group(1), int(m.group(2)), int(m.group(3)))
    else:
        m = re.search(r"(?<!\d)(20\d{2})(\d{2})(\d{2})(?!\d)", t)
        if m:
            fields["date"] = m.group(0)
    amounts = re.findall(r"\d[\d,]*\.\d{2}", t)
    if amounts:
        fields["amount"] = amounts[-1].replace(",", "")
    return fields


def main():
    path = sys.argv[1]
    ocr = ddddocr.DdddOcr(show_ad=False)
    data = to_bytes(path)
    text = ocr.classification(data) or ""
    print(json.dumps({"text": text, "fields": parse_fields(text)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
