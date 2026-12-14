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
      return new Promise(resolve => { window.finishRead = () => resolve(read.call(this)); });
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
const { readFile } = require('node:fs/promises');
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
      assert.deepEqual(errors,[]);
      console.log(width+': offline checks OK');
      await p.close();
    }
  } finally { await browser.close(); }
})().catch(e=>{ console.error(e); process.exitCode=1; });
