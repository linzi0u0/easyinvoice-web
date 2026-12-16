import os
import sys
import json
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.path.join(ROOT, ".data")
SRC = os.path.join(DATA, "results")


def workbook(rows, target):
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE
    from openpyxl.utils import get_column_letter
    from datetime import datetime
    from decimal import Decimal

    book = Workbook()
    sheet = book.active
    sheet.title = "查验明细"
    sheet.freeze_panes = "C2"
    sheet.sheet_view.showGridLines = False
    sheet.append(["序号", "发票号码", "发票代码", "开票日期", "金额（元）", "状态", "记录结论", "补充说明", "截图文件（ZIP 内）"])
    for column, width in enumerate([8, 26, 18, 16, 20, 14, 26, 42, 48], 1):
        sheet.column_dimensions[get_column_letter(column)].width = width
    for cell in sheet[1]:
        cell.font = Font(name="Microsoft YaHei", bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="214780")
        cell.alignment = Alignment(vertical="center", horizontal="center")
    sheet.row_dimensions[1].height = 28
    states = {"pending": "排队中", "running": "处理中", "done": "已记录", "failed": "失败"}
    for index, row in enumerate(rows, 1):
        values = [index, row["invoiceNumber"], row["invoiceCode"],
                  datetime.strptime(row["date"], "%Y%m%d").date(), Decimal(row["amount"]),
                  states[row["status"]], row.get("outcome"), row.get("detail"),
                  row["id"] + ".png" if row.get("hasScreenshot") else None]
        sheet.row_dimensions[index+1].height = 32
        for col, value in enumerate(values, 1):
            cell = sheet.cell(index+1, col)
            if isinstance(value, str):
                cell.value = ILLEGAL_CHARACTERS_RE.sub("", value)
                cell.data_type = "s"  # Preserve identifiers and never evaluate user input.
            else:
                cell.value = value
            cell.alignment = Alignment(vertical="center", wrap_text=col in (7, 8))
            if index % 2:
                cell.fill = PatternFill("solid", fgColor="EFF5FF")
        sheet.cell(index+1, 4).number_format = "yyyy-mm-dd"
        sheet.cell(index+1, 5).number_format = '#,##0.00;[Red]-#,##0.00'
    sheet.auto_filter.ref = sheet.dimensions
    book.save(target)


def main():
    os.makedirs(SRC, exist_ok=True)
    out = os.path.join(DATA, "results.zip")
    source = os.path.join(SRC, "results.json")
    if os.path.isfile(source):
        with open(source, encoding="utf-8") as file:
            workbook(json.load(file), os.path.join(SRC, "results.xlsx"))
    n = 0
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for fn in os.listdir(SRC):
            p = os.path.join(SRC, fn)
            if os.path.isfile(p):
                z.write(p, arcname=fn)
                n += 1
    print(json.dumps({"ok": True, "zip": out, "files": n}))


if __name__ == "__main__":
    main()
