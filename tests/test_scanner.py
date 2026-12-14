"""Synthetic fixtures only. Run with: python -m unittest discover -s tests"""
import codecs
import csv
import hashlib
import io
import json
from pathlib import Path
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout

from scanner import process, MAX_BYTES


class ScannerTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)

    def scan(self, data, ext=".txt", kinds=None):
        src = self.root / ("private-original" + ext)
        src.write_bytes(data)
        output = io.StringIO()
        with redirect_stderr(output), redirect_stdout(output):
            report, copy, digest = process(src, kinds)
        self.assertEqual(output.getvalue(), "")
        self.assertEqual(digest, hashlib.sha256(data).hexdigest())
        self.assertEqual(src.read_bytes(), data)
        self.assertEqual(list(self.root.iterdir()), [src])
        return report, copy

    def test_text_report_has_only_locations_and_counts(self):
        src = "注：+86 138-0000-0000\r\nmail: sam+demo@sub.example.invalid\r标识：00000020001340123x"
        report, copy = self.scan(src.encode(), ".MD")
        self.assertEqual(report, {
            "counts": {"id": 1, "email": 1, "phone": 1},
            "locations": [{"kind": "phone", "row": 1, "column": 3},
                          {"kind": "email", "row": 2, "column": 7},
                          {"kind": "id", "row": 3, "column": 4}],
            "total": 3, "truncated": False})
        self.assertEqual(copy.decode(), "注：[PHONE]\r\nmail: [EMAIL]\r标识：[ID]")
        for text in ("private-original", "sam", "138", "标识", "000000", self.temp.name):
            self.assertNotIn(text, json.dumps(report, ensure_ascii=False))

    def test_utf8_signature_and_wide_characters(self):
        src = "姓名，１３８　００００－００００；ａｂ＠ｅｘａｍｐｌｅ．ｃｏｍ\n"
        report, data = self.scan(codecs.BOM_UTF8 + src.encode())
        self.assertEqual(report["total"], 2)
        self.assertEqual(data, "姓名，[PHONE]；[EMAIL]\n".encode("utf-8-sig"))

    def test_gb18030_tsv(self):
        src = "姓名\t电话\r\n示例\t0086-13912340000\r\n"
        report, data = self.scan(src.encode("gb18030"), ".TSV")
        self.assertEqual(report["locations"], [{"row": 2, "column": 2, "kind": "phone"}])
        self.assertEqual(data.decode("gb18030"), "姓名\t电话\r\n示例\t[PHONE]\r\n")

    def test_csv_quotes_multiline_blank_rows_multiple_hits(self):
        src = 'a,b,c\r\n\r\n001,"x, ""quoted""\r\n13800000000 a@b.co",\n002,,000000200001011234'
        report, result = self.scan(src.encode(), ".csv")
        self.assertEqual([(h["row"], h["column"]) for h in report["locations"]],
                         [(3, 2), (3, 2), (4, 3)])
        rows = list(csv.reader(io.StringIO(result.decode(), newline="")))
        self.assertEqual(rows, [["a", "b", "c"], [], ["001", 'x, "quoted"\r\n[PHONE] [EMAIL]', ""],
                                ["002", "", "[ID]"]])
        self.assertEqual(result.decode(), src.replace("13800000000 a@b.co", "[PHONE] [EMAIL]")
                         .replace("000000200001011234", "[ID]"))

    def test_one_logical_cell_not_flattened_csv(self):
        src = '138,0000,0000\r\n"a@b.co",13900000000,\r'
        report, result = self.scan(src.encode(), ".csv", {"phone"})
        self.assertEqual(report["counts"], {"phone": 1, "email": 0, "id": 0})
        self.assertTrue(result.endswith(b"\r"))
        self.assertEqual(result.splitlines()[0], b"138,0000,0000")
        self.assertIn(b"a@b.co", result)

    def test_false_matches_excluded(self):
        src = b'012345678901234567890 138000000001 12900000000 00000020000101123'
        report, result = self.scan(src)
        self.assertEqual(report["total"], 0)
        self.assertEqual(src, result)

    def test_id_and_numeric_mailbox_not_partial_phone(self):
        src = b'138000000000000000 13800000000@example.invalid 000000-20000101-111X'
        report, result = self.scan(src)
        self.assertEqual(report["counts"], {"phone": 0, "email": 1, "id": 2})
        self.assertEqual(result, b"[ID] [EMAIL] [ID]")

    def test_location_limit_does_not_stop_redaction(self):
        report, result = self.scan(b"13800000000\n" * 206)
        self.assertTrue(report["truncated"])
        self.assertEqual(len(report["locations"]), 200)
        self.assertEqual(report["total"], 206)
        self.assertEqual(result, b"[PHONE]\n" * 206)

    def test_empty_selection_preserves_original(self):
        data = b'"13800000000","other"\n'
        report, result = self.scan(data, ".csv", set())
        self.assertEqual(report["total"], 0)
        self.assertEqual(data, result)

    def test_errors_do_not_expose_raw_input_or_filename(self):
        for ext, data in ((".txt", b"demo@b.co\x00"), (".csv", b'"demo@b.co'),
                          (".pdf", b"demo@b.co"), (".txt", b"\xff"),
                          (".txt", b"x" * (MAX_BYTES + 1))):
            with self.subTest(ext=ext, size=len(data)), self.assertRaises(ValueError) as err:
                self.scan(data, ext)
            self.assertNotIn("demo@b.co", str(err.exception))
            self.assertNotIn("private-original", str(err.exception))

    def test_missing_file(self):
        with self.assertRaises(ValueError) as err:
            process(self.root / "private-original.txt")
        self.assertNotIn("private-original", str(err.exception))


if __name__ == "__main__":
    unittest.main()
