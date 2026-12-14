"""Rule-based local gate. No outbound service is shipped or configured."""
import argparse
from pathlib import Path
import sys

from report_io import KINDS, summary_bytes, write_new
from scanner import process, scan_bytes

BLOCKED=10
ERROR=2

class Blocked(ValueError):
    def __init__(self, report):
        super().__init__("发现疑似敏感字段，未放行原文。")
        self.report=report

def before_send(payload: bytes, extension: str, publish, *, human_reviewed: bool=False):
    """Block recognized matches or scanner errors before calling a supplied publisher.

    The caller must arrange actual human review and call this at each outbound
    boundary. The checked immutable bytes are passed unchanged. No retries,
    credentials, upload, or publisher implementation are included here.
    """
    report,_,_=scan_bytes(payload,extension)
    if report["total"]:
        raise Blocked(report)
    if human_reviewed is not True:
        raise ValueError("未确认人工复核，不调用发送函数。")
    return publish(payload)

def main(argv=None):
    parser=argparse.ArgumentParser(description="本地发送前拦截：命中或扫描失败时阻断。不会上传。")
    sub=parser.add_subparsers(dest="command",required=True)
    sub.add_parser("check",help="只检查，退出码供发布脚本判断").add_argument("source",type=Path)
    prep=sub.add_parser("prepare",help="明确请求生成脱敏副本，再复检")
    prep.add_argument("source",type=Path)
    prep.add_argument("--out",type=Path,required=True)
    args=parser.parse_args(argv)
    try:
        if args.command=="prepare" and args.source.suffix.lower()!=args.out.suffix.lower():
            raise ValueError("副本扩展名必须与原件一致。")
        report,masked,_=process(args.source)
        if args.command=="check":
            sys.stdout.buffer.write(summary_bytes(report,KINDS))
            if report["total"]:
                print("已拦截：有疑似敏感字段。",file=sys.stderr)
                return BLOCKED
        else:
            residual,_,_=scan_bytes(masked,args.source.suffix)
            if residual["total"]:
                sys.stdout.buffer.write(summary_bytes(residual,KINDS))
                print("已拦截：复检仍有疑似字段，未创建副本。",file=sys.stderr)
                return BLOCKED
            write_new(args.out,masked)
            sys.stdout.buffer.write(summary_bytes(report,KINDS))
            print("副本已另存、已复检，尚未发送。",file=sys.stderr)
        print("未检出支持类型；仍须人工复核后才能公开。",file=sys.stderr)
        return 0
    except ValueError as e:
        print("已拦截："+str(e),file=sys.stderr)
    except FileExistsError:
        print("已拦截：目标已存在，未覆盖。",file=sys.stderr)
    except OSError:
        print("已拦截：无法读写文件。",file=sys.stderr)
    return ERROR

if __name__=="__main__":
    raise SystemExit(main())
