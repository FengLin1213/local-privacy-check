import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from guard import Blocked,before_send
from scanner import scan_bytes

GUARD=Path(__file__).resolve().parents[1]/"guard.py"

class GateChecks(unittest.TestCase):
    def test_blocked_publisher_never_called(self):
        calls=[]
        for payload,ext in [(b"demo@example.invalid",".txt"),
                            (b"broken\0",".txt"),(b"plain",".docx"),(b'"open',".csv")]:
            with self.assertRaises(ValueError):
                before_send(payload,ext,calls.append,human_reviewed=True)
        self.assertEqual(calls,[])

    def test_gate_checks_all_three(self):
        for data,kind in [(b"13800000000","phone"),(b"qa@example.invalid","email"),
                          (b"00000020000101000X","id")]:
            with self.assertRaises(Blocked) as ctx:
                before_send(data,".txt",lambda _:self.fail("publisher called"),human_reviewed=True)
            self.assertEqual(ctx.exception.report["counts"][kind],1)
            self.assertNotIn(data.decode(),json.dumps(ctx.exception.report))

    def test_review_requires_true_and_uses_exact_payload(self):
        data=b"General notice, no contact details.\r\n"
        seen=[]
        for review in [False,1,"yes"]:
            with self.assertRaises(ValueError):
                before_send(data,".txt",seen.append,human_reviewed=review)
        self.assertFalse(seen)
        before_send(data,".txt",seen.append,human_reviewed=True)
        self.assertIs(seen[0],data)

    def test_cli_block_then_prepare_then_check(self):
        with tempfile.TemporaryDirectory() as tmp:
            src=Path(tmp)/"source.csv";dst=Path(tmp)/"copy.csv"
            raw=b"field,data\r\nplaceholder,local@example.invalid\r\n"
            src.write_bytes(raw)
            def invoke(*args):
                return subprocess.run([sys.executable,str(GUARD),*map(str,args)],capture_output=True)
            blocked=invoke("check",src)
            self.assertEqual(blocked.returncode,10)
            self.assertNotIn(b"example.invalid",blocked.stdout+blocked.stderr)
            self.assertFalse(dst.exists())
            self.assertEqual(invoke("prepare",src,"--out",dst).returncode,0)
            self.assertEqual(dst.read_bytes(),b"field,data\r\nplaceholder,[EMAIL]\r\n")
            self.assertEqual(src.read_bytes(),raw)
            self.assertEqual(invoke("check",dst).returncode,0)
            self.assertEqual(invoke("prepare",src,"--out",dst).returncode,2)
            self.assertEqual(invoke("prepare",src,"--out",src).returncode,2)

    def test_unsupported_file_and_known_gap(self):
        with tempfile.TemporaryDirectory() as tmp:
            a=Path(tmp)/"doc.docx";a.write_bytes(b"not a supported file")
            r=subprocess.run([sys.executable,str(GUARD),"check",str(a)],capture_output=True)
            self.assertEqual(r.returncode,2)
        # A known coverage gap; this is not a safety assertion.
        report,_,_=scan_bytes("虚构姓名：示例甲".encode(),".txt")
        self.assertEqual(report["total"],0)
        with self.assertRaises(ValueError):
            before_send("虚构姓名：示例甲".encode(),".txt",
                        lambda _:self.fail("publisher called"),human_reviewed=False)
