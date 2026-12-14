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

const {isIdHeader,reminderLines}=require('../csv.js');
test('reminder allows only conventional identifier headers, not names or contact details',()=>{
  for(const h of [' 学号 ','编号','报名编号','工号','student_id','ID','Employee-ID','Staff ID']){
    a.equal(isIdHeader(h),true,h);
  }
  for(const h of ['姓名','名字','邮箱','手机','身份证号','姓名/学号','学号及电话','Name','Personal ID','',null]){
    a.equal(isIdHeader(h),false);
    a.throws(()=>reminderLines({onlyLeft:[{key:'甲'}]},h),/编号类/);
  }
});
test('two-field reminder uses only A-only keys and never reads underlying entries or other groups',()=>{
  const never=()=>{throw Error('unexpected access');};
  const group={key:'0009',get left(){never();},get right(){never();}};
  const result={onlyLeft:[group],get matched(){never();},get duplicates(){never();},get review(){never();}};
  a.deepEqual(reminderLines(result,'学号'),['"编号","类别"','"0009","仅 A 表"']);
});
test('reminder CSV safeguards formula prefixes and preserves leading zeros and quotes',()=>{
  const keys=['000123','+004','-7','=1','@2','"x,y"','\u200b＝2'];
  const raw=reminderLines({onlyLeft:keys.map(key=>({key}))},'ID').join('\r\n');
  a.deepEqual(parse(raw).slice(1).map(r=>r[0]),['000123',"'+004","'-7","'=1","'@2",'"x,y"',"'\u200b＝2"]);
  a.throws(()=>reminderLines({onlyLeft:[{key:' '}]},'编号'),/不能为空/);
});
test('only A-only really enters the reminder after optional secondary review',()=>{
  const {compare,reviewDisplays}=require('../reconcile.js');
  const left=[['001','甲'],['002','未交'],['003','复填'],['003'],['','空'],['004','异常']];
  const right=[['001','甲'],['004','其他'],['005','额外']];
  const result=reviewDisplays(compare(left,right,0,0),1,1);
  a.deepEqual(reminderLines(result,'学号'),['"编号","类别"','"002","仅 A 表"']);
});
