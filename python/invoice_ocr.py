import sys, re, json
import ddddocr


def main():
    path = sys.argv[1]
    ocr = ddddocr.DdddOcr(show_ad=False)
    text = ocr.classification(path)
    t = text or ""
    fields = {}
    m = re.search(r"\d{20}", t)
    if m:
        fields["invoiceNumber"] = m.group(0)
    else:
        m = re.search(r"\d{8}", t)
        if m:
            fields["invoiceNumber"] = m.group(0)
    m = re.search(r"(20\d{2})\s*[年\-/]\s*(\d{1,2})\s*[月\-/]\s*(\d{1,2})", t)
    if m:
        fields["date"] = "%s%02d%02d" % (m.group(1), int(m.group(2)), int(m.group(3)))
    else:
        m = re.search(r"(20\d{2})(\d{2})(\d{2})", t)
        if m:
            fields["date"] = m.group(0)
    amounts = re.findall(r"\d+\.\d{2}", t)
    if amounts:
        fields["amount"] = amounts[-1]
    print(json.dumps({"text": text, "fields": fields}, ensure_ascii=False))


if __name__ == "__main__":
    main()
