'use strict';
const $=id=>document.getElementById(id);
const states={a:{},b:{}},max=5*1024*1024,encoder=new TextEncoder();
const categories={matched:'已匹配',review:'同键待核',onlyLeft:'仅 A 表',onlyRight:'仅 B 表',duplicates:'重复键',missing:'空匹配键'};
const differences=['review','onlyLeft','onlyRight','duplicates','missing'];
const reasons={different:'显示值不一致',emptyLeft:'A 表显示值为空',emptyRight:'B 表显示值为空',emptyBoth:'两表显示值均为空'};
const reviewOption=$('review-displays');
const resultLabel=(k,g)=>k==='review'?reasons[g.reason]:categories[k];
const notes={matched:'两边各有一条记录，匹配成功。',review:'两表的匹配键相同，但显示值不同或为空。请核对原始记录，导出时保留两行。',onlyLeft:'仅基准表有该键。用于报名对签到时，就是报名后未签到。',onlyRight:'仅核对表有该键。用于报名对签到时，就是签到表出现了未报名的编号。',duplicates:'同一匹配键在任一表出现多次。这些记录未自动配对，请人工核查。',missing:'所选匹配列为空或短行缺列。逐条保留，不与任何记录配对。'};
const sample={a:'学号,姓名\n001,示例甲\n002,示例乙\n003,示例丙\n003,示例丙（复填）\n,未填写编号\n',b:'编号,签到人\n001,示例甲\n003,示例丙\n004,示例丁\n'};
let results=null,tab='onlyLeft',page=0,timers={};
let inputMode='empty';
function setInputMode(mode){
  inputMode=mode;
  const locked=mode==='custom'||!!pendingNames||pairMode();
  $('demo').disabled=$('demo-progress').disabled=locked;
  $('demo-note').textContent=locked?'样例已暂停，避免覆盖正在使用的名单。':'样例全部虚构，不用准备文件。';
  $('trial').hidden=mode!=='sample';
}
function explainTrial(){
  if(inputMode!=='sample')return;
  const completed=anchor&&movement&&movement.counts.gained===1&&$('text-b').value===sample.b+'002,示例乙\n';
  $('trial-text').textContent=completed?'002 原来只在 A 表。补交后，完整 B 表也有了 002，所以新增匹配 1 个。'
    :anchor&&!$('add-sample').hidden?'用「模拟 002 补交」查看前后变化，或替换完整 B 表重新核对。'
    :anchor?'正在比较两轮核对状态。退出试用会清空两张表并结束对照。'
    :'切换分类查看每条差异。退出试用后，两张表都会清空，方便导入自己的名单。';
}
function resetInputs(){
  setInputMode('empty');
  replaceBoth({a:'',b:''});status('两份名单已清空。');
}
function runTrial(withProgress){
  if(inputMode==='custom'||pendingNames||pairMode())return;
  // A restored browser form may have text before an input event is fired.
  if(inputMode==='empty'&&($('text-a').value||$('text-b').value)){
    setInputMode('custom');return;
  }
  setInputMode('sample');replaceBoth(sample);compare();
  if(withProgress&&results){startRound();simulateSubmission();}
}

const add=(tag,text,parent)=>{const x=document.createElement(tag);if(text!==null)x.textContent=text;if(parent)parent.append(x);return x;};
function status(s,isError=false){$('status').textContent=s;$('status').classList.toggle('error',isError);}
// Keep only row -> status and B column labels/indexes, never the old B records.
let anchor=null,movement=null,changePage=0;
const changeLabels={all:'全部变化',gained:'新增匹配',lost:'原匹配转待核',other:'其他状态变化'};
const roundLabel=code=>reasons[code]||categories[code];
const changePageSize=30;
function schemaB(){
  const key=+$('key-b').value,name=+$('name-b').value;
  const head=states.b.table.head;
  return {key,keyName:head[key],name,nameName:head[name]};
}
function compatibleB(){
  if(!anchor||!states.b.table)return true;
  const prev=anchor.schema,now=schemaB();
  return prev.key===now.key&&prev.keyName===now.keyName&&
    (!reviewOption.checked||(prev.name===now.name&&prev.nameName===now.nameName));
}
function clearChanges(){
  movement=null;changePage=0;
  $('round-detail').hidden=true;
  $('export-changes').disabled=true;
  $('change-rows').replaceChildren();
  $('change-kind').replaceChildren();
  $('round-state').textContent='';
  $('add-sample').hidden=true;
}
function endRound(){
  anchor=null;clearChanges();
  $('round').hidden=true;$('round-note').textContent='';
  $('track-offer').hidden=false;
  $('track-round').textContent='将本轮设为对照';
  $('track-note').textContent='等收到补交后，替换完整 B 表即可查看变化。';
  explainTrial();
}
function promptRound(){
  if(!anchor||movement)return;
  const compatible=compatibleB();
  $('round-state').classList.toggle('error',!compatible);
  $('round-state').textContent=compatible
    ?'请提供更新后的完整 B 表，再点「开始对账」。仅导入新补交的几行会把原有记录当成缺项。'
    :'B 表的核对列名或位置已变。请恢复对照时的表头和列顺序，或结束对照后单独核对。';
}
function startRound(){
  if(!results)return;
  const rows=RosterFollowup.snapshot(results);
  if(!rows.size)return;
  anchor={rows,schema:schemaB()};
  clearChanges();
  $('round').hidden=false;$('track-offer').hidden=true;
  const skipped=states.a.table.records.length-rows.size;
  $('round-note').textContent='对照 '+rows.size+' 个 A 表唯一编号'+
    (skipped?'，跳过空编号或重复编号 '+skipped+' 行':'')+'。仅在本页保留。修改 A 表、核对规则或清空会结束对照。';
  promptRound();
  $('add-sample').hidden=!(sample.a===$('text-a').value&&sample.b===$('text-b').value&&
    $('key-a').value==='0'&&$('key-b').value==='0');
  explainTrial();
  $('round-title').focus({preventScroll:true});
  $(inputMode==='sample'?'trial':'round').scrollIntoView({block:'start'});
}
function updateRound(){
  const current=RosterFollowup.snapshot(results);
  $('track-offer').hidden=false;
  $('track-round').disabled=!current.size;
  if(!anchor){
    $('track-note').textContent=current.size?'等收到补交后，替换完整 B 表即可查看变化。':'A 表没有可用于跨轮对照的非空唯一编号。';
    return;
  }
  movement=RosterFollowup.compareRounds(anchor.rows,current);
  $('track-round').textContent='改用本轮作对照';
  $('track-note').textContent='替换原对照后，下一次将与本轮比较。';
  $('add-sample').hidden=true;
  const {counts,changes}=movement;
  $('round-state').classList.remove('error');
  const report=$('round-state');report.replaceChildren();
  if(changes.length){
    for(const [label,count] of [['新增匹配',counts.gained],['原匹配转待核',counts.lost],['其他变化',counts.other],['未变',counts.unchanged]]){
      add('span',label+' '+count,report);
    }
  }else report.textContent='对照的 '+counts.unchanged+' 个编号状态均未变化。';
  $('round-detail').hidden=!changes.length;
  $('export-changes').disabled=!changes.length;
  const picker=$('change-kind');picker.replaceChildren();
  for(const [kind,label] of Object.entries(changeLabels)){
    const n=kind==='all'?changes.length:counts[kind];
    if(n)add('option',label+'（'+n+'）',picker).value=kind;
  }
  changePage=0;renderChanges();
}
function pickedChanges(){
  const kind=$('change-kind').value;
  return kind==='all'?movement.changes:movement.changes.filter(c=>c.kind===kind);
}
function changeKey(row){
  return states.a.table.records[row-2][+$('key-a').value].trim();
}
function renderChanges(){
  const body=$('change-rows');body.replaceChildren();body.scrollTop=0;
  if(!movement||!movement.changes.length)return;
  const list=pickedChanges(),pages=Math.ceil(list.length/changePageSize);
  $('change-pager').hidden=pages<=1;
  $('change-prev').disabled=!changePage;$('change-next').disabled=changePage+1>=pages;
  $('change-page').textContent=(changePage+1)+' / '+pages;
  $('export-changes').textContent='导出变化 CSV（'+list.length+' 行）';
  for(const c of list.slice(changePage*changePageSize,(changePage+1)*changePageSize)){
    const li=add('li',null,body),id=add('span',null,li);
    add('b',changeKey(c.row),id);add('small','A 表第 '+c.row+' 行',id);
    add('span',roundLabel(c.previous)+' → '+roundLabel(c.current),li);
  }
}
function exportChanges(){
  if(!movement||!movement.changes.length)return;
  const lines=[['变化','匹配键','A 表记录行','对照状态','当前状态'].map(CSVCheck.field).join(',')];
  for(const c of pickedChanges()){
    lines.push([changeLabels[c.kind],changeKey(c.row),c.row,roundLabel(c.previous),roundLabel(c.current)]
      .map(CSVCheck.field).join(','));
  }
  downloadLines(lines,'名单对账_补交变化.csv');
}
$('track-round').onclick=startRound;
$('stop-round').onclick=()=>{endRound();updateReady();status('已结束对照。');};
$('replace-b').onclick=()=>{
  $('panel-b').scrollIntoView({block:'center'});
  $('text-b').focus({preventScroll:true});
};
function simulateSubmission(){
  if(!anchor||$('text-a').value!==sample.a||$('text-b').value!==sample.b)return;
  beginInput('b',true);
  $('text-b').value=sample.b+'002,示例乙\n';
  parseSide('b');compare();
}
$('add-sample').onclick=simulateSubmission;
$('change-kind').onchange=()=>{changePage=0;renderChanges();};
$('change-prev').onclick=()=>{changePage--;renderChanges();};
$('change-next').onclick=()=>{changePage++;renderChanges();};
$('export-changes').onclick=exportChanges;

// The paired check only reads A's chosen ID column and parsed filename metadata.
// It never creates B rows. All ordinary CSV actions are suspended in this mode.
let pairPreview=null,pairPage=0;
const pairKinds=RosterPairs.labels;
const pairReasons={ambiguous:'编号歧义',invalid:'无有效编号',unknown:'未知后缀',outside:'名单外',duplicateA:'A 表重号'};
// The tutorial runs the same parser with fixed strings. It has no access to
// the current selection, A/B tables, export methods or real files.
function paintGuide(repaired){
  const groups=[
    ['001_报告.pdf','001_报告.docx'],
    [repaired?'002_修订.pdf':'002_第2版.pdf','002_报告.doc'],
    ['003_原稿.docx','003_修改.doc']
  ];
  const parsed=RosterNames.analyze(groups.flat(),'prefix');
  const report=RosterPairs.inspect([['001'],['002'],['003']],0,parsed.rows);
  const list=$('guide-rows');list.replaceChildren();
  report.people.forEach((person,i)=>{
    const li=add('li',null,list);
    add('code',groups[i].join('、'),li);
    add('b',pairKinds[person.kind],li);
  });
  $('guide-note').textContent=repaired?
    '002 的副本改为 002_修订.pdf 后，只剩一段数字，现已识别出一份 PDF 和一份 Word。003 的两份都是 Word，仍需核查。':
    '002_第2版.pdf 有两段数字，不能确定编号，因此只计入 002 的 Word。试试把虚构副本改成 002_修订.pdf。';
  $('guide-fix').textContent=repaired?'恢复原例子':'模拟修正并重选';
  $('guide-fix').onclick=()=>paintGuide(!repaired);
}
$('pair-try').onclick=()=>{paintGuide(false);$('pair-guide').showModal();};
$('guide-close').onclick=()=>$('pair-guide').close();

function pairMode(){return $('mode-pairs').checked;}
function pairBlock(){
  const a=states.a.table;
  if(!a||!a.records.length)return '先导入含数据的 A 表作为应交名单，不需要 B 表。';
  if(!CSVCheck.isIdHeader(a.head[+$('key-a').value]))return '请在 A 表选择学号、工号或编号等编号列，再选择材料。';
  return '';
}
let pairBase=null,pairDelta=null;
const transitions={gained:'补齐',lost:'转待核',changed:'其他变化'};
function forgetPairs(keepBase=false){
  if(!keepBase)pairBase=null;
  pairDelta=null;
  pairPreview=null;pairPage=0;syncPairExport();
  $('pair-preview').hidden=true;$('pair-search').value='';
  for(const id of ['pair-counts','pair-view','pair-rows','pair-total','pair-warning','pair-range'])$(id).replaceChildren();
}
function pairContext(){
  return {token:states.a.token,column:+$('key-a').value,rule:$('materials-rule').value};
}
// Only a complete, unfiltered review can produce the two-column report.
function pairExportState(){
  if(!pairMode()||!pairPreview||!$('materials').open||pairBlock())return {issue:'请重新选择完整一批材料。'};
  const {head,ragged}=states.a.table;
  const title=head[+$('key-a').value].trim().toLowerCase();
  if(ragged||head.filter(h=>h.trim().toLowerCase()===title).length!==1){
    return {issue:'请先修正 A 表列数不齐或编号列表头重复的问题。'};
  }
  const issue=RosterPairs.batchBlock(pairPreview);
  if(issue)return {issue};
  if($('pair-view').value!=='people'||$('pair-search').value.trim()){
    return {issue:'操作前请回到「全部编号」并清空搜索，以免混淆范围。',filtered:true};
  }
  const unseen=pairBase?RosterPairs.noLongerSeen(pairBase,pairPreview,pairContext()):0;
  if(unseen===null)return {issue:'名单或命名规则已更换，请重新设对照。'};
  return {count:pairPreview.people.length-pairPreview.counts.both,unseen};
}
function syncPairRound(state){
  $('pair-round').hidden=!pairBase;
  $('pair-switch').hidden=!pairDelta;
  $('pair-track').hidden=!!pairDelta;
  $('pair-track').disabled=true;
  $('pair-track').textContent=pairBase?'对比两批':'将本批设为对照';
  const note=$('pair-round-note');
  if(!pairBase)note.textContent='';
  else if(!pairPreview)note.textContent='已记录 '+pairBase.kinds.length+' 个编号的组合状态。请重选补交后的全部材料，不要只选新增文件。';
  else if(!pairDelta)note.textContent=state.issue?
    '保留原对照，暂不比较。'+state.issue:state.unseen?
      '请先核对本批材料的选取范围。':'请在下方确认已选完整一批，点击「对比两批」。';
  else note.textContent='相对原对照：补齐 '+pairDelta.gained.length+'，转待核 '+pairDelta.lost.length+
    '，其他变化 '+pairDelta.changed.length+'，组合类别未变 '+pairDelta.stable+'。已按你确认的完整批次比较。';
  for(const [key,label] of Object.entries(transitions)){
    const button=$('pair-'+key);
    button.disabled=!pairDelta||!pairDelta[key].length;
    button.textContent=label+(pairDelta?'（'+pairDelta[key].length+'）':'');
    button.setAttribute('aria-pressed',String(!!pairDelta&&$('pair-view').value===key));
  }
}
function syncPairExport(){
  const state=pairExportState();
  syncPairRound(state);
  $('pair-confirm').checked=false;
  $('pair-confirm').disabled=!!state.issue;
  $('pair-scope').hidden=!state.unseen;
  $('pair-scope-confirm').checked=false;
  $('pair-scope-confirm').disabled=!state.unseen;
  $('pair-scope-note').textContent=state.unseen?
    '有 '+state.unseen+' 个编号在对照批次有材料，本批两种都未见。请先检查是否只选了新增文件或选错文件夹，不能据此认定未交。':'';
  $('export-pairs').disabled=true;
  $('export-pairs').hidden=!state.count;
  $('pair-export-actions').hidden=!!state.issue||(!state.count&&!!pairDelta);
  $('pair-show-all').hidden=!state.filtered;
  $('pair-export-note').textContent=!pairPreview?'':state.issue?
    state.issue:!state.count?'全部编号均为两种各一，无需导出。':
    '跨全部页，排除「两种各一」。只含编号、待核状态，不含姓名列和文件名。仅供复核，不能认定未交。编号仍可识别个人，请按文本导入。';
  $('export-pairs').textContent='导出待核清单 CSV'+(state.count?'（'+state.count+' 条）':'');
}
$('pair-show-all').onclick=()=>{
  pairView('people');
  ($('pair-scope').hidden?$('pair-confirm'):$('pair-reselect')).focus();
};
$('pair-reselect').onclick=()=>{
  discardPreview(true);updateReady();
  $('materials-files').focus();
  $('materials-rule').scrollIntoView({block:'center'});
};
function pairConfirmed(state){
  return !state.issue&&$('pair-confirm').checked&&(!state.unseen||$('pair-scope-confirm').checked);
}
$('pair-confirm').onchange=$('pair-scope-confirm').onchange=()=>{
  const state=pairExportState();
  const blocked=!pairConfirmed(state);
  $('export-pairs').disabled=blocked||!state.count;
  $('pair-track').disabled=blocked||!!pairDelta;
};
$('export-pairs').onclick=()=>{
  const state=pairExportState();
  if(!state.count||!pairConfirmed(state))return;
  const lines=RosterPairs.reviewRows(pairPreview).map(row=>row.map(CSVCheck.field).join(','));
  if(lines.length!==state.count+1)return;
  saveLines(lines,'名单对账_双份材料待核.csv');
  syncPairExport();
};
$('pair-track').onclick=()=>{
  if(pairDelta||!pairConfirmed(pairExportState()))return;
  const context=pairContext();
  if(!pairBase){
    pairBase=RosterPairs.snapshot(pairPreview,context);
    // Release old filenames immediately, not just when another batch arrives.
    discardPreview(true);updateReady();
  }else{
    pairDelta=RosterPairs.changes(pairBase,pairPreview,context);
    for(const [key,label] of Object.entries(transitions)){
      const option=add('option',label+'（'+pairDelta[key].length+'）',$('pair-view'));
      option.value=key;option.dataset.transition=key;
    }
    pairView(Object.keys(transitions).find(key=>pairDelta[key].length)||'people');
  }
  $('pair-round-note').focus();
};
for(const key of Object.keys(transitions))$('pair-'+key).onclick=()=>{
  if(pairDelta&&pairDelta[key].length)pairView(key);
};
$('pair-end').onclick=()=>{
  pairBase=null;pairDelta=null;
  for(const opt of $('pair-view').querySelectorAll('[data-transition]'))opt.remove();
  if(pairPreview)pairView(pairPreview.canAssess?'people':'problems');
  else syncPairExport();
  $('materials-rule').focus();
};
function setMaterialMode(){
  discardPreview();showReminder();updateReady();
  $('materials-rule').focus();
}
$('mode-list').onchange=$('mode-pairs').onchange=setMaterialMode;
function pairView(kind,search=''){
  $('pair-view').value=kind;$('pair-search').value=search;
  pairPage=0;drawPairs();syncPairExport();
}
function drawPairs(){
  if(!pairPreview)return;
  const key=$('pair-view').value,query=$('pair-search').value.trim();
  const byStatus=Object.hasOwn(pairKinds,key);
  const byChange=pairDelta&&Object.hasOwn(transitions,key);
  const list=byChange?pairDelta[key].map(i=>pairPreview.people[i]):byStatus?pairPreview.people:pairPreview[key];
  const rows=list.filter(r=>(!byStatus||r.kind===key)&&(!query||r.id===query));
  const pages=Math.max(1,Math.ceil(rows.length/namePageSize));
  for(const button of $('pair-counts').children)button.setAttribute('aria-pressed',String(button.dataset.kind===key));
  $('pair-range').textContent='当前 '+rows.length+' 项。'+(query?'按编号精确查找。':'');
  $('pair-pager').hidden=pages===1;
  $('pair-prev').disabled=!pairPage;$('pair-next').disabled=pairPage+1>=pages;
  $('pair-page').textContent=(pairPage+1)+' / '+pages;
  const body=$('pair-rows');body.replaceChildren();body.scrollTop=0;
  for(const r of rows.slice(pairPage*namePageSize,(pairPage+1)*namePageSize)){
    const li=add('li',null,body);
    if(key==='problems'||key==='files'){
      add('bdi',r.name,li);
      add('code',r.id||'不归号',li);
      add('span',r.issues.length?r.issues.map(x=>pairReasons[x]).join('、'):r.type==='pdf'?'PDF':'Word',li);
    }else if(key==='aIssues'){
      add('span','A 表第 '+r.row+' 行',li);
      add('code',r.id||'—',li);add('span',pairReasons[r.reason],li);
    }else{
      const id=add('div',null,li);
      add('code',r.id,id);add('small','A 表第 '+r.row+' 行',id);
      add('span',byChange?pairKinds[pairBase.kinds[r.row-2]]+' → '+pairKinds[r.kind]:
        'PDF × '+r.pdf+' · Word × '+r.word+(r.other?' · 其他 × '+r.other:''),li);
      const item=add('div',null,li);add('b',byChange?transitions[key]:pairKinds[r.kind],item);
      if(r.pdf+r.word+r.other){
        const btn=add('button','看文件名',item);
        btn.setAttribute('aria-label','查看编号 '+r.id+' 的文件名');
        btn.onclick=()=>pairView('files',r.id);
      }
    }
  }
}
function mixedSummary(preview){
  if(!preview.patterns)return '';
  const {plain,prefix}=preview.patterns;
  return '按文件名识别：纯编号 '+plain+' 个，编号带说明 '+prefix+' 个。';
}
function previewPairs(names){
  if(pairBlock())return;
  const parsed=RosterNames.analyze(names,$('materials-rule').value);
  const report=RosterPairs.inspect(states.a.table.records,+$('key-a').value,parsed.rows);
  pairDelta=null;pairPreview=report;
  const {people,aIssues,problems,files,warnings:w,counts}=report;
  $('materials-error').textContent='';
  $('pair-preview').hidden=false;
  $('pair-stop').hidden=report.canAssess;
  $('pair-stop').textContent=report.canAssess?'':'没有 PDF 或 Word 能对应 A 表的唯一编号，暂不列缺件名单。请检查文件名规则、后缀及 A 表编号，切换规则可立即重算。';
  $('pair-counts').hidden=!report.canAssess;
  $('pair-total').textContent='核查 A 表 '+people.length+' 个唯一数字编号 · 选中 '+files.length+' 个文件。'+
    mixedSummary(parsed)+(counts.multiple?'同类多份请核查版本，不自动选取最新文件。':'');
  $('pair-warning').textContent=problems.length||aIssues.length?
    'A 表排除 '+aIssues.length+' 行。问题文件 '+problems.length+' 个：编号歧义 '+w.ambiguous+'、无有效编号 '+w.invalid+
    '、未知后缀 '+w.unknown+'、名单外 '+w.outside+'、A 表重号 '+w.duplicateA+'（原因可重叠）。请先人工核对，不能直接认定未交。':'';
  const picker=$('pair-view'),summary=$('pair-counts');
  picker.replaceChildren();summary.replaceChildren();
  const option=(name,key,n)=>{add('option',name+'（'+n+'）',picker).value=key;};
  if(report.canAssess)option('全部编号','people',people.length);
  option('问题文件','problems',problems.length);
  option('全部文件','files',files.length);
  option('A 表异常行','aIssues',aIssues.length);
  if(report.canAssess)for(const [kind,label] of Object.entries(pairKinds)){
    const button=add('button',label,summary);button.dataset.kind=kind;
    add('b',String(counts[kind]),button);
    button.onclick=()=>pairView(kind);
    option(label,kind,counts[kind]);
  }
  pairView(report.canAssess?'people':'problems');
}
$('pair-view').onchange=()=>pairView($('pair-view').value);
$('pair-search').oninput=()=>{pairPage=0;drawPairs();syncPairExport();};
$('pair-prev').onclick=()=>{pairPage--;drawPairs();};
$('pair-next').onclick=()=>{pairPage++;drawPairs();};
$('pair-close').onclick=()=>{
  $('mode-list').checked=true;discardPreview();showReminder();updateReady();
  $('materials').open=false;$('materials').querySelector('summary').focus();
  status('已退出双份核查。普通对账继续使用原 B 表。');
};

// Filename preview is not B. Retain strings only until cancellation or confirmation.
let pendingNames=null,materialStats=null,namePage=0;
const nameLabels={all:'全部文件',single:'单一编号',duplicate:'重复编号',ambiguous:'编号歧义',invalid:'未识别'};
const namePageSize=20;
function materialBlock(){
  if(!pendingNames)return '';
  if(!pendingNames.accepted)return '没有可写入的编号。请更换规则或重新选择文件。';
  if(reviewOption.checked)return '文件名只生成编号，不能核对显示列。如需继续，请先取消下方「同时核对显示列」。';
  if(anchor&&(anchor.schema.key!==0||anchor.schema.keyName!=='编号')){
    return '正在进行的对照要求不同的 B 表列名或位置。请先结束对照，再使用编号名单。';
  }
  return '';
}
const folderInput=$('materials-folder');
const folderSupported=folderInput.webkitdirectory===true;
folderInput.parentElement.hidden=$('folder-hint').hidden=!folderSupported;
function syncMaterials(){
  const pair=pairMode();
  document.body.classList.toggle('pair-active',pair);
  $('result').hidden=pair||!results;
  $('round').hidden=pair||!anchor;
  $('list-intro').hidden=pair;$('pair-intro').hidden=!pair;
  $('pair-block').textContent=pair?pairBlock():'';
  const blocked=!$('materials-rule').value||(pair?!!pairBlock():!!states.b.reading);
  $('materials-files').disabled=blocked;
  folderInput.disabled=blocked||!folderSupported;
  if(!pendingNames)return;
  const block=materialBlock();
  $('materials-block').textContent=block;
  $('materials-verified').disabled=!!block;
  if(block)$('materials-verified').checked=false;
  $('materials-apply').disabled=!!block||!$('materials-verified').checked;
}
function discardPreview(keepRule=false){
  forgetPairs(keepRule);
  pendingNames=null;namePage=0;
  if(!keepRule)$('materials-rule').value='';
  $('materials-files').value=folderInput.value='';
  $('materials-preview').hidden=true;
  $('materials-verified').checked=false;$('materials-apply').disabled=true;
  $('materials-rows').replaceChildren();$('materials-kind').replaceChildren();
  for(const id of ['materials-count','materials-block','materials-error'])$(id).textContent='';
  setInputMode(inputMode);syncMaterials();
}
function drawFilenames(){
  const kind=$('materials-kind').value;
  const rows=kind==='all'?pendingNames.rows:pendingNames.rows.filter(r=>r.kind===kind);
  const body=$('materials-rows');body.replaceChildren();body.scrollTop=0;
  for(const r of rows.slice(namePage*namePageSize,(namePage+1)*namePageSize)){
    const item=add('li',null,body);item.dataset.kind=r.kind;
    add('bdi',r.name,item);add('code',r.id||'不写入',item);add('span',nameLabels[r.kind],item);
  }
  const pages=Math.ceil(rows.length/namePageSize);
  $('materials-pager').hidden=pages<=1;
  $('materials-prev').disabled=!namePage;$('materials-next').disabled=namePage+1>=pages;
  $('materials-page').textContent=(namePage+1)+' / '+pages;
}
function previewFiles(names){
  if(pairMode())return previewPairs(names);
  const preview=RosterNames.analyze(names,$('materials-rule').value);
  pendingNames=preview;namePage=0;
  const {rows,counts,duplicateIds,accepted,skipped}=preview;
  $('materials-verified').checked=false;
  $('materials-error').textContent='';
  $('materials-preview').hidden=false;
  $('materials-count').textContent='选中 '+rows.length+' 个文件。单一编号 '+counts.single+' 个，重复编号 '+duplicateIds+
    ' 组（'+counts.duplicate+' 个文件），歧义 '+counts.ambiguous+' 个，未识别 '+counts.invalid+' 个。'+mixedSummary(preview);
  $('materials-consent').textContent='我已核对全部预览，确认'+($('text-b').value?'覆盖现有 B 表':'写入 B 表')+
    '。重复编号逐条保留'+(skipped?'，不计入 '+skipped+' 个歧义或未识别文件':'')+'。';
  $('materials-apply').textContent='确认生成 B 表（'+accepted+' 行）';
  const picker=$('materials-kind');picker.replaceChildren();
  for(const [kind,label] of Object.entries(nameLabels)){
    const n=kind==='all'?rows.length:counts[kind];
    if(n)add('option',label+'（'+n+'）',picker).value=kind;
  }
  drawFilenames();setInputMode(inputMode);updateReady();
}
$('materials-rule').onchange=()=>{
  pairBase=null;pairDelta=null;
  const rule=$('materials-rule').value;
  if(!rule){discardPreview();updateReady();return;}
  if(pairPreview)previewPairs(pairPreview.files.map(r=>r.name));
  else if(pendingNames)previewFiles(pendingNames.rows.map(r=>r.name));
  else {syncMaterials();syncPairExport();}
};
// A new choice replaces the full batch, never appends to the previous one.
// Withdraw stale results even if the new picker is cancelled or returns no files.
$('materials-files').onclick=folderInput.onclick=()=>{
  discardPreview(true);updateReady();
};
$('materials-files').onchange=folderInput.onchange=e=>{
  const picker=e.currentTarget;
  if(!picker.files.length){
    discardPreview(true);updateReady();
    $('materials-error').textContent='没有可用的文件，请重新选择完整一批材料。';
    return;
  }
  try{
    // The only operation on a material File is reading File.name.
    // Do not inspect the containing folders, even for a directory selection.
    previewFiles(RosterNames.namesOnly(picker.files));
  }catch(error){
    discardPreview();updateReady();$('materials-error').textContent=error.message;
  }finally{picker.value='';}
};
$('materials-kind').onchange=()=>{namePage=0;drawFilenames();};
$('materials-prev').onclick=()=>{namePage--;drawFilenames();};
$('materials-next').onclick=()=>{namePage++;drawFilenames();};
$('materials-verified').onchange=syncMaterials;
$('materials-cancel').onclick=()=>{
  discardPreview();updateReady();$('materials').open=false;
  $('materials').querySelector('summary').focus();
};
$('materials').ontoggle=()=>{
  if(!$('materials').open&&(pendingNames||pairMode())){
    $('mode-list').checked=true;
    discardPreview();showReminder();updateReady();
  }
};
$('materials-apply').onclick=()=>{
  if(pairMode()||!pendingNames||materialBlock()||!$('materials-verified').checked)return;
  const {accepted,skipped,duplicateIds}=pendingNames;
  const table=RosterNames.buildTable(pendingNames);
  setInputMode('custom');
  beginInput('b');
  $('text-b').value=table;
  parseSide('b');
  materialStats={accepted,skipped,duplicateIds};
  $('material-note').hidden=false;
  $('material-note').classList.toggle('error',!!skipped);
  $('material-note').textContent='由文件名生成 '+accepted+' 行，重复编号 '+duplicateIds+' 组。'+
    (skipped?skipped+' 个文件未计入。请核对后重选完整材料或导入完整 B 表 CSV，再使用催收清单。':'没有写入文件名或文件内容。');
  $('materials').open=false;
  status('B 表已更新。请确认匹配列后重新对账。');
  $('panel-b').scrollIntoView({block:'center'});
};

function invalidate(){
  clearChanges();
  results=null;$('result').hidden=true;
  showReminder();
  $('export').disabled=$('export-current').disabled=true;
  $('search').value='';
  ['filters','rows'].forEach(x=>$(x).replaceChildren());
  updateReady();
}
function clearMaterialNotice(){
  materialStats=null;
  $('material-note').hidden=true;$('material-note').textContent='';
}
function beginInput(side,keepSelection=false){
  if(side==='a'){endRound();forgetPairs();}
  else{
    discardPreview();
    // A pasted edit (even just a trailing newline) or a failed replacement
    // cannot prove that unrecognized materials have been accounted for.
    if(materialStats?.skipped){
      $('material-note').textContent='上批材料有 '+materialStats.skipped+' 个文件未计入。仅修改文本不会解除催收限制；请核对后重选完整材料，或导入完整的 B 表 CSV。';
    }else clearMaterialNotice();
  }
  const s=states[side];s.reading=false;
  clearTimeout(timers[side]);
  s.token=(s.token||0)+1;
  if(!keepSelection)s.selection=null;
  else if(s.table){
    const key=+$('key-'+side).value,name=+$('name-'+side).value;
    s.selection={key,name,keyName:s.table.head[key],nameName:s.table.head[name]};
  }
  s.table=null;s.encoding=null;
  $('key-'+side).disabled=$('name-'+side).disabled=true;
  $('note-'+side).classList.remove('error');
  invalidate();
  return s.token;
}
function updateReady(){
  const ready=!!(states.a.table&&states.b.table);
  const eligible=ready&&['a','b'].every(side=>{
    const name=+$('name-'+side).value;
    return name>=0&&name!==+$('key-'+side).value;
  });
  // Never silently fall back to a key-only comparison after the user opts in.
  reviewOption.disabled=!eligible&&!reviewOption.checked;
  $('compare').disabled=pairMode()||!ready||(reviewOption.checked&&!eligible)||!compatibleB()||!!pendingNames;
  syncMaterials();
  promptRound();
  const note=$('review-note');
  note.classList.toggle('error',ready&&reviewOption.checked&&!eligible);
  if(!ready)note.textContent='例如按学号匹配，再检查姓名。';
  else if(!eligible)note.textContent='请为两表各选一个不同于匹配列的显示列。'+(reviewOption.checked?'也可取消勾选，只按匹配列核对。':'');
  else note.textContent=reviewOption.checked?'同一个编号下，显示值不同或为空的记录将归入「同键待核」。':'例如按学号匹配，再检查姓名。请先确认两边的显示列含义相同。';
}
function guess(headers,pattern,fallback){const i=headers.findIndex(h=>pattern.test(h.trim().toLowerCase()));return i<0?fallback:i;}
function selectColumns(side,headers,old){
  const k=$('key-'+side),n=$('name-'+side);k.replaceChildren();n.replaceChildren();
  const none=add('option','不显示其他列',n);none.value='-1';
  headers.forEach((h,i)=>{const label=(h.trim()||'未命名列')+' · 第 '+(i+1)+' 列';add('option',label,k).value=i;add('option',label,n).value=i;});
  k.disabled=n.disabled=!headers.length;
  if(!headers.length)return;
  k.value=old&&headers[old.key]===old.keyName?old.key:guess(headers,/^(学号|编号|工号|id|student[ _-]?id|email|邮箱)$/,0);
  n.value=old&&(old.name===-1||headers[old.name]===old.nameName)?old.name:guess(headers,/^(姓名|名字|签到人|name|student[ _-]?name)$/,headers.length>1?(+k.value===0?1:0):-1);
}
function parseSide(side){
  const s=states[side],t=$('text-'+side).value, note=$('note-'+side);
  const prev=side==='b'&&anchor?anchor.schema:s.selection;
  s.table=null;note.classList.remove('error');
  try{
    if(!t.trim()){selectColumns(side,[]);note.textContent='待导入。';updateReady();return;}
    if(encoder.encode(t).length>max)throw Error('超过 5 MiB，请拆成小表。');
    const rows=CSVCheck.parse(t,CSVCheck.detect(t));
    if(!rows.length||!rows[0].some(v=>v.trim()))throw Error('第一条记录必须是表头。');
    const [head,...records]=rows;
    const bad=records.filter(r=>r.length!==head.length).length;
    s.table={head,records,ragged:bad>0};
    selectColumns(side,head,prev);
    note.textContent=records.length+' 条记录 · '+head.length+' 列'+(s.encoding?' · '+s.encoding:'')+(bad?' · '+bad+' 条列数不一致，短行空键会单独列出':'');
  }catch(e){selectColumns(side,[]);note.classList.add('error');note.textContent=e.message;}
  updateReady();
}
async function load(side,file){
  if(!file)return;
  const s=states[side],token=beginInput(side),note=$('note-'+side);
  selectColumns(side,[]);
  s.reading=true;syncMaterials();
  note.textContent='正在读取新文件…';status('');
  try{
    if(/\.xlsx?$/i.test(file.name))throw Error('暂不支持 Excel 文件，请另存为 CSV。');
    if(file.size>max)throw Error('文件超过 5 MiB，请拆成小表。');
    const bytes=await file.arrayBuffer();
    if(s.token!==token)return;
    let t,encoding;
    try{t=new TextDecoder('utf-8',{fatal:true}).decode(bytes);encoding='UTF-8';}catch{
      try{t=new TextDecoder('gb18030',{fatal:true}).decode(bytes);encoding='GB18030';}catch{throw Error('无法识别文本编码，请从 Excel 另存为 CSV UTF-8。');}
    }
    s.encoding=encoding;$('text-'+side).value=t;parseSide(side);
    if(side==='b'&&s.table){
      const index=+$('key-b').value;
      if(s.table.records.some(row=>row[index]?.trim()))clearMaterialNotice();
    }
  }catch(e){
    if(s.token!==token)return;
    note.classList.add('error');
    note.textContent=e.message+($('text-'+side).value?' 上次的文本仍在，未用于对账。请编辑文本或重新选文件。':'');
  }finally{
    if(s.token===token){s.reading=false;syncMaterials();}
  }
}
function setTab(k){
  tab=k;page=0;$('search').value='';
  render();
}
const perPage=40;
const value=(cells,i)=>i<0?'':cells[i]??'';
function visibleGroups(){
  return RosterCheck.filterGroups(results[tab],$('search').value,+$('name-a').value,+$('name-b').value);
}
function showEntries(row,entries,side){
  const index=+$('name-'+side).value;
  const label=e=>(value(e.values,index)||'—')+'（第 '+e.row+' 行）';
  const cell=add('td',entries.slice(0,5).map(label).join('、')||'—',row);
  if(entries.length<=5)return;
  const details=add('details',null,cell);
  add('summary','其余 '+(entries.length-5)+' 条',details);
  details.ontoggle=()=>{
    if(details.open&&!details.querySelector('div'))add('div',entries.slice(5).map(label).join('\n'),details);
  };
}
function render(){
  if(!results)return;
  for(const btn of $('filters').children)btn.setAttribute('aria-pressed',String(btn.dataset.category===tab));
  showReminder();
  const list=visibleGroups(),pages=Math.max(1,Math.ceil(list.length/perPage));
  page=Math.min(page,pages-1);
  const count=RosterCheck.rowCount(list),filtered=!!$('search').value.trim();
  const current=$('export-current');
  current.hidden=tab==='matched';
  current.disabled=!count||current.hidden;
  current.textContent='导出'+(filtered?'筛选结果':categories[tab])+'（'+count+' 行）';
  const unit=tab==='duplicates'?'组':(tab==='matched'||tab==='review')?'对':'条';
  const scope=filtered?'筛出 '+list.length+' / '+results[tab].length:'共 '+list.length;
  const explanation=materialStats?.skipped&&tab==='onlyLeft'?'有 '+materialStats.skipped+' 个文件未计入 B 表，请先人工核对，不能据此认定未交。':results.review&&tab==='matched'?'匹配键一致，显示值非空且一致。':notes[tab];
  $('detail').textContent=scope+' '+unit+'。'+explanation+(tab==='duplicates'?' 按整组导出。':'');
  document.querySelector('.scroll').scrollTop=0;
  $('page').textContent=(page+1)+' / '+pages;$('prev').disabled=page===0;$('next').disabled=page+1>=pages;
  const b=$('rows');b.replaceChildren();
  for(const g of list.slice(page*perPage,(page+1)*perPage)){
    const row=add('tr',null,b);
    add('td',g.key||'（空）',row);showEntries(row,g.left,'a');showEntries(row,g.right,'b');add('td',resultLabel(tab,g),row);
  }
  if(!list.length)add('td',filtered?'本类中无匹配项。请清空搜索或切换分类。':'这类没有记录。',add('tr',null,b)).colSpan=4;
}
function compare(){
  try{
    const a=states.a.table,b=states.b.table;
    if(!a||!b||$('compare').disabled)return;
    results=RosterCheck.compare(a.records,b.records,+$('key-a').value,+$('key-b').value);
    if(reviewOption.checked){
      results=RosterCheck.reviewDisplays(results,+$('name-a').value,+$('name-b').value);
    }
    const f=$('filters');f.replaceChildren();
    f.classList.toggle('with-review',!!results.review);
    for(const [k,name] of Object.entries(categories)){
      if(!results[k])continue;
      const button=add('button',name,f);button.type='button';button.dataset.category=k;add('b',String(results[k].length),button);button.onclick=()=>setTab(k);
    }
    const rows=differences.reduce((n,k)=>n+RosterCheck.rowCount(results[k]||[]),0);
    $('summary').textContent=(results.review?'两列一致 ':'已匹配 ')+results.matched.length+' 对，差异涉及 '+rows+' 行。';
    if(materialStats?.skipped)$('summary').textContent+=' 有 '+materialStats.skipped+' 个文件未计入，请先核对。';
    $('result').hidden=false;
    $('export').disabled=!rows;
    $('export').textContent='导出全部差异 CSV（'+rows+' 行）';
    setTab(differences.find(k=>results[k]?.length)||'matched');
    updateRound();
    $(anchor?'round-title':'result-heading').focus({preventScroll:true});
    explainTrial();
    $(inputMode==='sample'?'trial':anchor?'round':'result').scrollIntoView({block:'start'});
    status('核对完成：A 表 '+a.records.length+' 条，B 表 '+b.records.length+' 条。');
  }catch(e){invalidate();status(e.message,true);}
}
// Keep this action separate from both original exports. Searching by display
// value is never used to decide who goes in the minimal two-column file.
function reminderState(){
  if(pairMode()||!results||tab!=='onlyLeft'||!results.onlyLeft.length)return null;
  const header=states.a.table.head[+$('key-a').value];
  const count=results.onlyLeft.length;
  if(materialStats?.skipped)return {issue:'有文件名未识别或存在歧义。请核对后重选完整材料，或导入完整 B 表 CSV。仅修改文本不会解除限制。'};
  if(!CSVCheck.isIdHeader(header))return {issue:'为避免导出姓名或联系方式，请先用学号、工号、编号等编号列匹配。'};
  if($('search').value.trim())return {issue:'请先清空搜索。催收清单只导出完整的「仅 A 表」，不能按显示值筛选。'};
  return {header,count};
}
function showReminder(){
  const state=reminderState();
  $('reminder-confirm').checked=false;
  $('export-reminder').disabled=true;
  $('reminder').hidden=!state;
  if(!state){
    $('reminder').open=false;
    $('reminder-note').textContent='';
    return;
  }
  $('reminder-label').hidden=!!state.issue;
  $('reminder-note').textContent=state.issue||
    '共 '+state.count+' 条，跨全部页。只含 A 表「'+state.header.trim()+'」和类别「仅 A 表」，不含姓名列、源行号等其他字段。编号仍可识别个人；用 Excel 打开时请按文本导入。';
  $('export-reminder').textContent=state.issue?'导出催收清单 CSV':'导出催收清单 CSV（'+state.count+' 条）';
}
$('reminder-confirm').onchange=()=>{
  const state=reminderState();
  $('export-reminder').disabled=!state||!!state.issue||!$('reminder-confirm').checked;
};
$('export-reminder').onclick=()=>{
  const state=reminderState();
  if(!state||state.issue||!$('reminder-confirm').checked)return;
  downloadLines(CSVCheck.reminderLines(results,state.header),'名单对账_催收编号.csv');
};
function exportCSV(currentOnly){
  if(!results||(currentOnly&&!differences.includes(tab)))return;
  const field=CSVCheck.field;
  const lines=[['结果','匹配键','来源表','记录行','显示值'].map(field).join(',')];
  for(const k of currentOnly?[tab]:differences){
    if(!results[k])continue;
    for(const r of currentOnly?visibleGroups():results[k]){
      for(const [side,entries] of [['a',r.left],['b',r.right]]){
        for(const e of entries) lines.push([resultLabel(k,r),r.key,side.toUpperCase(),e.row,value(e.values,+$('name-'+side).value)].map(field).join(','));
      }
    }
  }
  downloadLines(lines,currentOnly?'名单对账_'+categories[tab]+'.csv':'名单对账_差异.csv');
}
function downloadLines(lines,filename){
  if(pairMode())return;
  saveLines(lines,filename);
}
function saveLines(lines,filename){
  if(lines.length<=1)return;
  const url=URL.createObjectURL(new Blob(['\uFEFF'+lines.join('\r\n')+'\r\n'],{type:'text/csv;charset=utf-8'}));
  const a=add('a',null,document.body);a.href=url;a.download=filename;a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
for(const side of ['a','b']){
  $('file-'+side).onchange=e=>{
    const element=e.currentTarget,file=element.files[0];
    element.value='';
    if(file)setInputMode('custom');
    load(side,file);
  };
  $('text-'+side).oninput=()=>{
    setInputMode('custom');
    const needsReview=!!results||$('status').textContent==='名单已修改，请重新对账。';
    beginInput(side,true);
    $('note-'+side).textContent='正在检查文本…';
    status(needsReview?'名单已修改，请重新对账。':'');
    timers[side]=setTimeout(()=>parseSide(side),180);
  };
  $('key-'+side).onchange=()=>{if(side==='a')forgetPairs();endRound();invalidate();status('匹配列已更换，请重新对账。');};
  $('name-'+side).onchange=()=>{
    if(reviewOption.checked){
      endRound();invalidate();status('显示列已更换，请重新对账。');
    }else{
      updateReady();page=0;render();
    }
  };
  parseSide(side);
}
reviewOption.onchange=()=>{
  const hadResults=!!results;
  endRound();invalidate();
  status(hadResults?'核对规则已更换，请重新对账。':'');
};
$('compare').onclick=compare;
$('export').onclick=()=>exportCSV(false);
$('export-current').onclick=()=>exportCSV(true);
$('search').oninput=()=>{page=0;render();};
$('prev').onclick=()=>{page--;render();};$('next').onclick=()=>{page++;render();};
function replaceBoth(text){
  clearMaterialNotice();
  reviewOption.checked=false;$('mode-list').checked=true;$('materials').open=false;
  for(const side of ['a','b']){
    beginInput(side);
    $('text-'+side).value=text[side];
    parseSide(side);
  }
}
$('demo').onclick=()=>runTrial(false);
$('demo-progress').onclick=()=>runTrial(true);
$('reset').onclick=resetInputs;
$('end-trial').onclick=()=>{
  if(inputMode!=='sample')return;
  resetInputs();
  $('panel-a').scrollIntoView({block:'center'});
  $('file-a').focus({preventScroll:true});
};
if($('text-a').value||$('text-b').value)setInputMode('custom');
