"""Local GUI. No network, telemetry or LLM integration."""
from pathlib import Path
import threading
import tkinter as tk
from tkinter import filedialog, messagebox, ttk

from scanner import process, scan_bytes
from report_io import summary_bytes, write_new

LABELS = {
    "phone": "手机号", "email": "电子邮箱",
    "id": "身份证号或疑似证件号",
}
SUPPORTED = [
    ("支持的文件", "*.csv *.tsv *.txt *.md"),
    ("CSV 表格", "*.csv"), ("TSV 表格", "*.tsv"),
    ("文本文件", "*.txt *.md"),
]

class App:
    def __init__(self, root):
        self.root = root
        self.path = None
        self.scanned = None
        self.snapshot = None
        self.busy = False
        self.verdict = tk.StringVar(value="")
        self.reviewed = False
        self.notice = tk.StringVar(value="请选择文件。只读扫描，不上传、不改原件。")
        self.filename = tk.StringVar(value="尚未选择文件")
        self.kinds = {k: tk.BooleanVar(value=True) for k in LABELS}
        root.title("披露前隐私检查 · 离线版")
        root.geometry("840x680")
        root.minsize(640, 560)
        s = ttk.Style()
        s.configure("Title.TLabel", font=("Microsoft YaHei UI", 20, "bold"))
        s.configure("Review.TLabel", font=("Microsoft YaHei UI", 11, "bold"))
        shell = ttk.Frame(root, padding=22)
        shell.pack(fill="both", expand=True)
        ttk.Label(shell, text="披露前隐私检查", style="Title.TLabel").pack(anchor="w")
        ttk.Label(shell, text="发布前复检会检查全部三类字段。仅检查选定文件，不接管其他软件，也不发送文件。", wraplength=560).pack(anchor="w", pady=(4,14))
        files = ttk.Frame(shell)
        files.pack(fill="x")
        self.review_button = ttk.Button(files, text="发布前复检…", command=self.preflight)
        self.review_button.pack(side="left", padx=(0,10))
        self.pick_button = ttk.Button(files, text="选择文件", command=self.choose)
        self.pick_button.pack(side="left", padx=(0,10))
        ttk.Label(files, textvariable=self.filename, width=56).pack(side="left")
        choices = ttk.Frame(shell)
        choices.pack(fill="x", pady=12)
        self.checkboxes=[]
        for k, label in LABELS.items():
            box=ttk.Checkbutton(choices, text=label, variable=self.kinds[k], command=self.changed)
            box.pack(side="left", padx=(0,12))
            self.checkboxes.append(box)
        self.scan_button = ttk.Button(choices, text="开始扫描", command=self.scan, state="disabled")
        self.scan_button.pack(side="right")
        ttk.Label(shell, textvariable=self.verdict, style="Review.TLabel", wraplength=560).pack(anchor="w", pady=(0,8))
        cols = ("kind","row","col")
        pane = ttk.Frame(shell)
        pane.pack(fill="both", expand=True)
        self.table = ttk.Treeview(pane, columns=cols, show="headings", height=12)
        for key, label, width in (("kind","疑似类型",260),("row","记录／行",110),("col","列／字符位置",110)):
            self.table.heading(key, text=label)
            self.table.column(key, width=width, anchor="w")
        scroll = ttk.Scrollbar(pane, orient="vertical", command=self.table.yview)
        self.table.configure(yscrollcommand=scroll.set)
        self.table.pack(side="left", fill="both", expand=True)
        scroll.pack(side="right", fill="y")
        ttk.Label(shell, textvariable=self.notice, wraplength=655).pack(anchor="w", pady=12)
        buttons = ttk.Frame(shell)
        buttons.pack(fill="x")
        self.copy_button = ttk.Button(buttons, text="另存脱敏副本…", command=self.copy, state="disabled")
        self.copy_button.pack(side="left")
        self.report_button = ttk.Button(buttons, text="导出无原文摘要…", command=self.report, state="disabled")
        self.report_button.pack(side="left", padx=10)
        ttk.Label(shell, text="规则会漏检。未检出不代表可公开；姓名、住址、学号、图片等仍需人工复核。", wraplength=650).pack(anchor="w",pady=(10,0))

    def flags(self):
        return {k for k,v in self.kinds.items() if v.get()}

    def update_controls(self):
        for box in self.checkboxes:
            box["state"] = "disabled" if self.busy else "normal"
        self.pick_button["state"] = "disabled" if self.busy else "normal"
        self.review_button["state"] = "disabled" if self.busy else "normal"
        self.scan_button["state"] = "normal" if self.path and self.flags() and not self.busy else "disabled"
        self.report_button["state"] = "normal" if self.scanned is not None and not self.busy else "disabled"
        self.copy_button["state"] = "normal" if self.scanned is not None and self.scanned.get("total",0) and not self.busy else "disabled"

    def changed(self):
        if self.busy:
            return
        self.verdict.set("")
        self.reviewed = False
        self.scanned = self.snapshot = None
        for item in self.table.get_children():
            self.table.delete(item)
        self.notice.set("请扫描所选类型。" if self.path else "请选择文件。")
        self.update_controls()

    def choose(self):
        p = filedialog.askopenfilename(parent=self.root, title="选择本机文件", filetypes=SUPPORTED)
        if p:
            self.path=Path(p)
            self.filename.set(self.path.name)
            self.changed()

    def preflight(self):
        if self.busy:
            return
        p = filedialog.askopenfilename(parent=self.root, title="选择准备发布的本机文件或脱敏副本", filetypes=SUPPORTED)
        if not p:
            return
        self.path = Path(p)
        self.filename.set(self.path.name)
        for var in self.kinds.values():
            var.set(True)
        self.scan(review=True)

    def run_work(self, work, callback, *, review=False):
        self.busy=True
        self.update_controls()
        box=[]
        def task():
            try:
                box.append((True, work()))
            except Exception as e:
                box.append((False, (type(e), str(e) if isinstance(e, ValueError) else "")))
        worker=threading.Thread(target=task, daemon=True)
        worker.start()
        def poll():
            if worker.is_alive():
                self.root.after(60,poll)
                return
            self.busy=False
            ok,data=box[0] if box else (False,(RuntimeError,""))
            if ok:
                callback(data)
            else:
                cls,msg=data
                if review:
                    self.verdict.set("已拦截：复检未完成，请先解决下方问题。")
                if cls is FileExistsError:
                    msg="目标文件已存在。未覆盖，请换一个新文件名。"
                elif not msg:
                    msg="文件无法读取或保存。请确认文件类型和本机权限。"
                self.notice.set(msg)
                messagebox.showwarning("没有完成操作",msg,parent=self.root)
            self.update_controls()
        self.root.after(60,poll)

    def scan(self, *, review=False):
        self.reviewed = False
        self.verdict.set("发布前复检中，请勿发送…" if review else "")
        self.scanned = self.snapshot = None
        for item in self.table.get_children():
            self.table.delete(item)
        path,kinds=self.path,self.flags()
        self.notice.set("正在本机扫描…")
        def done(result):
            meta,digest=result
            if path != self.path or kinds != self.flags():
                self.changed()
                return
            self.scanned,self.snapshot=meta,digest
            self.reviewed = review
            if review:
                self.verdict.set("已拦截：有疑似敏感字段。建议另存脱敏副本。"
                                 if meta["total"] else "未发现支持类型，仍需人工确认。")
            for hit in meta.get("locations",[]):
                self.table.insert("", "end", values=(
                    LABELS.get(hit["kind"],"疑似字段"), hit["row"], hit.get("column") or "—"))
            counts=meta.get("counts",{})
            text="；".join(f"{LABELS[k]} {counts.get(k,0)} 项" for k in LABELS if k in kinds)
            if meta.get("truncated"):
                text+="。仅展示前 200 项位置；替换时仍处理全部匹配。"
            if not meta.get("total") and not review:
                text+="。未检出不代表可以公开。"
            self.notice.set(text)
        def work():
            meta,_,digest=process(path,None if review else kinds)
            return meta,digest
        self.run_work(work,done,review=review)

    def copy(self):
        if not self.scanned:
            return
        path,kinds,stamp=self.path,self.flags(),self.snapshot
        review = self.reviewed
        if not messagebox.askokcancel("另存副本","将替换上次扫描所选类型的全部匹配项。只新建副本，不改原件。继续？",parent=self.root):
            return
        p=filedialog.asksaveasfilename(parent=self.root,title="另存新副本",
            initialfile=f"{path.stem}_脱敏{path.suffix}",defaultextension=path.suffix,
            filetypes=[("与原件同格式",f"*{path.suffix}")],confirmoverwrite=False)
        if not p:
            return
        target=Path(p)
        if target.suffix.lower()!=path.suffix.lower():
            self.notice.set("请保留原文件的扩展名。")
            return
        def work():
            _,data,digest=process(path,None if review else kinds)
            if digest!=stamp:
                raise ValueError("原件自上次扫描后已改动。请重新扫描后再另存。")
            if review and scan_bytes(data,path.suffix)[0]["total"]:
                raise ValueError("副本复检仍有疑似敏感字段，未创建文件。")
            write_new(target,data)
        notice = ("已另存并复检副本。上方仍是原件结果；请人工确认副本，文件尚未发送。"
                  if review else "已另存脱敏副本。打开副本人工复核后再发送。")
        self.run_work(work,lambda _:self.notice.set(notice))

    def report(self):
        if self.scanned is None:
            return
        p=filedialog.asksaveasfilename(parent=self.root,title="导出无原文摘要",
            initialfile="扫描摘要.json",defaultextension=".json",filetypes=[("JSON","*.json")],confirmoverwrite=False)
        if not p:
            return
        data=summary_bytes(self.scanned,self.flags())
        self.run_work(lambda:write_new(Path(p),data),lambda _:self.notice.set("已保存摘要。不含原文、匹配值、文件名或路径。"))

def main():
    root=tk.Tk()
    App(root)
    root.mainloop()

if __name__=="__main__":
    main()
