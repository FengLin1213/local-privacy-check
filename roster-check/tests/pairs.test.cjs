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
test('the review list is independent of pagination even at the record limit',()=>{
  const ids=Array.from({length:50000},(_,i)=>String(i).padStart(6,'0'));
  const rows=reviewRows(run(ids,['000000.pdf','000000.doc','049999.pdf']));
  assert.equal(rows.length,50000);
  assert.deepEqual(rows[1],['000001','两种都未见']);
  assert.deepEqual(rows.at(-1),['049999','仅见 PDF']);
});
