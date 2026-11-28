#!/usr/bin/env node
// Every copy Morph's tests know (fixtures, the HTML corpus, the website demo's samples), converted for every app by
// the converter as Linux runs it. The Mac self-test converts the same copies in JavaScriptCore and must get exactly
// the same answers. Usage: node tools/parity-cases.js <out.json>
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
global.window = global;
const { coreFiles } = require('./build-mac');
coreFiles().forEach((f) => require(path.join(ROOT, f)));
const FB = global.FB;
const DESTS = ['slack', 'jira', 'confluence', 'email', 'gdocs', 'markdown', 'text', 'notion', 'linear', 'teams'];

function copies() {
  const out = [];
  const fx = path.join(ROOT, 'test', 'fixtures');
  fs.readdirSync(fx).filter((f) => f.endsWith('.json')).sort().forEach((f) => { const j = JSON.parse(fs.readFileSync(path.join(fx, f), 'utf8')); out.push({ name: 'fixture ' + f, html: j.html || '', text: j.text || '' }); });
  require(path.join(ROOT, 'test', 'html-corpus.js')).forEach((h, i) => out.push({ name: 'corpus ' + i, html: h, text: '' }));
  require(path.join(ROOT, 'demo', 'samples.js'))().forEach((s) => out.push({ name: 'demo ' + s.id, html: s.html || '', text: s.text || '' }));
  return out;
}

function cases() {
  const list = [];
  for (const c of copies()) {
    const read = FB.engine.run({ html: c.html, text: c.text, context: null }, null);
    for (const dest of DESTS) {
      const r = FB.engine.run({ html: c.html, text: c.text, context: null }, dest);
      list.push({ name: c.name, dest, html: c.html, text: c.text, has: !!r.has, source: read.source || '', out: r.out ? { html: r.out.html || '', text: r.out.text || '' } : null });
    }
  }
  return list;
}

if (require.main === module) {
  const all = cases();
  fs.writeFileSync(process.argv[2] || 'parity-cases.json', JSON.stringify(all));
  console.log(all.length + ' conversions written');
}
module.exports = { cases, DESTS };
