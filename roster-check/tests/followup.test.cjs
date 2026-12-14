'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {compare,reviewDisplays} = require('../reconcile.js');
const {snapshot,compareRounds} = require('../followup.js');
const base = [['001','甲'],['002','乙'],['003','丙'],['004','丁'],['005','戊']];
const capture = (right,review=false,left=base) => {
  const result = compare(left,right,0,0);
  return snapshot(review?reviewDisplays(result,1,1):result);
};

test('snapshot retains only A row numbers and states, not B records, identifiers or names',()=>{
  const data=[['001','特定名称'],['002','另一名称'],['002'],['900']];
  const states=capture(data);
  assert.deepEqual([...states.entries()].sort(),[
    [2,'matched'],[3,'duplicates'],[4,'onlyLeft'],[5,'onlyLeft'],[6,'onlyLeft']
  ]);
  data[0][0]='003';
  assert.equal(states.get(2),'matched');
});
test('only nonblank, unique A rows count; repeated B rows can later be resolved',()=>{
  const left=[['x'],['x'],[],['  '],['01'],['1']];
  const a=capture([['x'],['01'],['01'],['ignored']],false,left);
  const b=capture([['x'],['01'],['1'],['1']],false,left);
  assert.equal(a.size,2);
  assert.deepEqual(compareRounds(a,b),{
    counts:{gained:1,lost:0,other:1,unchanged:0},
    changes:[{row:6,previous:'duplicates',current:'matched',kind:'gained'},
             {row:7,previous:'onlyLeft',current:'duplicates',kind:'other'}]
  });
});
test('B ordering and unrelated B-only changes do not affect progress',()=>{
  const a=capture([['001'],['002'],['009']]),b=capture([['002'],['001'],['010']]);
  assert.deepEqual(compareRounds(a,b).counts,{gained:0,lost:0,other:0,unchanged:5});
});
test('tracks gains, reversals and unresolved reason changes in A row order',()=>{
  const a=capture([['001','甲'],['003','错'],['004','错'],['005','戊']],true);
  const b=capture([['005','戊'],['004',''],['003','丙'],['002','乙'],['001','甲'],['001','甲']],true);
  const diff=compareRounds(a,b);
  assert.deepEqual(diff.counts,{gained:2,lost:1,other:1,unchanged:1});
  assert.deepEqual(diff.changes.map(c=>[c.row,c.previous,c.current]),[
    [2,'matched','duplicates'],[3,'onlyLeft','matched'],[4,'different','matched'],[5,'different','emptyRight']
  ]);
  assert.deepEqual(compareRounds(a,a).changes,[]);
});
test('missing A rows or inconsistent row sets fail closed',()=>{
  assert.throws(()=>compareRounds(new Map([[2,'matched']]),new Map([[3,'matched']])),/范围/);
  assert.throws(()=>compareRounds(new Map(),new Map([[3,'matched']])),/范围/);
});
test('longitudinal counts partition the entire fixed A roster, including unchanged rows',()=>{
  const left=Array.from({length:1500},(_,i)=>['id'+i]);
  const before=capture(left.filter((_,i)=>i%2),false,left);
  const after=capture(left.filter((_,i)=>i%3!==0),false,left);
  const {changes,counts}=compareRounds(before,after);
  assert.deepEqual(counts,{gained:500,lost:250,other:0,unchanged:750});
  assert.equal(new Set(changes.map(c=>c.row)).size,750);
});
