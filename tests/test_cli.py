import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

CLI = Path(__file__).resolve().parents[1]/"cli.py"

class CliChecks(unittest.TestCase):
    def test_end_to_end_and_nonoverwrite(self):
        with tempfile.TemporaryDirectory() as td:
            src=Path(td)/"do-not-echo.csv"
            src.write_bytes(b"label,contact\r\nfictional,trial@example.invalid\r\n")
            before=hashlib.sha256(src.read_bytes()).digest()
            dst=Path(td)/"safe.csv"
            def run(*args):
                return subprocess.run([sys.executable,str(CLI),*map(str,args)],capture_output=True)
            scan=run("scan",src)
            self.assertEqual(scan.returncode,0,scan.stderr)
            meta=json.loads(scan.stdout)
            self.assertEqual(meta["total"],1)
            self.assertEqual(meta["counts"]["email"],1)
            self.assertNotIn(b"trial@",scan.stdout)
            self.assertNotIn(b"do-not-echo",scan.stdout)
            self.assertFalse(dst.exists())
            masked=run("redact",src,"--out",dst)
            self.assertEqual(masked.returncode,0,masked.stderr)
            self.assertNotIn(b"trial@",dst.read_bytes())
            self.assertNotEqual(dst.read_bytes(),src.read_bytes())
            self.assertNotEqual(run("redact",src,"--out",src).returncode,0)
            self.assertNotEqual(run("redact",src,"--out",dst).returncode,0)
            self.assertEqual(hashlib.sha256(src.read_bytes()).digest(),before)
