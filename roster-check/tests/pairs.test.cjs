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
