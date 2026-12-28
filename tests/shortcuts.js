'use strict';
/* node tests/shortcuts.js: the shortcut table from main.js with an English and a Hebrew keyboard */
const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'main.js'), 'utf8').replace(/\r/g, '');
const at = src.indexOf('function shortcut('), fn = src.slice(at, src.indexOf('\n}\n', at) + 2);
const shortcut = new Function(fn + '; return shortcut;')();
let bad = 0;
for (const [en, he, shift, want] of [['t', 'א', 0, 'new-tab'], ['w', "'", 0, 'close-tab'], ['t', 'א', 1, 'reopen-tab'], ['f', 'כ', 0, 'find'], ['l', 'ך', 0, 'focus-address'], ['r', 'ר', 0, 'reload'], ['u', 'ו', 0, 'view-source']])
  for (const key of [en, he]) { const got = shortcut({ type: 'keyDown', control: true, shift: !!shift, alt: false, key, code: 'Key' + en.toUpperCase() }); if (got !== want) bad++; console.log(got === want ? '  ok ' : 'FAIL ', `Ctrl+${shift ? 'Shift+' : ''}${key}`, got); }
process.exit(bad ? 1 : 0);
