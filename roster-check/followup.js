// In-memory follow-up for a *fixed* A list. The UI discards the snapshot on any
// edit to A or to the comparison rules. No old cell values or group references.
(function(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RosterFollowup = api;
})(globalThis, function() {
  'use strict';

  function snapshot(result) {
    const states = new Map();
    for (const category of ['matched','onlyLeft','duplicates','review']) {
      for (const group of result[category] || []) {
        // Include a repeated B key if and only if that key is unique in A.
        if (!group.key || group.left.length !== 1) continue;
        states.set(group.left[0].row, group.reason || category);
      }
    }
    return states;
  }

  function compareRounds(before, after) {
    const changes = [];
    const counts = { gained: 0, lost: 0, other: 0, unchanged: 0 };
    for (const [row, previous] of before) {
      if (!after.has(row)) throw Error('A 表范围不同，请重新设置对照。');
      const current = after.get(row);
      if (previous === current) {
        counts.unchanged++;
        continue;
      }
      const kind = current === 'matched' ? 'gained' : previous === 'matched' ? 'lost' : 'other';
      counts[kind]++;
      changes.push({row, previous, current, kind});
    }
    if (before.size !== after.size) throw Error('A 表范围不同，请重新设置对照。');
    changes.sort((a,b)=>a.row-b.row);
    return {changes, counts};
  }

  return { snapshot, compareRounds };
});
