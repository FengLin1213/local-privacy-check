(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RosterCheck = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Both inputs contain only data rows, following a single header record.
  // Column indexes are zero-based. A missing cell in a short row is an empty key.
  function compare(leftRows, rightRows, leftKeyIndex, rightKeyIndex) {
    for (const index of [leftKeyIndex, rightKeyIndex]) {
      if (!Number.isSafeInteger(index)) throw new TypeError('关键列索引必须是整数');
      if (index < 0) throw new RangeError('关键列索引不能为负数');
    }
    const result = { matched: [], onlyLeft: [], onlyRight: [], duplicates: [], missing: [] };
    const groups = new Map();

    function collect(rows, column, side) {
      if (!Array.isArray(rows)) throw new TypeError('名单必须是二维数组');
      for (let i = 0; i < rows.length; i++) {
        const values = rows[i];
        if (!Array.isArray(values)) throw new TypeError('名单第 ' + (i + 2) + ' 行必须是数组');
        const cell = values[column];
        const key = cell == null ? '' : String(cell).trim();
        let group = groups.get(key);
        if (!group) {
          group = { key, left: [], right: [] };
          if (key === '') result.missing.push(group);
          else groups.set(key, group);
        }
        group[side].push({ row: i + 2, values: values.slice() });
      }
    }

    collect(leftRows, leftKeyIndex, 'left');
    collect(rightRows, rightKeyIndex, 'right');
    for (const group of groups.values()) {
      const l = group.left.length;
      const r = group.right.length;
      if (l > 1 || r > 1) result.duplicates.push(group);
      else if (l && r) result.matched.push(group);
      else if (l) result.onlyLeft.push(group);
      else result.onlyRight.push(group);
    }
    return result;
  }

  // Optional second step, restricted to one-to-one key matches.
  // Do not change the base reconciliation or discard the original cells.
  function reviewDisplays(result, leftDisplay, rightDisplay) {
    for (const index of [leftDisplay, rightDisplay]) {
      if (!Number.isSafeInteger(index) || index < 0) throw new RangeError('请为两表选择有效的显示列');
    }
    if (result.review) throw new Error('请从原始匹配结果开始复核');
    const matched = [], review = [];
    for (const g of result.matched) {
      const a = String(g.left[0].values[leftDisplay] ?? '').trim();
      const b = String(g.right[0].values[rightDisplay] ?? '').trim();
      if (a && a === b) {
        matched.push(g);
        continue;
      }
      const reason = a && b ? 'different' : a ? 'emptyRight' : b ? 'emptyLeft' : 'emptyBoth';
      review.push({ ...g, reason });
    }
    return { ...result, matched, review };
  }

  // A group is indivisible: a hit in either table keeps all records sharing that key.
  // Search only the selected display fields; do not leak hits from unrelated columns.
  function filterGroups(groups, query, leftDisplay, rightDisplay) {
    const text = query.trim();
    if (!text) return groups;
    const hit = (entries, index) => index >= 0 &&
      entries.some(e => String(e.values[index] ?? '').includes(text));
    return groups.filter(g => g.key.includes(text) || hit(g.left, leftDisplay) || hit(g.right, rightDisplay));
  }

  function rowCount(groups) {
    return groups.reduce((n, g) => n + g.left.length + g.right.length, 0);
  }

  return { compare, reviewDisplays, filterGroups, rowCount };
});
