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
  return {inspect};
});
