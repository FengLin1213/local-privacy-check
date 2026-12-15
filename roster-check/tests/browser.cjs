'use strict';
// Optional integration checks. Only synthetic input; do not use real rosters here.
const assert = require('node:assert/strict');
const { existsSync } = require('node:fs');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const { chromium } = require('playwright');
const executablePath = process.env.CHROMIUM_PATH ||
  (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
const url = pathToFileURL(process.argv[2] || path.resolve(__dirname, '../index.html')).href;

async function paste(p,id,value) {
  await p.locator(id).focus();
  await p.locator(id).evaluate(el => el.setSelectionRange(0, el.value.length));
  await p.keyboard.insertText(value);
}

async function checkInputs(p) {
  await p.click('#demo');
  assert.deepEqual(await p.locator('#filters b').allTextContents(), ['1','1','1','1','1']);
  await p.setInputFiles('#file-a', { name: 'wrong.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('x') });
  assert.match(await p.textContent('#note-a'), /另存为 CSV/);
  assert.match(await p.inputValue('#text-a'), /示例甲/);
  assert(await p.isHidden('#result') && await p.isDisabled('#compare') && await p.isDisabled('#export'));
  assert.doesNotMatch(await p.textContent('#status'), /核对完成/);
  await paste(p,'#text-a','学号,姓名\n001,甲\n005,乙');
  await p.click('#compare');
  assert.match(await p.textContent('#rows'), /005/);
  await paste(p,'#text-a','学号,姓名\n001,甲\n006,乙');
  assert(await p.isHidden('#result') && await p.isDisabled('#export'));
  assert.match(await p.textContent('#status'), /重新对账/);
  await p.click('#compare');
  assert.match(await p.textContent('#rows'), /006/);

  // Delay reads deterministically to simulate rapid changes on a slow disk.
  await p.evaluate(() => {
    const read = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = function () {
      if(this.name !== 'slow.csv') return read.call(this);
      return new Promise(resolve => { window.finishRead = async () => resolve(await read.call(this)); });
    };
  });
  const slow = {name:'slow.csv', mimeType:'text/csv', buffer:Buffer.from('学号\nOLD')};
  await p.setInputFiles('#file-a',slow);
  assert(await p.isHidden('#result') && await p.isDisabled('#export') && await p.isDisabled('#compare'));
  await p.setInputFiles('#file-a',{...slow, name:'new.csv', buffer:Buffer.from('学号\nNEW')});
  await p.click('#compare');
  await p.evaluate(() => window.finishRead());
  assert.equal(await p.inputValue('#text-a'),'学号\nNEW');
  assert.match(await p.textContent('#rows'), /NEW/);
  await p.setInputFiles('#file-a',slow);
  await p.click('#reset');
  await p.evaluate(() => window.finishRead());
  assert.equal(await p.inputValue('#text-a'),'');
  assert(await p.isHidden('#result') && await p.isDisabled('#compare'));
}

const { parse } = require('../csv.js');
const { readFile, mkdtemp, mkdir, writeFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
async function csvDownload(p,id) {
  const [download] = await Promise.all([p.waitForEvent('download'),p.click(id)]);
  const raw = await readFile(await download.path(),'utf8');
  assert.equal(raw[0],'\uFEFF');
  const rows = parse(raw);
  assert.deepEqual(rows.shift(),['结果','匹配键','来源表','记录行','显示值']);
  return rows;
}
async function checkExport(p) {
  await p.click('#demo');
  assert.match(await p.textContent('#summary'),/1 对，差异涉及 6 行/);
  assert.deepEqual(await csvDownload(p,'#export-current'),[['仅 A 表','002','A','3','示例乙']]);
  await p.fill('#search','不存在');
  assert(await p.isDisabled('#export-current'));
  assert.equal((await csvDownload(p,'#export')).length,6);
  await p.click('[data-category="duplicates"]');
  assert.equal(await p.inputValue('#search'),'');
  await p.fill('#search','复填');
  assert.deepEqual((await csvDownload(p,'#export-current')).map(r=>r[2]+r[3]),['A4','A5','B3']);
  await p.click('[data-category="matched"]');
  assert(await p.isHidden('#export-current'));
  await p.click('#reset');
  const multiple=Array.from({length:45},(_,i)=>'X'+i+',name'+i+',hidden');
  const duplicates=Array.from({length:6},(_,i)=>'K,D'+i+',hidden');
  await paste(p,'#text-a',['编号,姓名,备注',...multiple,...duplicates,'=1,+2,hidden'].join('\n'));
  await paste(p,'#text-b','编号,姓名\nK,other');
  await p.click('#compare');
  await p.click('#next');
  assert.equal(await p.textContent('#page'),'2 / 2');
  const current=await csvDownload(p,'#export-current');
  assert.equal(current.length,46);
  assert.deepEqual(current.at(-1),['仅 A 表',"'=1",'A','53',"'+2"]);
  assert(!JSON.stringify(current).includes('hidden'));
  await p.fill('#search','name0');
  assert.equal(await p.textContent('#page'),'1 / 1');
  assert.equal((await csvDownload(p,'#export-current')).length,1);
  await p.selectOption('#name-a','-1');
  assert(await p.isDisabled('#export-current'));
  await p.fill('#search','X0');
  assert.equal((await csvDownload(p,'#export-current'))[0][4],'');
  await p.selectOption('#name-a','1');
  await p.click('[data-category="duplicates"]');
  await p.fill('#search','D5');
  await p.click('#rows summary');
  await p.waitForSelector('#rows details div');
  assert.match(await p.textContent('#rows'),/D5/);
  assert.equal((await csvDownload(p,'#export-current')).length,7);
  assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert(await p.locator(".scroll").evaluate(el => el.scrollWidth <= el.clientWidth));
  await p.click('#reset');
  assert.equal(await p.inputValue('#search'),'');
}

async function checkReview(p) {
  const option='#review-displays';
  await p.click('#demo');
  await paste(p,'#text-b',(await p.inputValue('#text-b')).replace('示例甲','示例乙'));
  await p.check(option);
  await p.click('#compare');
  assert.match(await p.textContent('#summary'),/两列一致 0 对，差异涉及 8 行/);
  assert.deepEqual(await p.locator('#filters b').allTextContents(),['0','1','1','1','1','1']);
  assert.match(await p.textContent('#rows'),/显示值不一致/);
  assert.deepEqual(await csvDownload(p,'#export-current'),[
    ['显示值不一致','001','A','2','示例甲'],['显示值不一致','001','B','2','示例乙']
  ]);
  assert.equal((await csvDownload(p,'#export')).length,8);
  await p.selectOption('#name-a','-1');
  assert(await p.isDisabled('#compare') && await p.isDisabled('#export') && await p.isHidden('#result'));
  assert(await p.isChecked(option));
  await p.selectOption('#name-a','0');
  assert(await p.isDisabled('#compare'));
  await p.uncheck(option);
  await p.click('#compare');
  assert.match(await p.textContent('#summary'),/已匹配 1 对，差异涉及 6 行/);
  assert(await p.isDisabled(option));
  await p.selectOption('#name-a','1');
  await p.check(option);
  assert(await p.isHidden('#result') && await p.isDisabled('#export'));
  await paste(p,'#text-a','编号,姓名,部门\n001,甲,一组\n002,,二组\n003,乙\n004,\n005,同名');
  await paste(p,'#text-b','编号,签到人\n001, 甲 \n002,未填\n003,\n004,\n005,=1');
  await p.click('#compare');
  assert.deepEqual(await p.locator('#filters b').allTextContents(),['1','4','0','0','0','0']);
  const rows=await csvDownload(p,'#export');
  assert.deepEqual(rows.filter(r=>r[2]==='A').map(r=>r[0]),[
    'A 表显示值为空','B 表显示值为空','两表显示值均为空','显示值不一致'
  ]);
  assert.equal(rows.at(-1)[4],"'=1");
  assert.equal(rows.length,8);
  assert(!JSON.stringify(rows).includes('二组'));
  await p.fill('#search','同名');
  assert.equal((await csvDownload(p,'#export-current')).length,2);
  assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await p.selectOption('#name-a','2');
  assert(await p.isHidden('#result') && await p.isDisabled('#export'));
  await p.click('#compare');
  assert.equal(await p.inputValue('#search'),'');
  await p.click('#reset');
  assert(!(await p.isChecked(option)));
  assert(await p.isDisabled(option));
}

async function changeDownload(p) {
  const [download]=await Promise.all([p.waitForEvent('download'),p.click('#export-changes')]);
  const rows=parse(await readFile(await download.path(),'utf8'));
  assert.deepEqual(rows.shift(),['变化','匹配键','A 表记录行','对照状态','当前状态']);
  return rows;
}
async function checkRounds(p) {
  await p.click('#demo');
  await p.click('#track-round');
  assert.match(await p.textContent('#round-note'),/2 个 A 表唯一编号.*跳过.*3 行/);
  await p.click('#add-sample');
  assert.deepEqual(await changeDownload(p),[['新增匹配','002','3','仅 A 表','已匹配']]);
  assert.equal((await csvDownload(p,'#export')).length,5);
  await p.click('#track-round');
  await p.click('#compare');
  assert.match(await p.textContent('#round-state'),/均未变化/);
  assert(await p.isHidden('#round-detail') && await p.isDisabled('#export-changes'));
  await p.setInputFiles('#file-b',{name:'new.csv',mimeType:'text/csv',buffer:Buffer.from('改列,签到人\n001,甲')});
  await p.waitForSelector('#round-state.error');
  assert(await p.isDisabled('#compare') && await p.isHidden('#result'));
  await p.setInputFiles('#file-b',{name:'new.csv',mimeType:'text/csv',buffer:Buffer.from('编号,签到人\n002,示例乙')});
  await p.click('#compare');
  assert.deepEqual(await changeDownload(p),[['原匹配转待核','001','2','已匹配','仅 A 表']]);
  await paste(p,'#text-a','学号,姓名\n001,甲');
  assert(await p.isHidden('#round') && await p.isDisabled('#export-changes'));
  assert.equal(await p.textContent('#change-rows'),'');
  await p.click('#compare');
  await p.click('#track-round');
  await p.check('#review-displays');
  assert(await p.isHidden('#round') && await p.isHidden('#result'));
  await p.click('#reset');

  const keys=Array.from({length:41},(_,i)=>'K'+i+',name'+i);
  await paste(p,'#text-a',['编号,姓名',...keys,'=1,private','M,甲','N,乙'].join('\n'));
  await paste(p,'#text-b','编号,姓名\nM,甲\nN,不一致');
  await p.check('#review-displays');
  await p.click('#compare');
  await p.click('#track-round');
  await paste(p,'#text-b',['编号,姓名',...keys,'=1,private','M,乙','N,'].join('\n'));
  await p.click('#compare');
  assert.match(await p.textContent('#round-state'),/新增匹配 42.*原匹配转待核 1.*其他变化 1/);
  assert.equal((await changeDownload(p)).length,44);
  await p.selectOption('#change-kind','gained');
  await p.click('#change-next');
  assert.equal(await p.textContent('#change-page'),'2 / 2');
  const gained=await changeDownload(p);
  assert.equal(gained.length,42);
  assert.deepEqual(gained.at(-1),['新增匹配',"'=1",'43','仅 A 表','已匹配']);
  assert(!JSON.stringify(gained).includes('private'));
  await p.selectOption('#change-kind','lost');
  assert.deepEqual(await changeDownload(p),[['原匹配转待核','M','44','已匹配','显示值不一致']]);
  await p.selectOption('#change-kind','other');
  assert.deepEqual(await changeDownload(p),[['其他状态变化','N','45','显示值不一致','B 表显示值为空']]);
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await p.click('#stop-round');
  assert(await p.isHidden('#round') && await p.isVisible('#result'));
  await p.click('#track-round');
  await p.click('#reset');
  assert(await p.isHidden('#round') && await p.isDisabled('#export-changes'));
  await paste(p,'#text-a','编号,姓名\nX,甲\nX,乙\n,空');
  await paste(p,'#text-b','编号,姓名\nX,甲');
  await p.click('#compare');
  assert(await p.isDisabled('#track-round'));
  await p.click('#reset');
}

async function checkTrials(p) {
  await p.click('#demo-progress');
  assert(await p.isVisible('#trial'));
  assert.match(await p.textContent('#trial-text'),/002.*新增匹配 1 个/);
  assert.deepEqual(await changeDownload(p),[['新增匹配','002','3','仅 A 表','已匹配']]);
  await p.click('#end-trial');
  assert.equal(await p.inputValue('#text-a'),'');
  assert.equal(await p.inputValue('#text-b'),'');
  assert(await p.isHidden('#trial') && await p.isHidden('#round') && await p.isHidden('#result'));
  assert(await p.isDisabled('#export-changes') && await p.isDisabled('#compare'));
  assert.equal(await p.evaluate(()=>document.activeElement.id),'file-a');
  await p.click('#demo');
  await paste(p,'#text-b','编号,姓名\nX,样本');
  assert(await p.isDisabled('#demo') && await p.isDisabled('#demo-progress') && await p.isHidden('#trial'));
  await p.click('#compare');
  await p.click('#track-round');
  assert(await p.isVisible('#round'));
  assert.equal(await p.inputValue('#text-b'),'编号,姓名\nX,样本');
  await p.click('#reset');
  assert(await p.isEnabled('#demo') && await p.isEnabled('#demo-progress'));
  // checkInputs installed a controllable slow file. No interval may remain for trial buttons.
  await p.setInputFiles('#file-a',{name:'slow.csv',mimeType:'text/csv',buffer:Buffer.from('编号\nPENDING')});
  assert(await p.isDisabled('#demo') && await p.isDisabled('#demo-progress'));
  await p.evaluate(()=>window.finishRead());
  assert.equal(await p.inputValue('#text-a'),'编号\nPENDING');
  assert(await p.isDisabled('#demo') && await p.isDisabled('#demo-progress'));
  await p.click('#reset');
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
}

async function expectDownloadBytes(p,selector,lines,filename) {
  const [file]=await Promise.all([p.waitForEvent('download'),p.click(selector)]);
  assert.equal(file.suggestedFilename(),filename);
  const actual=await readFile(await file.path());
  const expected=Buffer.from('\uFEFF'+lines.join('\r\n')+'\r\n','utf8');
  assert.deepEqual(actual,expected);
  return actual.length;
}
async function checkReminder(p) {
  const header='"编号","类别"',filename='名单对账_催收编号.csv';
  const normal=['"结果","匹配键","来源表","记录行","显示值"','"仅 A 表","002","A","3","示例乙"'];
  await p.click('#demo');
  await expectDownloadBytes(p,'#export-current',normal,'名单对账_仅 A 表.csv');
  await p.click('#reminder summary');
  assert(await p.isDisabled('#export-reminder'));
  assert.match(await p.textContent('#reminder-note'),/学号.*不含姓名列、源行号/);
  await p.check('#reminder-confirm');
  const length=await expectDownloadBytes(p,'#export-reminder',[header,'"002","仅 A 表"'],filename);
  await expectDownloadBytes(p,'#export-current',normal,'名单对账_仅 A 表.csv');
  await p.fill('#search','乙');
  assert(await p.isDisabled('#export-reminder') && await p.isHidden('#reminder-confirm'));
  assert.match(await p.textContent('#reminder-note'),/清空搜索/);
  await p.fill('#search','');
  assert(!(await p.isChecked('#reminder-confirm')) && await p.isDisabled('#export-reminder'));
  await p.click('[data-category="duplicates"]');
  assert(await p.isHidden('#reminder') && await p.isDisabled('#export-reminder'));
  await p.click('#reset');
  const ids=Array.from({length:45},(_,i)=>String(i).padStart(4,'0'));
  await paste(p,'#text-a',['学号,姓名,备注',...ids.map(key=>key+',secret,hidden'),
    '=1,formula,hidden','+0027,more,hidden','ok,甲,secret','dup,复,hidden','dup,复,hidden',
    ',空,hidden','mismatch,乙,hidden'].join('\n'));
  await paste(p,'#text-b','编号,姓名\nok,甲\nmismatch,丙\nextra,丁');
  await p.check('#review-displays');
  await p.click('#compare');
  assert(await p.isHidden('#reminder'));
  await p.click('[data-category="onlyLeft"]');
  await p.click('#next');
  await p.click('#reminder summary');
  await p.check('#reminder-confirm');
  const bytes=await expectDownloadBytes(p,'#export-reminder',[
    header,...ids.map(id=>'"'+id+'","仅 A 表"'),'"\'=1","仅 A 表"','"\'+0027","仅 A 表"'
  ],filename);
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await p.uncheck('#review-displays');
  assert(await p.isDisabled('#export-reminder') && await p.isHidden('#reminder'));
  await p.click('#reset');
  await paste(p,'#text-a','姓名,备注\n甲,未交');
  await paste(p,'#text-b','姓名,备注\n乙,已交');
  await p.click('#compare');
  await p.click('#reminder summary');
  assert(await p.isDisabled('#export-reminder') && await p.isHidden('#reminder-confirm'));
  assert.match(await p.textContent('#reminder-note'),/避免导出姓名/);
  await p.click('#reset');
  console.log('reminder CSV exact bytes:',length,'for sample and',bytes,'for 47 A-only rows; original CSV unchanged');
}

async function chooseMaterials(p,names){
  // Exercise the visible picker with synthetic files, not an injected list of names.
  const [picker]=await Promise.all([p.waitForEvent('filechooser'),p.click('.pick-many')]);
  assert(picker.isMultiple());
  await picker.setFiles(names.map(name=>({
    name,mimeType:'application/octet-stream',buffer:Buffer.from('file-body-must-not-be-read')
  })));
}
async function checkReliability(p) {
  await p.click('#reset');
  await paste(p,'#text-a','学号,姓名\n001,甲\n002,乙');
  await p.click('#materials summary');
  await p.selectOption('#materials-rule','prefix');
  await chooseMaterials(p,['001_报告.pdf','002_第2版.pdf']);
  await p.check('#materials-verified');await p.click('#materials-apply');
  const assertLocked=async ()=>{
    await p.click('#compare');
    await p.click('#reminder summary');
    assert(await p.isDisabled('#export-reminder'));
    assert.match(await p.textContent('#reminder-note'),/仅修改文本不会解除限制/);
  };
  await assertLocked();
  await paste(p,'#text-b','编号\n001\n');
  await assertLocked();
  await p.setInputFiles('#file-b',{name:'bad.xlsx',mimeType:'application/octet-stream',buffer:Buffer.from('x')});
  assert(await p.isDisabled('#compare'));
  await paste(p,'#text-b','编号\n001');
  await assertLocked();
  await p.setInputFiles('#file-b',{name:'empty.csv',mimeType:'text/csv',buffer:Buffer.from('编号\n')});
  await assertLocked();
  await p.setInputFiles('#file-b',{name:'complete.csv',mimeType:'text/csv',buffer:Buffer.from('编号\n001')});
  await p.click('#compare');await p.click('#reminder summary');
  await p.check('#reminder-confirm');
  await expectDownloadBytes(p,'#export-reminder',['"编号","类别"','"002","仅 A 表"'],'名单对账_催收编号.csv');
  assert(await p.isHidden('#material-note'));
  await p.click('#reset');
}

async function checkMaterials(p) {
  await p.click('#reset');
  await paste(p,'#text-a','学号,姓名\n001,甲\n002,乙\n003,丙\n004,丁');
  await paste(p,'#text-b','编号,姓名\n001,甲');
  await p.click('#compare');
  const original=await p.inputValue('#text-b');
  await p.evaluate(()=>{
    const audit=window.materialAudit={names:0,forbidden:[]};
    const deny=what=>function(){audit.forbidden.push(what);throw Error('forbidden: '+what);};
    const getName=Object.getOwnPropertyDescriptor(File.prototype,'name').get;
    Object.defineProperty(File.prototype,'name',{get(){audit.names++;return getName.call(this);}});
    for(const key of ['lastModified','size','type','webkitRelativePath','lastModifiedDate']){
      Object.defineProperty(File.prototype,key,{get:deny('file.'+key)});
    }
    for(const key of ['arrayBuffer','bytes','stream','text','slice']){
      Object.defineProperty(File.prototype,key,{value:deny('file.'+key)});
    }
    for(const key of ['readAsText','readAsArrayBuffer','readAsBinaryString','readAsDataURL']){
      FileReader.prototype[key]=deny('FileReader.'+key);
    }
    const create=URL.createObjectURL;
    URL.createObjectURL=blob=>{
      if(blob instanceof File)deny('file URL')();
      return create.call(URL,blob);
    };
    Storage.prototype.setItem=deny('storage write');
    IDBFactory.prototype.open=deny('IndexedDB');
  });
  await p.click('#materials summary');
  assert(await p.isDisabled('#materials-files'));
  await p.selectOption('#materials-rule','prefix');
  const files=['001_作业.pdf','002_最新.mp4','002_最新.mp4','003_第2次.docx','未编号.pdf','<img src=x>.zip'];
  await chooseMaterials(p,files);
  assert.equal(await p.inputValue('#text-b'),original);
  assert(await p.isDisabled('#materials-apply') && await p.isDisabled('#compare'));
  assert(await p.isVisible('#result'));
  assert.match(await p.textContent('#materials-count'),/单一编号 1 个.*重复编号 1 组（2 个文件）.*歧义 1 个.*未识别 2 个/);
  assert.equal(await p.locator('#materials-rows img').count(),0);
  assert.match(await p.textContent('#materials-consent'),/覆盖现有 B 表/);
  for(const [kind,count] of [['duplicate',2],['ambiguous',1],['invalid',2]]){
    await p.selectOption('#materials-kind',kind);
    assert.equal(await p.locator('#materials-rows li').count(),count);
  }
  await p.check('#materials-verified');
  await p.selectOption('#materials-rule','plain');
  assert(!(await p.isChecked('#materials-verified')));
  assert(await p.isDisabled('#materials-apply'));
  await p.click('#materials-cancel');
  assert.equal(await p.inputValue('#text-b'),original);
  assert.equal(await p.textContent('#materials-rows'),'');
  assert(await p.isEnabled('#compare'));
  await p.click('#materials summary');
  await p.selectOption('#materials-rule','prefix');
  await chooseMaterials(p,files);
  await p.check('#materials-verified');
  await p.click('#materials-apply');
  assert.equal(await p.inputValue('#text-b'),'编号\n001\n002\n002');
  assert(await p.isHidden('#result') && await p.isDisabled('#export'));
  assert.equal(await p.textContent('#materials-rows'),'');
  assert.match(await p.textContent('#material-note'),/3 个文件未计入/);
  await p.click('#compare');
  assert.deepEqual(await p.locator('#filters b').allTextContents(),['1','2','0','1','0']);
  assert.match(await p.textContent('#detail'),/不能据此认定未交/);
  await p.click('#reminder summary');
  assert(await p.isDisabled('#export-reminder'));
  const exported=await csvDownload(p,'#export');
  assert.equal(exported.length,5);
  assert(!/作业|最新|第2次|未编号|file-body|\.pdf|\.mp4/.test(JSON.stringify(exported)));
  await p.click('#track-round');
  await p.click('#materials summary');
  await p.selectOption('#materials-rule','plain');
  const next=['001.pdf','002.mp4','003.docx',...Array.from({length:19},(_,i)=>'X'+i+'.pdf')];
  await chooseMaterials(p,next);
  await p.click('#materials-next');
  assert.equal(await p.textContent('#materials-page'),'2 / 2');
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await p.check('#materials-verified');
  await chooseMaterials(p,['001.pdf','002.mp4','003.docx']);
  assert(!(await p.isChecked('#materials-verified')));
  await p.check('#materials-verified');
  await p.click('#materials-apply');
  await p.click('#compare');
  assert.match(await p.textContent('#round-state'),/新增匹配 2/);
  assert.deepEqual((await changeDownload(p)).map(r=>r[1]),['002','003']);
  await p.click('#reminder summary');
  await p.check('#reminder-confirm');
  await expectDownloadBytes(p,'#export-reminder',['"编号","类别"','"004","仅 A 表"'],'名单对账_催收编号.csv');
  await p.click('#reset');
  await p.click('#demo');
  await p.check('#review-displays');
  await p.click('#materials summary');
  await p.selectOption('#materials-rule','prefix');
  await chooseMaterials(p,['001_演示.pdf']);
  assert(await p.isDisabled('#materials-apply'));
  assert.match(await p.textContent('#materials-block'),/显示列/);
  await p.click('#reset');
  assert.equal(await p.textContent('#materials-rows'),'');
  await paste(p,'#text-a','学号,姓名\n001,甲\n002,乙\n004,丁');
  assert.equal(await p.inputValue('#text-b'),'');
  await p.click('#materials summary');
  await p.selectOption('#materials-rule','prefix');
  await chooseMaterials(p,['001_报告.pdf','004_作业.docx','010_材料.doc']);
  assert.equal(await p.inputValue('#text-b'),'');
  assert.match(await p.textContent('#materials-consent'),/写入 B 表/);
  await p.check('#materials-verified');
  await p.click('#materials-apply');
  await p.click('#compare');
  assert.deepEqual(await p.locator('#filters b').allTextContents(),['2','1','1','0','0']);
  assert.equal(await p.inputValue('#text-b'),'编号\n001\n004\n010');
  assert.equal(await p.locator('#materials-files').evaluate(el=>el.files.length),0);
  await p.click('#reset');
  const audit=await p.evaluate(()=>window.materialAudit);
  assert.equal(audit.names,files.length*2+next.length+3+1+3);
  assert.deepEqual(await p.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0]);
  assert.deepEqual(audit.forbidden,[]);
  console.log('material picker: '+audit.names+' File.name reads, no other file APIs or storage writes');
}

async function checkPairs(p) {
  // checkMaterials has already installed the file-content and storage guards.
  const start=await p.evaluate(()=>window.materialAudit.names);
  const a='学号,姓名\n001,甲\n002,乙\n003,丙\n004,丁\n005,戊\n006,己\n007,庚\n007,辛\n,壬';
  const b='编号,姓名\n001,甲';
  await paste(p,'#text-a',a);await paste(p,'#text-b',b);
  await p.click('#compare');
  await p.click('#reminder summary');await p.check('#reminder-confirm');
  await p.click('#materials summary');
  assert(await p.isChecked('#mode-list'));
  await p.check('#mode-pairs');
  assert(await p.isHidden('#result') && await p.isDisabled('#export-reminder'));
  assert(await p.isDisabled('#compare') && await p.isHidden('#materials-apply'));
  assert(await p.isHidden('#compare'));
  assert.equal(await p.locator('#pair-view').evaluate(el=>getComputedStyle(el).minWidth),'0px');
  const names=['002_报告.pdf','003_结项.docx','004_材料.PDF','004_报告.doc','005_原始.docx','005_修改.doc',
     '006_扫描.png','007_备注.pdf','001_第2版.pdf','008_其他.doc','未知.zip'];
  await p.selectOption('#materials-rule','prefix');
  await chooseMaterials(p,names);
  assert.deepEqual(await p.locator('#pair-counts b').allTextContents(),['1','1','1','1','1','1']);
  assert.match(await p.textContent('#pair-warning'),/排除 3 行.*问题文件 5 个.*编号歧义 1.*未知后缀 2.*名单外 1.*不能直接认定未交/);
  await p.click('#pair-counts [data-kind="multiple"]');
  assert.equal(await p.locator('#pair-rows li').count(),1);
  assert.match(await p.textContent('#pair-rows'),/005.*Word × 2/);
  await p.click('#pair-rows button');
  assert.equal(await p.inputValue('#pair-search'),'005');
  assert.equal(await p.locator('#pair-rows li').count(),2);
  assert.match(await p.textContent('#pair-rows'),/005_原始.docx.*005_修改.doc/);
  await p.selectOption('#pair-view','problems');
  assert.equal(await p.locator('#pair-rows li').count(),5);
  await p.selectOption('#pair-view','aIssues');
  assert.equal(await p.locator('#pair-rows li').count(),3);
  await p.selectOption('#pair-view','people');
  await p.fill('#pair-search','04');
  assert.equal(await p.locator('#pair-rows li').count(),0);
  await p.fill('#pair-search','004');
  assert.match(await p.textContent('#pair-rows'),/PDF × 1.*Word × 1.*两种各一/);
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.equal(await p.inputValue('#text-a'),a);
  assert.equal(await p.inputValue('#text-b'),b);
  await p.selectOption('#materials-rule','plain');
  assert.match(await p.textContent('#pair-warning'),/无有效编号/);
  assert(await p.isHidden('#pair-counts'));
  assert.equal(await p.inputValue('#pair-view'),'problems');
  assert.match(await p.textContent('#pair-stop'),/暂不列缺件名单/);
  assert.doesNotMatch(await p.textContent('#pair-rows'),/两种都未见/);
  const before=await p.textContent('#pair-rows');
  const reads=await p.evaluate(()=>window.materialAudit.names);
  await p.click('#pair-try');
  assert(await p.isVisible('#pair-guide'));
  assert.deepEqual(await p.locator('#guide-rows b').allTextContents(),['两种各一','仅见 Word','同类多份']);
  assert.match(await p.textContent('#guide-note'),/两段数字/);
  await p.click('#guide-fix');
  assert.deepEqual(await p.locator('#guide-rows b').allTextContents(),['两种各一','两种各一','同类多份']);
  assert(await p.locator('#pair-guide').evaluate(el=>el.scrollWidth<=el.clientWidth));
  await p.click('#guide-close');
  assert.equal(await p.textContent('#pair-rows'),before);
  assert.equal(await p.inputValue('#text-a'),a);assert.equal(await p.inputValue('#text-b'),b);
  assert.equal(await p.evaluate(()=>window.materialAudit.names),reads);
  await p.selectOption('#materials-rule','prefix');
  assert(await p.isVisible('#pair-counts') && await p.isHidden('#pair-stop'));
  assert.deepEqual(await p.locator('#pair-counts b').allTextContents(),['1','1','1','1','1','1']);
  await p.click('#pair-close');
  assert.equal(await p.textContent('#pair-rows'),'');
  assert(await p.isVisible('#result') && await p.isDisabled('#export-reminder'));
  assert.equal(await p.inputValue('#text-b'),b);
  await p.click('#reset');

  await p.click('#materials summary');await p.check('#mode-pairs');
  await p.selectOption('#materials-rule','plain');
  assert(await p.isDisabled('#materials-files'));
  await p.click('#pair-try');
  assert.deepEqual(await p.locator('#guide-rows b').allTextContents(),['两种各一','仅见 Word','同类多份']);
  await p.keyboard.press('Escape');
  assert(await p.isHidden('#pair-guide'));
  assert.equal(await p.inputValue('#text-a'),'');
  assert.equal(await p.inputValue('#text-b'),'');
  const ids=Array.from({length:22},(_,i)=>String(i).padStart(3,'0'));
  await paste(p,'#text-a',['编号,姓名',...ids.map(id=>id+',合成')].join('\n'));
  await p.waitForSelector('#materials-files:enabled',{state:'attached'});
  const files=ids.flatMap(id=>[id+'.PDF',id+'.docx']);
  await chooseMaterials(p,files);
  assert.deepEqual(await p.locator('#pair-counts b').allTextContents(),['0','0','0','22','0','0']);
  await p.click('#pair-next');
  assert.equal(await p.textContent('#pair-page'),'2 / 2');
  assert.match(await p.textContent('#pair-rows'),/021/);
  assert.equal(await p.inputValue('#text-b'),'');
  await p.selectOption('#key-a','1');
  assert(await p.isHidden('#pair-preview') && await p.isDisabled('#materials-files'));
  assert.equal(await p.textContent('#pair-rows'),'');
  await p.selectOption('#key-a','0');
  await chooseMaterials(p,['000.pdf','000.docx']);
  await p.check('#mode-list');
  assert(await p.isHidden('#pair-preview') && await p.isHidden('#materials-preview'));
  await p.selectOption('#materials-rule','plain');
  await chooseMaterials(p,['000.pdf','000.docx']);
  assert.match(await p.textContent('#materials-count'),/重复编号 1 组（2 个文件）/);
  assert.equal(await p.inputValue('#text-b'),'');
  await p.click('#reset');
  const audit=await p.evaluate(()=>window.materialAudit);
  assert.equal(audit.names-start,names.length+files.length+4);
  assert.deepEqual(audit.forbidden,[]);
  assert.deepEqual(await p.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0]);
  console.log('paired review and mode compatibility: '+(audit.names-start)+' names, no file content/storage access');
}

async function checkPairExport(p) {
  const ids=Array.from({length:45},(_,i)=>String(i).padStart(3,'0'));
  const a=['编号,姓名',...ids.map(id=>id+',=SYNTHETIC()')].join('\n');
  const files=['000_合成.pdf','000_合成.docx','001_甲.pdf','002_乙.doc','003_甲.doc','003_乙.docx'];
  const auditStart=await p.evaluate(()=>window.materialAudit.names);
  await paste(p,'#text-a',a);
  await p.click('#materials summary');await p.check('#mode-pairs');
  await p.selectOption('#materials-rule','prefix');
  await p.waitForSelector('#materials-files:enabled',{state:'attached'});
  await chooseMaterials(p,files);
  assert(await p.isDisabled('#export-pairs'));
  assert.match(await p.textContent('#export-pairs'),/44 条/);
  await p.check('#pair-confirm');
  await p.click('#pair-next');
  assert.equal(await p.textContent('#pair-page'),'2 / 3');
  const lines=['"编号","待核状态（仅按文件名）"','"001","仅见 PDF"','"002","仅见 Word"','"003","同类多份"',
    ...ids.slice(4).map(id=>'"'+id+'","两种都未见"')];
  const size=await expectDownloadBytes(p,'#export-pairs',lines,'名单对账_双份材料待核.csv');
  assert(!(await p.isChecked('#pair-confirm')) && await p.isDisabled('#export-pairs'));
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await p.check('#pair-confirm');
  await p.fill('#pair-search','002');
  assert(await p.isDisabled('#export-pairs') && await p.isHidden('#pair-confirm'));
  await p.click('#pair-show-all');
  assert.equal(await p.inputValue('#pair-search'),'');
  assert(await p.isDisabled('#export-pairs'));
  await p.check('#pair-confirm');
  await p.click('#pair-counts [data-kind="multiple"]');
  assert(await p.isDisabled('#export-pairs'));
  await p.click('#pair-show-all');
  await p.check('#pair-confirm');
  await chooseMaterials(p,[...files,'002_第2版.pdf']);
  assert.match(await p.textContent('#pair-export-note'),/问题文件/);
  assert(await p.isDisabled('#export-pairs') && !(await p.isChecked('#pair-confirm')));
  await chooseMaterials(p,files);
  assert(await p.isDisabled('#export-pairs'));
  await p.check('#pair-confirm');
  await p.selectOption('#materials-rule','plain');
  assert(await p.isDisabled('#export-pairs'));
  await p.selectOption('#materials-rule','prefix');
  assert(await p.isDisabled('#export-pairs'));
  await p.check('#pair-confirm');
  await paste(p,'#text-a',a+'\n045');
  assert(await p.isHidden('#pair-preview') && await p.isDisabled('#export-pairs'));
  await p.waitForSelector('#materials-files:enabled',{state:'attached'});
  await chooseMaterials(p,files);
  assert.match(await p.textContent('#pair-export-note'),/列数不齐/);
  assert(await p.isDisabled('#export-pairs'));
  await paste(p,'#text-a','编号,编号\n000,111\n001,222');
  await p.waitForSelector('#materials-files:enabled',{state:'attached'});
  await chooseMaterials(p,['000_甲.pdf']);
  assert.match(await p.textContent('#pair-export-note'),/表头重复/);
  assert(await p.isDisabled('#export-pairs'));
  await paste(p,'#text-a','编号\n000');
  await p.waitForSelector('#materials-files:enabled',{state:'attached'});
  await chooseMaterials(p,files.slice(0,2));
  assert.match(await p.textContent('#pair-export-note'),/无需导出/);
  assert(await p.isDisabled('#export-pairs'));
  assert.equal(await p.inputValue('#text-b'),'');
  await p.click('#pair-close');
  assert(await p.isDisabled('#export-pairs'));
  await p.click('#reset');
  const audit=await p.evaluate(()=>window.materialAudit);
  assert.equal(audit.names-auditStart,files.length*4+4);
  assert.deepEqual(audit.forbidden,[]);
  assert.deepEqual(await p.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0]);
  console.log('paired review CSV: 44 IDs, '+size+' bytes; scope, privacy and stale-result checks OK');
}

async function checkMixed(p){
  const start=await p.evaluate(()=>window.materialAudit.names);
  const files=['001.pdf','001_报告.docx','01.doc','1_说明.pdf','002_初稿.docx','002.doc'];
  await paste(p,'#text-a','编号,姓名\n001,甲\n01,乙\n1,丙\n002,丁\n003,戊');
  await p.click('#materials summary');
  assert.equal(await p.inputValue('#materials-rule'),'');
  assert(await p.isDisabled('#materials-files'));
  await p.selectOption('#materials-rule','plain');
  await chooseMaterials(p,files);
  assert.match(await p.textContent('#materials-count'),/未识别 3 个/);
  await p.check('#materials-verified');
  await p.selectOption('#materials-rule','mixed');
  assert(await p.isDisabled('#materials-apply') && !(await p.isChecked('#materials-verified')));
  assert.match(await p.textContent('#materials-count'),/重复编号 2 组.*纯编号 3 个，编号带说明 3 个/);
  await p.check('#materials-verified');
  await p.click('#materials-apply');
  const generated='编号\n001\n001\n01\n1\n002\n002';
  assert.equal(await p.inputValue('#text-b'),generated);
  await p.click('#compare');
  assert.deepEqual(await p.locator('#filters b').allTextContents(),['2','1','0','2','0']);

  await p.click('#materials summary');
  await p.check('#mode-pairs');
  assert.equal(await p.inputValue('#materials-rule'),'');
  await p.selectOption('#materials-rule','mixed');
  await chooseMaterials(p,files);
  assert.deepEqual(await p.locator('#pair-counts b').allTextContents(),['1','1','1','1','1','0']);
  assert.match(await p.textContent('#pair-total'),/纯编号 3 个，编号带说明 3 个/);
  await p.check('#pair-confirm');
  await p.selectOption('#materials-rule','prefix');
  assert(await p.isDisabled('#export-pairs') && !(await p.isChecked('#pair-confirm')));
  assert.match(await p.textContent('#pair-warning'),/问题文件 3 个/);
  await p.selectOption('#materials-rule','mixed');
  assert(await p.isDisabled('#export-pairs') && !(await p.isChecked('#pair-confirm')));
  await p.check('#pair-confirm');
  const lines=['"编号","待核状态（仅按文件名）"','"01","仅见 Word"','"1","仅见 PDF"','"002","同类多份"','"003","两种都未见"'];
  await expectDownloadBytes(p,'#export-pairs',lines,'名单对账_双份材料待核.csv');
  await p.check('#pair-confirm');
  await chooseMaterials(p,[...files,'003_第2版.docx']);
  assert.match(await p.textContent('#pair-warning'),/编号歧义 1/);
  assert(await p.isDisabled('#export-pairs') && !(await p.isChecked('#pair-confirm')));
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await p.click('#pair-close');
  assert.equal(await p.inputValue('#text-b'),generated);
  await p.click('#reset');
  const audit=await p.evaluate(()=>window.materialAudit);
  assert.equal(audit.names-start,3*files.length+1);
  assert.deepEqual(audit.forbidden,[]);
  assert.deepEqual(await p.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0]);
  console.log('mixed filenames: '+(audit.names-start)+' name reads, B-table repeats, paired CSV, consent reset OK');
}

async function checkFolder(p){
  const start=await p.evaluate(()=>window.materialAudit.names);
  const dir=await mkdtemp(path.join(tmpdir(),'roster-fixture-'));
  const write=(sub,name)=>writeFile(path.join(dir,sub,name),'synthetic-content-must-not-be-read');
  const choose=async()=>{
    const [picker]=await Promise.all([p.waitForEvent('filechooser'),p.click('.pick-folder')]);
    assert(await p.isHidden('#materials-preview') && await p.isHidden('#pair-preview'));
    assert(await p.isDisabled('#materials-apply') && await p.isDisabled('#export-pairs'));
    await picker.setFiles(dir);
  };
  try{
    // Two files have identical names in different subdirectories.
    await mkdir(path.join(dir,'private-batch','004'),{recursive:true});
    await write('','001_报告.docx');
    await write('','002.pdf');
    await write('private-batch','001.pdf');
    await write('private-batch','003.doc');
    await write('private-batch/004','003.doc');
    await paste(p,'#text-a','编号\n001\n002\n003\n004');
    await p.click('#materials summary');
    assert(await p.isDisabled('#materials-folder'));
    assert.match(await p.textContent('#folder-hint'),/子目录/);
    await p.selectOption('#materials-rule','mixed');
    await chooseMaterials(p,['099.pdf']);
    await p.check('#materials-verified');
    await choose();
    await p.waitForSelector('#materials-preview');
    assert(!(await p.isChecked('#materials-verified')) && await p.isDisabled('#materials-apply'));
    assert.match(await p.textContent('#materials-count'),/选中 5 个文件.*重复编号 2 组（4 个文件）/);
    assert.doesNotMatch(await p.textContent('#materials-rows'),/private-batch|roster-fixture|synthetic-content|099/);
    assert.equal(await p.locator('#materials-folder').evaluate(el=>el.files.length),0);
    await p.check('#materials-verified');
    await p.click('#materials-apply');
    const prior=await p.inputValue('#text-b');
    assert.deepEqual(prior.split('\n').slice(1).sort(),['001','001','002','003','003']);
    await p.click('#materials summary');
    await p.check('#mode-pairs');
    await p.selectOption('#materials-rule','mixed');
    await p.waitForSelector('#materials-folder:enabled',{state:'attached'});
    await choose();
    await p.waitForSelector('#pair-preview');
    assert.deepEqual(await p.locator('#pair-counts b').allTextContents(),['1','1','0','1','1','0']);
    await p.check('#pair-confirm');
    const lines=['"编号","待核状态（仅按文件名）"','"002","仅见 PDF"','"003","同类多份"','"004","两种都未见"'];
    await expectDownloadBytes(p,'#export-pairs',lines,'名单对账_双份材料待核.csv');
    await p.check('#pair-confirm');
    await chooseMaterials(p,['001.pdf']);
    assert(await p.isDisabled('#export-pairs') && !(await p.isChecked('#pair-confirm')));
    assert.match(await p.textContent('#pair-total'),/选中 1 个文件/);
    await p.check('#pair-confirm');
    await write('private-batch/004','报告.pdf');
    await write('private-batch/004','004_第2版.docx');
    await choose();
    await p.waitForSelector('#pair-preview');
    assert.match(await p.textContent('#pair-warning'),/问题文件 2 个.*编号歧义 1.*无有效编号 1/);
    assert(await p.isDisabled('#export-pairs') && !(await p.isChecked('#pair-confirm')));
    await p.selectOption('#pair-view','files');
    assert.equal(await p.locator('#pair-rows li').count(),7);
    assert.doesNotMatch(await p.textContent('#pair-rows'),/private-batch|roster-fixture|synthetic-content/);
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await p.click('#pair-close');
    assert.equal(await p.inputValue('#text-b'),prior);
    await p.click('#reset');
    const audit=await p.evaluate(()=>window.materialAudit);
    assert.equal(audit.names-start,1+5+5+1+7);
    assert.deepEqual(audit.forbidden,[]);
    assert.deepEqual(await p.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0]);
    console.log('nested folder: '+(audit.names-start)+' name reads, duplicate basenames, no paths, stale export blocked');
  }finally{
    await rm(dir,{recursive:true,force:true});
  }
}
async function checkPairRounds(p){
  const start=await p.evaluate(()=>window.materialAudit.names);
  const ids=Array.from({length:25},(_,i)=>String(i).padStart(3,'0'));
  const roster='编号,学号\n'+ids.map(id=>id+',9'+id).join('\n');
  const old=['000_旧记录.pdf','000.doc','001.pdf','002_旧稿.doc','003_首批.docx'];
  const current=['000.doc','001.docx','002.pdf','003.doc',...ids.slice(3).flatMap(id=>[id+'.pdf',id+'_新批次.docx'])];
  // 003 is now multiple rather than Word only. 004 through 024 have both.
  const complete=ids.flatMap(id=>[id+'.pdf',id+'.docx']);
  let reads=0;
  const select=async files=>{
    await chooseMaterials(p,files);reads+=files.length;
    assert(await p.isDisabled('#pair-track') && !(await p.isChecked('#pair-confirm')));
    assert(await p.isHidden('#pair-switch'));
  };
  const confirm=async()=>{
    await p.check('#pair-confirm');
    await p.click('#pair-track');
  };
  const stopped=async()=>{
    assert(await p.isHidden('#pair-round') && await p.isHidden('#pair-switch'));
    assert.equal(await p.textContent('#pair-round-note'),'');
    assert.equal(await p.locator('#pair-view [data-transition]').count(),0);
    assert(!(await p.isChecked('#pair-confirm')) && await p.isDisabled('#pair-track'));
  };
  await paste(p,'#text-a',roster);
  await p.click('#materials summary');
  await p.check('#mode-pairs');
  await p.selectOption('#materials-rule','mixed');
  await p.waitForSelector('#materials-files:enabled',{state:'attached'});
  await select(old);
  await p.check('#pair-confirm');
  await p.fill('#pair-search','000');
  assert(await p.isDisabled('#pair-track'));
  await p.click('#pair-show-all');
  await confirm();
  assert(await p.isHidden('#pair-preview'));
  assert.equal(await p.textContent('#pair-rows'),'');
  assert.match(await p.textContent('#pair-round-note'),/25 个编号/);
  assert.equal(await p.locator('#materials-files').evaluate(el=>el.files.length),0);

  await select([...current,'004_第2稿.pdf']);
  assert.match(await p.textContent('#pair-round-note'),/暂不比较.*问题文件/);
  assert(await p.isDisabled('#pair-confirm'));
  await select(current);
  await confirm();
  assert.match(await p.textContent('#pair-round-note'),/补齐 21，转待核 1，其他变化 3，组合类别未变 0/);
  assert.equal(await p.inputValue('#pair-view'),'gained');
  assert.match(await p.textContent('#pair-rows'),/004.*两种都未见 → 两种各一/);
  await p.click('#pair-next');
  assert.equal(await p.textContent('#pair-page'),'2 / 2');
  assert.match(await p.textContent('#pair-rows'),/024/);
  await p.click('#pair-lost');
  assert.match(await p.textContent('#pair-rows'),/000.*两种各一 → 仅见 Word/);
  await p.click('#pair-changed');
  assert.equal(await p.locator('#pair-rows li').count(),3);
  await p.fill('#pair-search','003');
  assert.match(await p.textContent('#pair-rows'),/003.*仅见 Word → 同类多份/);
  await p.click('#pair-rows button');
  assert.doesNotMatch(await p.textContent('#pair-rows'),/旧记录|旧稿|首批/);
  assert.match(await p.textContent('#pair-rows'),/新批次/);
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await p.click('#pair-show-all');
  await p.check('#pair-confirm');
  await expectDownloadBytes(p,'#export-pairs',['"编号","待核状态（仅按文件名）"','"000","仅见 Word"',
    '"001","仅见 Word"','"002","仅见 PDF"','"003","同类多份"'],'名单对账_双份材料待核.csv');

  const [picker]=await Promise.all([p.waitForEvent('filechooser'),p.click('.pick-many')]);
  assert(await p.isHidden('#pair-preview') && await p.isHidden('#pair-switch'));
  await picker.setFiles([]);
  assert.doesNotMatch(await p.textContent('#pair-round-note'),/补齐|转待核/);
  assert(await p.isDisabled('#pair-track'));
  await select(complete);
  await confirm();
  assert.match(await p.textContent('#pair-round-note'),/补齐 24，转待核 0，其他变化 0，组合类别未变 1/);
  await p.click('#pair-end');
  await stopped();
  assert(await p.isDisabled('#export-pairs') && await p.isVisible('#pair-confirm'));
  await confirm();
  await select(complete);
  await confirm();
  assert.match(await p.textContent('#pair-round-note'),/组合类别未变 25/);
  await p.selectOption('#materials-rule','plain');
  await stopped();
  await confirm();
  await p.selectOption('#key-a','1');
  await stopped();
  await p.selectOption('#key-a','0');
  await select(complete);await confirm();
  await paste(p,'#text-a',roster+'\n025,9025');
  await stopped();
  await p.waitForSelector('#materials-files:enabled',{state:'attached'});
  await select(complete);await confirm();
  await p.check('#mode-list');
  await stopped();
  await p.check('#mode-pairs');
  await p.selectOption('#materials-rule','plain');
  await select(complete);await confirm();
  await p.click('#materials summary');
  await p.waitForSelector('#mode-list:checked',{state:'attached'});
  await stopped();
  assert.equal(await p.inputValue('#text-b'),'');
  await p.click('#reset');
  const audit=await p.evaluate(()=>window.materialAudit);
  assert.equal(audit.names-start,reads);
  assert.deepEqual(audit.forbidden,[]);
  assert.deepEqual(await p.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0]);
  console.log('paired rounds: 21 gained / 1 lost / 3 changed, cancel and scope reset OK');
}

async function checkPairScope(p){
  const start=await p.evaluate(()=>window.materialAudit.names);
  const first=['001.pdf','001.doc','002.docx','003.pdf'];
  const addOnly=['004.pdf','004.docx'];
  const b='编号\n002\n003';
  await paste(p,'#text-a','编号\n001\n002\n003\n004');
  await paste(p,'#text-b',b);
  await p.click('#compare');
  await p.click('#track-round');
  const previous=await p.textContent('#round-state');
  await p.click('#materials summary');
  await p.check('#mode-pairs');
  await p.selectOption('#materials-rule','plain');
  await chooseMaterials(p,first);
  assert(await p.isHidden('#pair-scope'));
  await p.check('#pair-confirm');
  await p.click('#pair-track');
  const blocked=async()=>{
    assert(await p.isDisabled('#pair-track') && await p.isDisabled('#export-pairs'));
    assert(await p.isHidden('#pair-switch'));
  };
  await chooseMaterials(p,addOnly);
  assert.match(await p.textContent('#pair-scope-note'),/3 个编号.*两种都未见/);
  await p.check('#pair-confirm');
  await blocked();
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await p.click('#pair-reselect');
  assert(await p.isHidden('#pair-preview') && await p.isVisible('#pair-round'));
  assert.equal(await p.textContent('#pair-scope-note'),'');
  await chooseMaterials(p,[...first,...addOnly]);
  assert(await p.isHidden('#pair-scope'));
  await p.check('#pair-confirm');
  await p.click('#pair-track');
  assert.match(await p.textContent('#pair-round-note'),/补齐 1，转待核 0.*已按你确认/);

  // A different folder can still happen to contain a valid ID.
  const dir=await mkdtemp(path.join(tmpdir(),'wrong-batch-'));
  try{
    await writeFile(path.join(dir,'003.pdf'),'synthetic-only');
    const [picker]=await Promise.all([p.waitForEvent('filechooser'),p.click('.pick-folder')]);
    await picker.setFiles(dir);
    await p.waitForSelector('#pair-scope');
    assert.match(await p.textContent('#pair-scope-note'),/2 个编号.*选错文件夹/);
    await p.check('#pair-scope-confirm');
    await blocked();
    await p.check('#pair-confirm');
    assert(await p.isEnabled('#pair-track') && await p.isEnabled('#export-pairs'));
    await p.fill('#pair-search','003');
    await blocked();
    await p.click('#pair-show-all');
    assert(!(await p.isChecked('#pair-scope-confirm')) && !(await p.isChecked('#pair-confirm')));
    await blocked();
    await p.check('#pair-scope-confirm');
    await p.check('#pair-confirm');
  }finally{
    await rm(dir,{recursive:true,force:true});
  }
  // A dirty batch never bypasses the hard stop via the extra acknowledgement.
  await chooseMaterials(p,['003.pdf','999.docx']);
  assert(await p.isHidden('#pair-scope') && await p.isDisabled('#pair-scope-confirm'));
  assert(!(await p.isChecked('#pair-scope-confirm')) && !(await p.isChecked('#pair-confirm')));
  await blocked();
  // A genuine removal may be confirmed; no document from the first batch is added back.
  await chooseMaterials(p,['002.docx','003.pdf']);
  assert.match(await p.textContent('#pair-scope-note'),/1 个编号/);
  await p.check('#pair-confirm');
  await blocked();
  await p.check('#pair-scope-confirm');
  await expectDownloadBytes(p,'#export-pairs',['"编号","待核状态（仅按文件名）"','"001","两种都未见"',
    '"002","仅见 Word"','"003","仅见 PDF"','"004","两种都未见"'],'名单对账_双份材料待核.csv');
  assert(!(await p.isChecked('#pair-confirm')) && !(await p.isChecked('#pair-scope-confirm')));
  await blocked();
  await p.check('#pair-confirm');
  await p.check('#pair-scope-confirm');
  await p.click('#pair-track');
  assert.match(await p.textContent('#pair-round-note'),/补齐 0，转待核 1.*已按你确认/);
  assert.match(await p.textContent('#pair-rows'),/001.*两种各一 → 两种都未见/);
  await p.click('#pair-close');
  assert(await p.isHidden('#pair-round'));
  assert.equal(await p.textContent('#pair-scope-note'),'');
  assert.equal(await p.inputValue('#text-b'),b);
  assert.equal(await p.textContent('#round-state'),previous);
  assert(await p.isVisible('#round'));
  await p.click('#reset');
  const audit=await p.evaluate(()=>window.materialAudit);
  assert.equal(audit.names-start,4+2+6+1+2+2);
  assert.deepEqual(audit.forbidden,[]);
  assert.deepEqual(await p.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0]);
  console.log('scope guard: 3 disappeared for additions only, 2 for wrong folder, 1 verified removal, B unchanged');
}

async function checkFolderFallback(p){
  await p.addInitScript(()=>{delete HTMLInputElement.prototype.webkitdirectory;});
  await p.reload();
  await p.click('#materials summary');
  await p.selectOption('#materials-rule','plain');
  assert(await p.isHidden('.pick-folder') && await p.isDisabled('#materials-folder'));
  assert(await p.isHidden('#folder-hint') && await p.isVisible('.pick-many'));
  await chooseMaterials(p,['009.pdf']);
  await p.check('#materials-verified');
  await p.click('#materials-apply');
  assert.equal(await p.inputValue('#text-b'),'编号\n009');
  console.log('folder feature absent: multi-file fallback OK');
}

async function checkLimit(p) {
  const csv=side=>Buffer.from('编号,姓名\n'+Array.from({length:50000},(_,i)=>String(i).padStart(6,'0')+','+(side==='B'&&i%100===0?'乙':'甲')+i).join('\n'));
  for(const side of ['A','B'])await p.setInputFiles('#file-'+side.toLowerCase(),{name:side+'.csv',mimeType:'text/csv',buffer:csv(side)});
  await p.check('#review-displays');
  await p.click('#compare');
  const counts=await p.locator('#filters b').allTextContents();
  assert.deepEqual(counts,['49500','500','0','0','0','0']);
  const exportRows=await csvDownload(p,'#export-current');
  assert.equal(exportRows.length,1000);
  await p.fill('#search','乙49900');
  assert.equal(await p.locator('#rows tr').count(),1);
  assert.match(await p.textContent('#rows'),/049900/);
  await p.click('[data-category="matched"]');
  await p.fill('#search','049999');
  assert.equal(await p.locator('#rows tr').count(),1);
  assert.match(await p.textContent('#rows'),/049999/);
  await p.click('#track-round');
  await p.setInputFiles('#file-b',{name:'updated.csv',mimeType:'text/csv',buffer:csv('A')});
  await p.click('#compare');
  assert.match(await p.textContent('#round-state'),/新增匹配 500.*未变 49500/);
  assert.equal((await changeDownload(p)).length,500);
  console.log('50,000 + 50,000 rows: 49,500 equal pairs, 500 review pairs, 1,000 exported rows, then 500 matched changes');
}

(async () => {
  const browser=await chromium.launch({executablePath,args:['--disable-gpu','--disable-dev-shm-usage']});
  try {
    for (const width of [1366,390,320]) {
      const p=await browser.newPage({viewport:{width,height:844},offline:true});
      const errors=[];
      p.on('pageerror',e=>errors.push(e.message));
      p.on('request',r=>{ if (/^https?:/i.test(r.url())) errors.push(r.url()); });
      await p.goto(url);
      await checkInputs(p);
      await checkExport(p);
      await checkReview(p);
      await checkRounds(p);
      await checkTrials(p);
      await checkReminder(p);
      if(width===1366&&process.env.ROSTER_STRESS==='1')await checkLimit(p);
      await checkReliability(p);
      await checkMaterials(p);
      await checkPairs(p);
      await checkPairExport(p);
      await checkMixed(p);
      await checkFolder(p);
      await checkPairRounds(p);
      await checkPairScope(p);
      await checkFolderFallback(p);
      assert.deepEqual(errors,[]);
      console.log(width+': offline checks OK');
      await p.close();
    }
  } finally { await browser.close(); }
})().catch(e=>{ console.error(e); process.exitCode=1; });
