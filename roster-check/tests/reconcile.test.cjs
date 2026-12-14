'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { compare } = require('../reconcile.js');
const keys = rows => rows.map(g => g.key);

test('independent key columns; trim ends, preserve case, leading zeros, internal whitespace and original cells', () => {
  const left = [['X', ' 001\t'], ['Y', 'ABC'], ['Z', 'A  B'], ['Q', '0']];
  const right = [['1'], ['abc'], ['A B'], ['001'], [0]];
  const result = compare(left, right, 1, 0);
  assert.deepEqual(keys(result.matched), ['001', '0']);
  assert.deepEqual(keys(result.onlyLeft), ['ABC', 'A  B']);
  assert.deepEqual(keys(result.onlyRight), ['1', 'abc', 'A B']);
  assert.deepEqual(result.matched[0], {
    key: '001', left: [{ row: 2, values: ['X', ' 001\t'] }], right: [{ row: 5, values: ['001'] }]
  });
  assert.equal(left[0][1], ' 001\t');
  assert.notEqual(result.matched[0].left[0].values, left[0]);
});

test('duplicates on either side take priority, including singleton counterparts and right-only repeated keys', () => {
  const left = [['Z'], ['A'], ['X'], ['A '], ['L'], ['L'], ['X']];
  const right = [['Y'], ['A'], ['Z'], [' X'], ['Y'], ['X'], ['Z ']];
  const r = compare(left, right, 0, 0);
  assert.deepEqual(keys(r.duplicates), ['Z', 'A', 'X', 'L', 'Y']);
  assert.deepEqual(r.duplicates.map(g => [g.left.map(v => v.row), g.right.map(v => v.row)]),
    [[[2], [4, 8]], [[3, 5], [3]], [[4, 8], [5, 7]], [[6, 7], []], [[], [2, 6]]]);
  assert.deepEqual([r.matched, r.onlyLeft, r.onlyRight, r.missing], [[], [], [], []]);
});

test('blank, null, and missing cells stay separate in input order', () => {
  const r = compare([['\u3000'], [], [null]], [[''], ['\t']], 0, 0);
  assert.deepEqual(r.missing, [
    { key: '', left: [{ row: 2, values: ['\u3000'] }], right: [] },
    { key: '', left: [{ row: 3, values: [] }], right: [] },
    { key: '', left: [{ row: 4, values: [null] }], right: [] },
    { key: '', left: [], right: [{ row: 2, values: [''] }] },
    { key: '', left: [], right: [{ row: 3, values: ['\t'] }] }
  ]);
  assert.deepEqual([r.matched, r.duplicates, r.onlyLeft, r.onlyRight], [[], [], [], []]);
});

test('prototype-like and numeric-looking keys remain valid and follow first occurrence, not lexical order', () => {
  const special = ['__proto__', 'constructor', 'toString', '17', '3', '01'];
  const r = compare(special.map(k => [k]), special.slice().reverse().map(k => [k]), 0, 0);
  assert.deepEqual(keys(r.matched), special);
});

test('empty datasets work; reject invalid indexes on either input and malformed row types', () => {
  assert.deepEqual(compare([], [], 0, 0), { matched: [], onlyLeft: [], onlyRight: [], duplicates: [], missing: [] });
  for (const bad of [-1, 1.5, '0', null, undefined, NaN, Infinity, false, {}, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => compare([], [], bad, 0));
    assert.throws(() => compare([], [], 0, bad));
  }
  assert.throws(() => compare(null, [], 0, 0), TypeError);
  assert.throws(() => compare([], ['bad'], 0, 0), TypeError);
});

test('browser global works without CommonJS', () => {
  const context = {};
  vm.runInNewContext(fs.readFileSync(require.resolve('../reconcile.js'), 'utf8'), context);
  assert.equal(context.RosterCheck.compare([['K']], [['K']], 0, 0).matched[0].key, 'K');
});

const { filterGroups, rowCount } = require('../reconcile.js');
test('search keeps complete duplicate group for either display column, never other columns', () => {
  const rows = Array.from({length:6}, (_, i) => ['00A','name' + i,'hidden']);
  const r = compare(rows,[['00A','counterpart']],0,0);
  for (const q of ['00A',' name5 ','counterpart']) {
    const groups = filterGroups(r.duplicates,q,1,1);
    assert.equal(groups.length,1);
    assert.equal(rowCount(groups),7);
  }
  for (const q of ['00a','hidden','. *']) assert.deepEqual(filterGroups(r.duplicates,q,1,1),[]);
  assert.deepEqual(filterGroups(r.duplicates,'name',-1,-1),[]);
  assert.equal(rowCount(filterGroups(r.duplicates,'',-1,-1)),7);
});
test('search handles short rows and counts missing records separately', () => {
  const r = compare([['','无编号'],[]],[['','无编号']],0,0);
  assert.equal(rowCount(r.missing),3);
  assert.equal(rowCount(filterGroups(r.missing,'无编号',1,1)),2);
  assert.equal(rowCount(filterGroups(r.missing,'无编号',1,-1)),1);
});
