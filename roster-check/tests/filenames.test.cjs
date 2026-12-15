'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {namesOnly,analyze,buildTable}=require('../filenames.js');
const {compare}=require('../reconcile.js');
const {parse}=require('../csv.js');
test('a filename rule must be chosen; no default inference',()=>{
  for(const mode of [undefined,'','auto'])assert.throws(()=>analyze(['001_测试.pdf'],mode),/规则/);
  assert.throws(()=>namesOnly({length:50001}),/5 万/);
});
test('file adapters touch only name, neither metadata nor contents',()=>{
  const files=['001_甲.pdf','002_乙.mp4'].map(name=>new Proxy({name},{
    get(obj,prop){assert.equal(prop,'name');return obj[prop];}
  }));
  assert.deepEqual(namesOnly(files),['001_甲.pdf','002_乙.mp4']);
});
test('a directory batch never relies on path metadata and retains identical basenames',()=>{
  const files=['007.pdf','007.pdf','007_报告.docx','报告.pdf'].map(name=>new Proxy({name},{
    get(obj,prop){assert.equal(prop,'name');return obj[prop];}
  }));
  const result=analyze(namesOnly(files),'mixed');
  assert.deepEqual(result.counts,{single:0,duplicate:3,ambiguous:0,invalid:1});
  assert.equal(buildTable(result),'编号\n007\n007\n007');
});
test('explicit prefix rule preserves leading zeros and ignores digits only in the extension',()=>{
  const output=analyze(['001_甲.pdf','01_乙.mp4','1_丙.7z','002_报告_备注.DOCX','003.pdf'],'prefix');
  assert.deepEqual(output.counts,{single:4,duplicate:0,ambiguous:0,invalid:1});
  assert.equal(buildTable(output),'编号\n001\n01\n1\n002');
});
test('multiple number runs, revision suffixes and additional Unicode digits never guess',()=>{
  const output=analyze(['001_002.pdf','003_第２版.PDF','002_作业 (1).txt','2025_001_甲.zip','001-002.pdf'],'prefix');
  assert.equal(output.counts.ambiguous,5);
  assert(output.rows.every(r=>!r.id));
  assert.throws(()=>buildTable(output),/编号/);
});
test('reject paths, unsafe names, Unicode-only IDs, missing title or extension, and formula prefixes',()=>{
  const bad=['../001_报告.pdf','a\\003_报告.pdf','\u202e001_报告.pdf','001_.pdf','001_报告','００１_报告.pdf','+001_报告.pdf','=1_报告.pdf','1'.repeat(49)+'_x.txt','001_  .csv'];
  assert.equal(analyze(bad,'prefix').counts.invalid,bad.length);
});
test('plain mode accepts a numeric stem only and keeps all duplicate rows',()=>{
  const result=analyze(['001.pdf','001.pdf','001.docx','002_乙.txt','003.txt'],'plain');
  assert.deepEqual(result.counts,{single:1,duplicate:3,ambiguous:0,invalid:1});
  assert.equal(result.duplicateIds,1);
  assert.equal(buildTable(result),'编号\n001\n001\n001\n003');
});
test('mixed is opt-in, preserves each file, and reports each recognized pattern separately',()=>{
  const files=['001.pdf','001_报告.docx','01_甲.mp4','1.7z','01_第2版.doc','未命名.docx'];
  const mixed=analyze(files,'mixed');
  assert.deepEqual(mixed.patterns,{plain:2,prefix:2});
  assert.deepEqual(mixed.counts,{single:2,duplicate:2,ambiguous:1,invalid:1});
  assert.equal(buildTable(mixed),'编号\n001\n001\n01\n1');
  assert.equal(buildTable(analyze(files,'plain')),'编号\n001\n1');
  assert.equal(buildTable(analyze(files,'prefix')),'编号\n001\n01');
});
test('mixed accepts exactly the two strict filename patterns and never guesses ambiguous IDs',()=>{
  const stems=['0','001','1'.repeat(48),'1'.repeat(49),'１２','004_','005_  ','006__甲',
    '007_稿件','008＿稿件','009-稿件','A010','011_第2版','012_第２版','013 (1)',
    '014_报告.修订','015 甲','@016','=017','018\u202E_稿件','019/a','..\\020','021.pdf',''];
  const files=stems.flatMap(stem=>['.pdf','.dOCx','.mp4','.7z','.',''].map(ext=>stem+ext));
  const strict=analyze(files,'plain').rows,annotated=analyze(files,'prefix').rows;
  const mixed=analyze(files,'mixed');
  mixed.rows.forEach((row,i)=>{
    assert.equal(row.id,strict[i].id||annotated[i].id,row.name);
    if(!row.id)assert.equal(row.kind,strict[i].kind,row.name);
  });
  assert.equal(mixed.patterns.plain+mixed.patterns.prefix,mixed.accepted);
  assert.equal(analyze(['001_第２版.docx'],'mixed').counts.ambiguous,1);
});
test('generated B contains no names and never launders repeats into a valid match',()=>{
  const names=['001_甲.pdf','001_重复.png','002_乙.docx','003_双号4.pdf','未识别.zip'];
  const preview=analyze(names,'prefix'),b=parse(buildTable(preview)).slice(1);
  const r=compare([['001'],['002'],['003']],b,0,0);
  assert.deepEqual(b,[['001'],['001'],['002']]);
  assert.equal(r.duplicates[0].right.length,2);
  assert.equal(r.matched[0].key,'002');
  assert.equal(r.onlyLeft[0].key,'003');
  assert.equal(preview.skipped,2);
});
test('50,000-file ceiling remains within B-table import limits',()=>{
  const names=Array.from({length:50000},(_,i)=>String(i).padStart(48,'0')+'_文件.pdf');
  const data=buildTable(analyze(names,'prefix'));
  assert(Buffer.byteLength(data,'utf8')<5*1024*1024);
  assert.equal(parse(data).length,50001);
});
