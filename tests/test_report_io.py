import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from report_io import summary_bytes,write_new

class ReportCases(unittest.TestCase):
    def test_no_values_paths_or_filename(self):
        meta={"counts":{"email":1},"total":1,"truncated":False,"path":"DO_NOT_EXPOSE",
              "locations":[{"kind":"email","row":2,"column":3,"value":"secret@example.invalid"}]}
        out=summary_bytes(meta,{"email"}).decode()
        self.assertNotIn("DO_NOT_EXPOSE",out)
        self.assertNotIn("example",out)
        self.assertEqual(json.loads(out)["locations"],[{"kind":"email","row":2,"column":3}])

    def test_exclusive_write_guards_original(self):
        with TemporaryDirectory() as td:
            f=Path(td)/"original.csv"
            write_new(f,b"original")
            with self.assertRaises(FileExistsError):
                write_new(f,b"modified")
            self.assertEqual(f.read_bytes(),b"original")

    def test_exclusive_write_guards_symlink(self):
        with TemporaryDirectory() as td:
            a,b=Path(td)/"input.csv",Path(td)/"other.csv"
            write_new(a,b"original")
            try:
                b.symlink_to(a)
            except OSError:
                self.skipTest("symlink requires permission")
            with self.assertRaises(FileExistsError):
                write_new(b,b"modified")
            self.assertEqual(a.read_bytes(),b"original")
