'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {analyze}=require('../filenames.js');
const {inspect}=require('../pairs.js');
const run=(ids,names,rule='plain')=>inspect(ids.map(id=>[id]),0,analyze(names,rule).rows);
const types=r=>r.people.map(p=>p.kind);
test('PDF and Word slots belong to the same unique ID, not merely the same file count',()=>{
  const result=run(['001','002','003','004','005','006'],[
    '002.PDF','003.doc','004.pdf','004.DoCx','005.doc','005.docx','006.pdf','006.pdf','006.docx']);
  assert.deepEqual(types(result),['none','pdfOnly','wordOnly','both','multiple','multiple']);
  assert.deepEqual(result.counts,{none:1,pdfOnly:1,wordOnly:1,both:1,multiple:2,unknown:0});
  assert.deepEqual(result.people.map(p=>[p.pdf,p.word]),[[0,0],[1,0],[0,1],[1,1],[0,2],[2,1]]);
  assert.equal(result.problems.length,0);
});
test('unknown extensions are review items, not valid PDF/Word submissions or definite absences',()=>{
  const result=run(['001','002','003'],['001.docm','002.pdf','002.rtf','003.pdf','003.doc','003.zip']);
  assert.deepEqual(types(result),['unknown','unknown','unknown']);
  assert.deepEqual(result.people.map(p=>p.other),[1,1,1]);
  assert.equal(result.warnings.unknown,3);
  assert.equal(result.problems.length,3);
});
test('ambiguous numbers and malformed filenames are not assigned; off-list IDs remain distinct',()=>{
  const result=run(['001','01','1'],['001_第2版.pdf','01_报告.docx','1_报告.pdf','999_报告.pdf','报告.txt'],'prefix');
  assert.deepEqual(types(result),['none','wordOnly','pdfOnly']);
  assert.equal(result.problems.length,3);
  assert.deepEqual(result.warnings,{ambiguous:1,invalid:1,unknown:1,outside:1,duplicateA:0});
  assert.equal(result.files[0].id,'');
  assert.equal(result.people[0].pdf,0);
});
test('A duplicates, blanks and non-numeric keys do not become missing people or arbitrary matches',()=>{
  const result=run(['001',' 001 ','','A','002'],['001.pdf','001.docx','002.pdf']);
  assert.deepEqual(types(result),['pdfOnly']);
  assert.deepEqual(result.aIssues.map(p=>p.row),[2,3,4,5]);
  assert.equal(result.warnings.duplicateA,2);
  assert.equal(result.people[0].row,6);
  assert.equal(result.aIssues[3].id,'');
});
test('the audit reads only the selected A column and keeps the original filename preview intact',()=>{
  const a=[['title',' 001 ']];
  Object.defineProperty(a[0],0,{get(){throw Error('unrelated data');}});
  const preview=analyze(['001.pdf','001.docx'],'plain');
  const original=JSON.stringify(preview);
  const result=inspect(a,1,preview.rows);
  assert.equal(result.people[0].kind,'both');
  assert.equal(JSON.stringify(preview),original);
  assert.deepEqual(preview.rows.map(f=>f.kind),['duplicate','duplicate']);
  assert.throws(()=>inspect(a,-1,preview.rows),/列/);
});
test('the final extension alone describes the claimed format; repeated format wins over unknown type',()=>{
  const result=run(['001','002'],['001_报告.pdf.docx','002_报告.doc','002_更正.docx','002_其他.zip'],'prefix');
  assert.deepEqual(types(result),['wordOnly','multiple']);
  assert.equal(result.warnings.unknown,1);
});
test('50,000 filenames in 25,000 pairs produce exactly 25,000 statuses',()=>{
  const ids=Array.from({length:25000},(_,i)=>String(i).padStart(6,'0'));
  const result=run(ids,ids.flatMap(id=>[id+'.pdf',id+'.docx']));
  assert.equal(result.counts.both,25000);
  assert.equal(result.people.at(-1).id,'024999');
  assert.equal(result.problems.length,0);
});

test('no absence assessment for a mismatched rule, off-list forms or unsupported formats only',()=>{
  const inputs=['001_报告.pdf','001_报告.docx','002_报告.pdf','002_报告.docx'];
  const ids=['001','002'];
  assert.equal(run(ids,inputs,'plain').canAssess,false);
  assert.equal(run(ids,['999.pdf','999.docx'],'plain').canAssess,false);
  assert.equal(run(ids,['001.zip','002.txt'],'plain').canAssess,false);
  assert.equal(run(['001','001'],['001.pdf'],'plain').canAssess,false);
  const corrected=run(ids,inputs,'prefix');
  assert.equal(corrected.canAssess,true);
  assert.equal(corrected.counts.both,2);
});

const {reviewRows,reviewBlock}=require('../pairs.js');
test('mixed names pair only for an exact ID and never turn extra versions into a clean pair',()=>{
  const ids=['001','01','1','002','003'];
  const files=['001.pdf','001_报告.DOCX','01.doc','1_正文.pdf','002.doc','002_说明.docx'];
  const report=run(ids,files,'mixed');
  assert.deepEqual(types(report),['both','wordOnly','pdfOnly','multiple','none']);
  assert.deepEqual(reviewRows(report).slice(1),[
    ['01','仅见 Word'],['1','仅见 PDF'],['002','同类多份'],['003','两种都未见']
  ]);
  for(const extra of ['003-报告.pdf','003_第2版.docx','003 (1).pdf','003.zip','999_甲.pdf']){
    assert.throws(()=>reviewRows(run(ids,[...files,extra],'mixed')),/问题文件/);
  }
});
test('review list includes only unique numeric IDs and fixed statuses in A order',()=>{
  const report=run(['001','000','01','1','6'],['000_甲.pdf','01_乙.doc','1_丙.docx','1_丙.pdf','6_丁.doc','6_戊.docx'],'prefix');
  Object.defineProperty(report,'files',{get(){throw Error('file access');}});
  assert.equal(reviewBlock(report),'');
  assert.deepEqual(reviewRows(report),[
    ['编号','待核状态（仅按文件名）'],['001','两种都未见'],['000','仅见 PDF'],['01','仅见 Word'],['6','同类多份']
  ]);
});
test('a problem anywhere in a batch blocks the full review list',()=>{
  for(const extra of ['=error.pdf','无编号.pdf','002_第2版.pdf','999_甲.pdf','002_扫描.png']){
    const r=run(['001','002'],['001_报告.pdf',extra],'prefix');
    assert(r.canAssess);
    assert.throws(()=>reviewRows(r),/问题文件/);
  }
  for(const bad of ['001','', '=1+2','@ABC','1234567890'.repeat(5)]){
    const r=run(['001','002',bad],['002.pdf']);
    assert.throws(()=>reviewRows(r),/异常行/);
  }
  assert.throws(()=>reviewRows(run(['001'],['001.pdf','001.doc'])),/无需导出/);
  assert.throws(()=>reviewRows(run(['001'],['未识别.pdf'])),/命名规则/);
});
test('output cannot acquire spreadsheet formulas, duplicate keys or arbitrary text through a malformed record',()=>{
  const r=run(['001','002'],['002.docx']);
  for(const entry of [{id:'=A1'},{id:'002'},{id:'1'.repeat(49)},{id:1},{kind:'=HYPERLINK()'},{kind:'constructor'},{kind:'unknown'}]){
    assert.throws(()=>reviewRows({...r,people:[{...r.people[0],...entry},r.people[1]]}),/重新核查/);
  }
});
const {snapshot,changes,noLongerSeen}=require('../pairs.js');
const context={token:17,column:0,rule:'mixed'};
test('paired snapshot retains only row statuses and context, never old filenames or ID values',()=>{
  const ids=['0007','0876','0900','5192','9823'];
  const first=run(ids,['0007_旧材料.pdf','0876.pdf','0876.doc','0900.doc','5192.doc','5192.docx'],'mixed');
  const base=snapshot(first,context);
  assert.deepEqual(base,{...context,kinds:['pdfOnly','both','wordOnly','multiple','none']});
  first.people[0].kind='both';
  const current=run(ids,['0007.pdf','0007_第二批.docx','0900.pdf','5192.doc','5192.pdf'],'mixed');
  assert.deepEqual(changes(base,current,context),{gained:[0,3],lost:[1],changed:[2],stable:1});
  assert.deepEqual(changes(base,current,context),{gained:[0,3],lost:[1],changed:[2],stable:1});
  assert.doesNotMatch(JSON.stringify(base),/旧材料|0007|0876|5192/);
});
test('both-to-both is comparable even without anything to export; no change for reordered files',()=>{
  const clean=run(['001'],['001.pdf','001.doc']);
  const base=snapshot(clean,context);
  assert.deepEqual(changes(base,run(['001'],['001.doc','001.pdf']),context),
    {gained:[],lost:[],changed:[],stable:1});
  assert.throws(()=>reviewRows(clean),/无需导出/);
});
test('invalid batches and incompatible scope never yield changes',()=>{
  const clean=run(['001','002'],['001.pdf']);
  const base=snapshot(clean,context);
  for(const change of [{token:18},{column:1},{rule:'plain'}]){
    assert.throws(()=>changes(base,clean,{...context,...change}),/重新设对照/);
  }
  assert.throws(()=>changes(base,run(['001'],['001.pdf']),context),/重新设对照/);
  for(const invalid of [
    run(['001','002'],[]),run(['001','001','002'],['002.pdf']),
    run(['001','002'],['001.pdf','002_第2版.doc'],'mixed'),
    run(['001','002'],['001.pdf','002.zip']),run(['001','002'],['001.pdf','999.pdf'])
  ]){
    assert.throws(()=>snapshot(invalid,context));
    assert.throws(()=>changes(base,invalid,context));
  }
});
test('all 25 category transitions are classified once in A order across all pages',()=>{
  const ids=Array.from({length:25},(_,i)=>String(i).padStart(3,'0'));
  const byKind=[[],['.pdf'],['.doc'],['.pdf','.doc'],['.doc','.docx']];
  const names=fn=>ids.flatMap((id,i)=>byKind[fn(i)].map(ext=>id+ext));
  const base=snapshot(run(ids,names(i=>Math.floor(i/5))),context);
  const after=run(ids,names(i=>i%5));
  const r=changes(base,after,context);
  assert.deepEqual(r.gained,[3,8,13,23]);
  assert.deepEqual(r.lost,[15,16,17,19]);
  assert.deepEqual(r.changed,[1,2,4,5,7,9,10,11,14,20,21,22]);
  assert.equal(r.stable,5);
});
test('batch scope warning counts disappeared IDs, not documents or previously empty rows',()=>{
  const ids=['001','002','003','004','005'];
  const base=snapshot(run(ids,['001.pdf','001.doc','002.pdf','003.docx','004.doc','004.docx']),context);
  const before=JSON.stringify(base);
  assert.equal(noLongerSeen(base,run(ids,['005.pdf']),context),4);
  const left=run(ids,['001.pdf','002.doc','003.docx','004.doc']);
  assert.equal(noLongerSeen(base,left,context),0);
  assert.equal(noLongerSeen(base,run(ids,['001.pdf','002.doc']),context),2);
  assert.equal(JSON.stringify(base),before);
});
test('an unassessable preview or a changed scope does not produce a disappearance count',()=>{
  const ids=['001','002'];
  const base=snapshot(run(ids,['001.pdf']),context);
  for(const extra of ['999.pdf','001_第2版.pdf','未编号.docx','001.zip']){
    assert.equal(noLongerSeen(base,run(ids,['002.pdf',extra],'mixed'),context),null);
  }
  const current=run(ids,['002.pdf']);
  assert.equal(noLongerSeen(base,current,{...context,token:18}),null);
  assert.equal(noLongerSeen(base,current,{...context,rule:'plain'}),null);
  assert.equal(noLongerSeen(base,current,{...context,column:1}),null);
  assert.equal(noLongerSeen(base,run(ids,[]),context),null);
  assert.equal(noLongerSeen(base,run(['001','002','003'],['002.pdf']),context),null);
});
test('the review list is independent of pagination even at the record limit',()=>{
  const ids=Array.from({length:50000},(_,i)=>String(i).padStart(6,'0'));
  const rows=reviewRows(run(ids,['000000.pdf','000000.doc','049999.pdf']));
  assert.equal(rows.length,50000);
  assert.deepEqual(rows[1],['000001','两种都未见']);
  assert.deepEqual(rows.at(-1),['049999','仅见 PDF']);
});
