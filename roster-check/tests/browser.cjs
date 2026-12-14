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

(async () => {
  const browser=await chromium.launch({executablePath,args:['--disable-gpu','--disable-dev-shm-usage']});
  try {
    for (const width of [1366,390]) {
      const p=await browser.newPage({viewport:{width,height:844},offline:true});
      const errors=[];
      p.on('pageerror',e=>errors.push(e.message));
      p.on('request',r=>{ if (/^https?:/i.test(r.url())) errors.push(r.url()); });
      await p.goto(url);
      await checkInputs(p);
      assert.deepEqual(errors,[]);
      console.log(width+': offline checks OK');
      await p.close();
    }
  } finally { await browser.close(); }
})().catch(e=>{ console.error(e); process.exitCode=1; });
