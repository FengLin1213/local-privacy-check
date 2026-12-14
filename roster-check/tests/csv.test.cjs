const {test}=require('node:test');
const a=require('node:assert/strict');
const {parse,detect,kind,inspect}=require('../csv.js');
test('BOM + CRLF + quoted separator + escaped quotes',()=>a.deepEqual(parse('\uFEFFa,b\r\n"x,y","ab""cd"\r\n'),[['a','b'],['x,y','ab"cd']]));
test('quoted multiline with CRLF',()=>a.deepEqual(parse('a,b\r\n"x\r\ny",z'),[['a','b'],['x\r\ny','z']]));
test('trailing blank field vs trailing newline',()=>a.deepEqual(parse('a,b,\n,,\n'),[['a','b',''],['','','']]));
test('detects tab and semicolon',()=>{a.equal(detect('a\tb\n3\t5'),'\t');a.equal(detect('a;b\n"x,y";5'),';');});
test('malformed quote errors report input line',()=>{a.throws(()=>parse('a,b\n"x'),/第 2 行/);a.throws(()=>parse('a,b\n"x"oops,2'),/闭合引号/);});
test('exact duplicates, missing and types',()=>{const r=inspect('A,B,C\none,1,true\n,7,false\none,1,true\nthree,,');a.deepEqual([r.records,r.duplicates,r.missing,r.ragged],[4,1,3,0]);a.deepEqual(r.columns.map(c=>c.type),['text','number','boolean']);});
test('header duplicates, variable width, missing columns and issue types',()=>{const r=inspect('A,A\nx,1,y\nz\nq,text');a.deepEqual(r.duplicateHeaders,[2]);a.deepEqual([r.width,r.ragged,r.missing],[3,2,3]);a.equal(r.columns[1].type,'mixed');});
test('headerless and single columns',()=>{const r=inspect('001\n002\n003',{header:false});a.equal(r.records,3);a.equal(r.columns[0].type,'text');});
test('dates reject impossibilities',()=>{a.equal(kind('2024-02-29'),'date');a.equal(kind('2026-02-29'),'text');a.equal(kind('2026-13-01'),'text');});
test('header-only is safe; empty input rejects',()=>{a.equal(inspect('a,b').records,0);a.throws(()=>inspect('\n   \r\n'),/没有读到数据/);});
test('record limit enforced',()=>a.throws(()=>inspect('v\n'+'0\n'.repeat(50001)),/5 万/));
test('numeric inference preserves IDs and rejects infinity',()=>{a.equal(kind('00042'),'text');a.equal(kind('1e999'),'text');a.equal(kind('-3.2e5'),'number');});
const {field}=require('../csv.js');
test('export preserves text and escapes separators, line breaks and double quotes',()=>{
  const raw=['001','甲,乙','line 1\nline 2','a"b','A+B'];
  a.deepEqual(parse(raw.map(field).join(',')),[raw]);
});
test('spreadsheet formula-like prefixes are neutralized including space and invisible characters',()=>{
  for(const s of ['=1+1',' @test','-1','+2','\ttab','\nline','\rline','\u200b=1','\uFEFF＠name','  ＝3']){
    a.equal(parse(field(s))[0][0],"'"+s);
  }
});
