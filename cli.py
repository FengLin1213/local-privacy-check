"""Offline CLI alternative for the graphical tool."""
import argparse
from pathlib import Path
import sys
from report_io import KINDS, summary_bytes, write_new
from scanner import process

def main(argv=None):
    p=argparse.ArgumentParser(description="本机隐私检查；扫描不写文件。")
    sub=p.add_subparsers(dest="action",required=True)
    for name in ("scan","redact"):
        s=sub.add_parser(name)
        s.add_argument("source",type=Path,metavar="INPUT")
        s.add_argument("--kind",action="append",choices=KINDS,help="可重复。不传则扫描所有类型。")
        if name=="redact":
            s.add_argument("--out",type=Path,required=True,metavar="NEW_FILE")
    a=p.parse_args(argv)
    kinds=set(a.kind or KINDS)
    if a.action=="redact" and a.source.suffix.lower()!=a.out.suffix.lower():
        print("错误：副本扩展名必须与原件一致。",file=sys.stderr)
        return 2
    try:
        report,data,_=process(a.source,kinds)
        if a.action=="redact":
            write_new(a.out,data)
        sys.stdout.buffer.write(summary_bytes(report,kinds))
        return 0
    except FileExistsError:
        print("错误：目标已存在，未覆盖。",file=sys.stderr)
    except ValueError as e:
        print("错误："+str(e),file=sys.stderr)
    except OSError:
        print("错误：文件无法读取或保存。请检查本机权限。",file=sys.stderr)
    return 2

if __name__=="__main__":
    raise SystemExit(main())
