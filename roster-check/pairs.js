// Read-only PDF + Word filename audit. Receives parsed metadata, never File objects.
// Counts describe final extensions only. They cannot establish the contents of a file.
(function(root, factory) {
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.RosterPairs=api;
})(globalThis,function(){
  'use strict';
  const numeric=/^[0-9]{1,48}$/;
  function declaredType(name){
    const extension=name.slice(name.lastIndexOf('.')+1).toLowerCase();
    if(extension==='pdf')return 'pdf';
    return extension==='doc'||extension==='docx'?'word':'other';
  }
  function classify(p){
    if(p.pdf>1||p.word>1)return 'multiple';
    if(p.other)return 'unknown';
    return p.pdf?(p.word?'both':'pdfOnly'):(p.word?'wordOnly':'none');
  }
  function inspect(aRows,index,filenames){
    if(!Number.isSafeInteger(index)||index<0)throw Error('请选择 A 表编号列。');
    const times=new Map(),people=[],aIssues=[],byId=new Map();
    const ids=aRows.map(row=>String(row[index]??'').trim());
    for(const id of ids)if(numeric.test(id))times.set(id,(times.get(id)||0)+1);
    ids.forEach((id,i)=>{
      const row=i+2;
      if(!times.has(id))aIssues.push({id:'',row,reason:'invalid'});
      else if(times.get(id)>1)aIssues.push({id,row,reason:'duplicateA'});
      else {
        const person={id,row,pdf:0,word:0,other:0};
        byId.set(id,person);people.push(person);
      }
    });
    const warnings={ambiguous:0,invalid:0,unknown:0,outside:0,duplicateA:0};
    const files=filenames.map(file=>{
      const type=declaredType(file.name),issues=[];
      if(type==='other')issues.push('unknown');
      const id=file.id;
      if(file.kind==='ambiguous')issues.push('ambiguous');
      else if(!numeric.test(id))issues.push('invalid');
      else if(!times.has(id))issues.push('outside');
      else if(times.get(id)>1)issues.push('duplicateA');
      else byId.get(id)[type]++;
      for(const issue of issues)warnings[issue]++;
      return {name:file.name,id,type,issues};
    });
    const counts={none:0,pdfOnly:0,wordOnly:0,both:0,multiple:0,unknown:0};
    for(const person of people){
      person.kind=classify(person);counts[person.kind]++;
    }
    // No recognized evidence is not evidence that everyone failed to submit.
    const canAssess=people.some(p=>p.pdf>0||p.word>0);
    return {people,counts,aIssues,files,warnings,canAssess,problems:files.filter(f=>f.issues.length)};
  }
  const labels=Object.freeze({
    none:'两种都未见',pdfOnly:'仅见 PDF',wordOnly:'仅见 Word',
    both:'两种各一',multiple:'同类多份',unknown:'其他类型待核'
  });
  // A single unresolved filename can change a "not seen" result for someone
  // else. Do not partially export a batch or assume a complete submission.
  function batchBlock(report){
    if(!report?.canAssess)return '请先核对命名规则和编号。';
    if(report.aIssues.length||report.problems.length)return '请先处理 A 表异常行和问题文件，再重选完整一批。';
    return '';
  }
  function reviewBlock(report){
    const issue=batchBlock(report);
    if(issue)return issue;
    if(report.counts.both===report.people.length)return '全部编号均为两种各一，无需导出。';
    return '';
  }
  function reviewRows(report){
    const issue=reviewBlock(report);
    if(issue)throw Error(issue);
    const result=[['编号','待核状态（仅按文件名）']];
    const seen=new Set();
    for(const {id,kind} of report.people){
      if(typeof id!=='string'||!numeric.test(id)||seen.has(id)||
          !Object.hasOwn(labels,kind)||kind==='unknown')throw Error('请重新核查材料。');
      seen.add(id);
      if(kind!=='both')result.push([id,labels[kind]]);
    }
    return result;
  }
  // A edits always change the token. In a clean batch, each person has the
  // same position as in A, so no old names, IDs or file objects are needed.
  function snapshot(report,{token,column,rule}){
    const issue=batchBlock(report);
    if(issue)throw Error(issue);
    if(!Number.isSafeInteger(token)||token<1||!Number.isSafeInteger(column)||column<0||
        !['plain','prefix','mixed'].includes(rule))throw Error('请重新选择名单和规则。');
    const kinds=report.people.map(({row,kind},i)=>{
      if(row!==i+2||!Object.hasOwn(labels,kind)||kind==='unknown')throw Error('请重新核查材料。');
      return kind;
    });
    return {token,column,rule,kinds};
  }
  function sameScope(base,context,size){
    return base&&base.token===context.token&&base.column===context.column&&
      base.rule===context.rule&&base.kinds.length===size;
  }
  // Count only on a compatible, assessable full preview. Do not retain
  // another set of IDs, infer an absence or combine batches.
  function noLongerSeen(base,report,context){
    if(batchBlock(report)||!sameScope(base,context,report.people.length))return null;
    let count=0;
    for(const [i,person] of report.people.entries()){
      if(base.kinds[i]!=='none'&&person.kind==='none')count++;
    }
    return count;
  }
  function changes(base,report,context){
    const current=snapshot(report,context);
    if(!sameScope(base,current,current.kinds.length)){
      throw Error('名单或命名规则已更换，请重新设对照。');
    }
    const result={gained:[],lost:[],changed:[],stable:0};
    current.kinds.forEach((kind,i)=>{
      const before=base.kinds[i];
      if(before===kind)result.stable++;
      else if(kind==='both')result.gained.push(i);
      else if(before==='both')result.lost.push(i);
      else result.changed.push(i);
    });
    return result;
  }
  return {inspect,labels,batchBlock,reviewBlock,reviewRows,snapshot,changes,noLongerSeen};
});
