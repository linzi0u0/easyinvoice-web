import unittest

from python.invoice_ocr import parse_fields


class InvoiceAmountTest(unittest.TestCase):
    def test_detached_totals_before_line_items(self):
        text = "价税合计（大写）\n（小写）\n购买方\n￥1,000.12\n¥90.01\n大写\n￥1,090.13\n13.00\n1.17"
        self.assertEqual(parse_fields(text)["amount"], "1090.13")

    def test_visual_order(self):
        text = "合 计 ¥105.00 ¥9.45\n价税合计（大写）壹佰元 （小写）¥114.45\n备注 1.13"
        self.assertEqual(parse_fields(text)["amount"], "114.45")

    def test_ambiguous_line_items(self):
        self.assertNotIn("amount", parse_fields("金额 税额\n12.00 1.08\n5.00 0.45"))
        self.assertNotIn("amount", parse_fields("¥12.00\n¥1.08\n¥14.00"))

    def test_signed_invoice_and_simple_amount(self):
        self.assertEqual(parse_fields("（小写）￥-1,002.50")["amount"], "-1002.50")
        self.assertEqual(parse_fields("金额：90.00")["amount"], "90.00")


if __name__ == "__main__":
    unittest.main()
