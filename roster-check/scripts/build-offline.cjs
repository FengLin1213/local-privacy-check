'use strict';
// Emit a self-contained copy on stdout. Keep script execution after the page body.
const fs = require('node:fs');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
let html = read('index.html');
const license = read('LICENSE');
if (license.includes('--')) throw new Error('请检查许可证的注释格式。');
html = html.replace('</head>', () => '<!--\n' + license + '\n-->\n</head>');
const css = read('style.css');
const link = '<link rel="stylesheet" href="style.css">';
if (!html.includes(link) || /<\/style/i.test(css)) throw new Error('请检查样式表引用。');
html = html.replace(link, () => '<style>' + css + '</style>');
const scripts = [];
html = html.replace(/<script defer src="([\w-]+\.js)"><\/script>/g, (_,name) => {
  const text = read(name);
  if (/<\/script/i.test(text)) throw new Error('脚本含有 HTML 结束标签：' + name);
  scripts.push('<script>' + text + '</script>');
  return '';
});
if (!scripts.length || /<(?:link|script)\b/i.test(html) || !html.includes('</body>')) {
  throw new Error('请检查页面资源与正文结束标签。');
}
process.stdout.write(html.replace('</body>', () => scripts.join('') + '</body>'));
