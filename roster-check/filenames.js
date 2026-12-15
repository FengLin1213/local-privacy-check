// Offline, explicit filename rules. Keep this module free of file-content APIs.
(function(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RosterNames = api;
})(globalThis, function() {
  'use strict';
  const maxFiles=50000;
  const idPattern=/^[0-9]{1,48}$/;
  function namesOnly(files) {
    if(files.length>maxFiles)throw Error('一次最多选择 5 万个文件。');
    return Array.from(files,file=>file.name);
  }
  function classify(name,rule) {
    const row={name,id:'',kind:'invalid'};
    if(typeof name!=='string'||/[\\/\p{Cc}\p{Cf}]/u.test(name))return row;
    // A suffix such as .mp4 is an extension, not part of the identifier.
    const match=/^(.+)\.(?:[a-z][a-z0-9]{0,15}|7z)$/i.exec(name);
    if(!match)return row;
    const stem=match[1];
    if((stem.match(/\p{N}+/gu)||[]).length>1)return {...row,kind:'ambiguous'};
    let id;
    // Mixed is the exact union of the two explicit rules, not a fallback
    // search for a number anywhere in the filename.
    if(rule==='plain'||(rule==='mixed'&&!stem.includes('_')))id=stem;
    else {
      const split=stem.indexOf('_');
      if(split<1||!stem.slice(split+1).trim())return row;
      id=stem.slice(0,split);
    }
    if(!idPattern.test(id))return row;
    return {name,id,kind:'single'};
  }
  function analyze(names,rule) {
    if(!['prefix','plain','mixed'].includes(rule))throw Error('请先选择一种文件名规则。');
    if(names.length>maxFiles)throw Error('一次最多选择 5 万个文件。');
    const rows=names.map(name=>classify(name,rule));
    const byId=new Map(),counts={single:0,duplicate:0,ambiguous:0,invalid:0};
    for(const {id} of rows)if(id)byId.set(id,(byId.get(id)||0)+1);
    for(const row of rows){
      if(byId.get(row.id)>1)row.kind='duplicate';
      counts[row.kind]++;
    }
    const duplicateIds=Array.from(byId.values()).filter(n=>n>1).length;
    const accepted=counts.single+counts.duplicate;
    const preview={rows,counts,duplicateIds,accepted,skipped:counts.ambiguous+counts.invalid};
    if(rule==='mixed'){
      const prefix=rows.reduce((n,r)=>r.id&&r.name.includes('_')?n+1:n,0);
      preview.patterns={plain:accepted-prefix,prefix};
    }
    return preview;
  }
  function buildTable(preview) {
    const ids=preview.rows.filter(r=>r.kind==='single'||r.kind==='duplicate').map(r=>r.id);
    if(!ids.length||ids.some(id=>!idPattern.test(id)))throw Error('没有可安全写入的编号。');
    // Repeated IDs must stay repeated so ordinary reconciliation flags them.
    return ['编号',...ids].join('\n');
  }
  return {namesOnly,analyze,buildTable};
});
