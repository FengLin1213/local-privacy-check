/* 名单对账: dependency-free CSV parsing and profiling. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object' && module.exports) module.exports=api;
  else root.CSVCheck=api;
})(globalThis,function(){
  'use strict';
  const MAX_ROWS=50001, MAX_COLUMNS=500, MAX_CELLS=1000000;
  function parse(input,delimiter=',',limit=MAX_ROWS){
    if(![',',';','\t'].includes(delimiter)) throw Error('不支持的分隔符');
    const s=input.replace(/^\uFEFF/,'');
    const rows=[];let row=[], field='', mode=0, line=1, cells=0, openLine=1;
    const push=()=>{row.push(field);field='';mode=0;
      if(row.length>MAX_COLUMNS||++cells>MAX_CELLS) throw Error('超过 500 列或 100 万单元格。请拆分文件后再试。');
    };
    const end=()=>{push();rows.push(row);row=[];};
    for(let i=0;i<s.length;i++){
      const c=s[i];
      if(mode===2){
        if(c==='"'){if(s[i+1]==='"'){field+='"';i++;}else mode=3;}
        else{field+=c;if(c==='\n'||(c==='\r'&&s[i+1]!=='\n'))line++;}
        continue;
      }
      if(c===delimiter){push();continue;}
      if(c==='\n'||c==='\r'){
        end();if(rows.length>=limit){if(limit===MAX_ROWS&&i+(s[i+1]==='\n'&&c==='\r'?2:1)<s.length)throw Error('超过 5 万条数据记录，请拆分文件。');return rows;}
        if(c==='\r'&&s[i+1]==='\n') i++;line++;continue;
      }
      if(mode===3) throw Error('第 '+line+' 行：闭合引号后需要分隔符或换行。');
      if(c==='"'){
        if(mode!==0)throw Error('第 '+line+' 行：未加引号的字段中出现双引号。');
        mode=2;openLine=line;
      }else{mode=1;field+=c;}
    }
    if(mode===2)throw Error('第 '+openLine+' 行：引号未闭合。');
    if(mode!==0||row.length)end();
    return rows;
  }
  const delimiters=[',','\t',';'];
  function detect(input){
    let best=delimiters[0], bestVote=0, bestCols=0;
    for(const d of delimiters){
      let rows;
      try{ rows=parse(input,d,30).filter(r=>r.length>1||r[0]!==''); }catch{ continue; }
      const counts=new Map();
      for(const r of rows) if(r.length>1) counts.set(r.length,(counts.get(r.length)||0)+1);
      for(const [width,count] of counts){
        const vote=count/(rows.length||1);
        if(vote>bestVote||(vote===bestVote&&width>bestCols)){best=d;bestVote=vote;bestCols=width;}
      }
    }
    return best;
  }
  function kind(raw){
    const s=raw.trim();
    if(/^(true|false)$/i.test(s)) return 'boolean';
    if(/^[-+]?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][-+]?\d+)?$/.test(s)&&Number.isFinite(Number(s))) return 'number';
    const date=/^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if(date){const t=new Date(s+'T00:00:00Z');if(Number.isFinite(t.getTime())&&t.toISOString().slice(0,10)===s)return 'date';}
    return 'text';
  }
  function inspect(input,options={}){
    const {header=true,delimiter=detect(input)}=options;
    const rows=parse(input,delimiter);
    // Completely empty separator-free lines are ignored, not lines with explicitly empty columns.
    const meaningful=rows.filter(r=>r.length!==1 || r[0].trim()!=='');
    if(!meaningful.length)throw Error('没有读到数据。请粘贴文本或选择文件。');
    const head=header?meaningful[0]:null,data=header?meaningful.slice(1):meaningful;
    if(data.length>50000)throw Error('超过 5 万条数据记录，请拆分文件。');
    const expected=(head||data[0]).length;
    let width=expected;for(const r of data) width=Math.max(width,r.length);
    const cols=Array.from({length:width},(_,i)=>({name:header?(head[i]?.trim()||'列 '+(i+1)):'列 '+(i+1),missing:0,typeCounts:{number:0,date:0,boolean:0,text:0}}));
    const seen=new Set(), seenHeaders=new Set(), duplicateHeaders=[];
    for(const [i,name] of (head||[]).entries()){
      const key=name.trim();
      if(key&&seenHeaders.has(key))duplicateHeaders.push(i+1);
      if(key)seenHeaders.add(key);
    }
    let duplicates=0,missing=0,ragged=0;
    for(const r of data){
      if(r.length!==expected)ragged++;
      const key=JSON.stringify(r);if(seen.has(key))duplicates++;else seen.add(key);
      for(let i=0;i<width;i++){
        const val=r[i];
        if(val===undefined||val.trim()===''){missing++;cols[i].missing++;}
        else cols[i].typeCounts[kind(val)]++;
      }
    }
    for(const c of cols){
      const types=Object.keys(c.typeCounts).filter(t=>c.typeCounts[t]>0);
      c.type=types.length===0?'empty':types.length===1?types[0]:'mixed';
    }
    return {records:data.length,width,expected,missing,duplicates,ragged,duplicateHeaders,delimiter,columns:cols,preview:data.slice(0,12)};
  }
  function field(x){
    let s=String(x??'');
    // Escape before quoting, including whitespace/control characters preceding a formula.
    if(/^[\s\p{Cc}\p{Cf}]*[=+\-@＝＋－＠]/u.test(s)||/^[\t\r\n]/u.test(s))s="'"+s;
    return '"'+s.replaceAll('"','""')+'"';
  }
  function isIdHeader(header){
    return typeof header==='string'&&/^(?:学号|工号|编号|报名号|报名编号|员工编号|学生编号|考号|考生号|收件编号|id|(?:student|employee|staff|registration)[ _-]?id)$/i.test(header.trim());
  }
  // This export deliberately reads only the already-classified keys. Never
  // consult names, source records, display fields or user-entered column labels.
  function reminderLines(result,header){
    if(!isIdHeader(header))throw Error('催收清单需要编号类匹配列。');
    const lines=[['编号','类别'].map(field).join(',')];
    for(const {key} of result.onlyLeft){
      if(typeof key!=='string'||!key.trim())throw Error('催收编号不能为空。');
      lines.push([key,'仅 A 表'].map(field).join(','));
    }
    return lines;
  }
  return {parse,detect,kind,inspect,field,isIdHeader,reminderLines};
});
