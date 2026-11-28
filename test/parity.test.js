// Does the Mac match Linux? The same story is played on both: Linux's background program (daemon/core.js with a
// pretend GNOME helper, version 33) and the Mac app's JavaScript (the bundle with a pretend Mac). Then every panel
// and Settings page is compared, and what was written to the clipboard. Differences that are the Mac's own on
// purpose (key symbols, ⌘V, About, Uninstall, image tables built in, the Mac's permissions) are listed and allowed;
// anything else fails.
'use strict';
const path = require('path');
global.window = global;
const { coreFiles } = require('../tools/build-mac');
coreFiles().forEach((f) => require(path.join(__dirname, '..', f)));
const { createCore } = require('../daemon/core');
const { mac, flush, SLACK, CHROME_GPT, MD } = require('./mac-fake');

let passed = 0, failed = 0;
const check = (name, ok, detail) => { if (ok) passed++; else { failed++; console.log('FAIL  ' + name + (detail ? '\n      ' + String(detail).slice(0, 700) : '')); } };
const settle = async () => { for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r)); };
const SETTINGS = JSON.stringify({ setupDone: true });

// ---------------------------------------------------------------- Linux, with a pretend GNOME helper
function linux() {
  const d = { t: Date.parse('2026-11-28T10:20:30'), timers: [], pills: [], writes: [], saved: SETTINGS, clip: { formats: [], text: '', html: '' } };
  d.advance = async (ms) => {
    const end = d.t + ms;
    await settle();
    for (;;) {
      const due = d.timers.filter((x) => x.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      d.timers = d.timers.filter((x) => x !== due);
      d.t = due.at;
      due.fn();
      await settle();
    }
    d.t = end;
    await settle();
  };
  d.core = createCore({
    version: require('../package.json').version, home: '/home/t', log() {},
    store: { read: () => d.saved, write: (s) => { d.saved = s; } },
    shell: {
      setPill: (spec) => d.pills.push(JSON.parse(JSON.stringify(spec))),
      readClip: async () => Object.assign({ secret: false }, d.clip),
      writeClip: async (mime, data) => { d.writes.push({ mime, data }); d.clip = mime === 'text/html' ? { formats: ['text/html'], text: '', html: data } : { formats: ['text/plain'], text: data, html: '' }; return true; },
      paste: () => {},
      setShortcuts: async () => [],
    },
    savePdf: async () => ({ ok: true, name: 'Morph_2026-11-28_10.20.31.pdf', path: '/home/t/Downloads/Morph_2026-11-28_10.20.31.pdf' }),
    update: { check: async () => ({ version: require('../package.json').version }), run: async () => false },
    uninstall: { run: async () => true },
    ocr: { ready: () => false, legacy: () => false, install() {}, remove: async () => true, cancel() {}, dir: '/home/t/.local/share/morph-ocr' },
    openPath() {}, openUri() {}, showInFolder() {},
    now: () => d.t,
    setTimeout: (fn, ms) => { const x = { fn, at: d.t + ms }; d.timers.push(x); return x; },
    clearTimeout: (x) => { d.timers = d.timers.filter((y) => y !== x); },
  });
  d.panel = () => d.pills[d.pills.length - 1];
  return d;
}
const L_SLACK = { app: 'slack', title: 'general - Acme - Slack' };
const L_GPT = { app: 'firefox', title: 'ChatGPT — Mozilla Firefox' };

// ---------------------------------------------------------------- what a person sees, as comparable lines
// Platform words are made the same first: key names (Ctrl Alt V / ⌃⌥V) and the paste key.
const norm = (s) => String(s == null ? '' : s)
  .replace(/⌘V|Ctrl V/g, '<paste>')
  .replace(/Mozilla Firefox|Google Chrome/g, '<browser>');
function lines(spec) {
  const out = [];
  const add = (k, v) => { if (v !== undefined && v !== null && v !== '') out.push(k + ': ' + norm(v)); };
  add('view', spec.view); add('title', spec.title); add('sub', spec.sub); add('note', spec.note); add('section', spec.section);
  if (spec.source) { add('source.title', spec.source.title); add('source.sub', spec.source.sub); add('source.icon', spec.source.icon); }
  if (spec.primary) add('primary', spec.primary.label + ' | ' + (spec.primary.hint || '') + ' | ' + (spec.primary.action || (spec.primary.done ? 'done' : '')));
  if (spec.secondary) add('secondary', spec.secondary.label + ' | ' + spec.secondary.action);
  [].concat(...(spec.options || [])).forEach((o) => add('option', o.label + ' | ' + (o.action || (o.off ? 'off' : o.done ? 'done' : ''))));
  (spec.footer || []).forEach((o) => add('footer', o.label + ' | ' + (o.action || '')));
  (spec.links || []).forEach((o) => add('link', o.label + ' | ' + o.action));
  (spec.tab || []).forEach((o) => add('tab', o.label + ' | ' + (o.action || '')));
  (spec.nav || []).forEach((n) => add('nav', n.label + (n.on ? ' (on)' : '') + ' | ' + n.action));
  const p = spec.pane;
  if (p) {
    add('pane.title', p.title); add('pane.lede', p.lede);
    (p.opts || []).forEach((o) => add('pane.opt', o.label + ' | ' + o.sub + ' | ' + o.sw + ' | ' + o.action));
    (p.actions || []).forEach((o) => add('pane.action', o.label + ' | ' + o.sub + ' | ' + o.action));
    (p.keys || []).forEach((o) => add('pane.key', o.label + ' | ' + o.sw + ' | ' + o.action));
    (p.apps || []).forEach((o) => add('pane.app', o.label + ' | ' + o.sw + ' | ' + o.action));
    (p.cards || []).forEach((o) => add('pane.card', o.label + ' | ' + o.sub + ' | ' + o.action + (o.on ? ' (on)' : '')));
    (p.tail || []).forEach((o) => add('pane.tail', o.label + ' | ' + o.sub + ' | ' + o.action));
    (p.blocks || []).forEach((b) => { add('pane.block', b.kind + ' | ' + (b.title || '') + ' | ' + (b.text || '')); (b.items || []).forEach((x) => add('pane.item', x)); (b.buttons || []).forEach((x) => add('pane.button', x.label + ' | ' + x.action)); if (b.button) add('pane.button', b.button.label + ' | ' + b.button.action); });
    if (p.about) { add('about.version', p.about.version); add('about.text', p.about.text); }
  }
  return out;
}
// The Mac's own wording, on purpose. Each: the page, and a test for the lines that may differ there.
const MAC_ONLY = [
  ['about', /^(pane\.lede|about\.version): /, 'Morph for Mac / for Linux, macOS / GNOME'],
  ['uninstall', /^pane\.(item|block): .*(Start at login|GNOME helper|morph command|Open at login|Morph app in Applications|morph --uninstall|Bin)/, 'what uninstall removes, and how'],
  ['settings', /^pane\.tail: Hide Morph/, 'how to bring Morph back (a terminal command on Linux)'],
  ['ocr', /^pane\.(block|button|item): /, 'image tables: built into the Mac, a download on Linux'],
  ['ocr', /^nav: Image tables/, '(same entry)'],
  ['privacy', /^pane\.action: (Accessibility|Reading copies)/, 'the Mac\'s own permissions'],
  ['main', /^note: Allow Accessibility/, 'the Mac without Accessibility'],
];
function compare(page, lin, mc) {
  const a = lines(lin), b = lines(mc);
  const onlyL = a.filter((x) => !b.includes(x)), onlyM = b.filter((x) => !a.includes(x));
  const allowed = (x) => MAC_ONLY.some(([pg, re]) => (pg === page || pg === '*') && re.test(x));
  const bad = onlyL.filter((x) => !allowed(x)).map((x) => 'Linux only  ' + x).concat(onlyM.filter((x) => !allowed(x)).map((x) => 'Mac only    ' + x));
  const ok = onlyL.filter(allowed).length + onlyM.filter(allowed).length;
  check(page + ': the Mac shows what Linux shows' + (ok ? ' (' + ok + ' Mac-specific lines allowed)' : ''), bad.length === 0, bad.join('\n      '));
  return { onlyL, onlyM };
}

(async () => {
  const L = linux();
  await L.core.start();
  L.core.focus(L_SLACK, 33);
  await L.advance(100);
  const M = mac({ files: { '/Users/t/Library/Application Support/Morph/settings.json': SETTINGS } });
  await M.start();
  M.focus(SLACK);
  await M.advance(800);
  compare('main (nothing copied, in Slack)', L.panel(), M.panel());

  // Copy Markdown in a ChatGPT tab.
  L.core.focus(L_GPT, 33);
  L.clip = { formats: ['text/plain'], text: MD.text, html: '' };
  await L.core.clipboardChanged(undefined, L_GPT);
  await L.advance(100);
  M.copy(CHROME_GPT, MD);
  await M.advance(400);
  compare('main (copied in ChatGPT)', L.panel(), M.panel());

  // Switch to Slack: converted.
  L.core.focus(L_SLACK, 33);
  await L.advance(300);
  M.focus(SLACK);
  await M.advance(800);
  compare('main (converted for Slack)', L.panel(), M.panel());
  const lw = L.writes[L.writes.length - 1], mw = M.writes[M.writes.length - 1];
  check('the same Slack conversion on both', !!lw && !!mw && (lw.data === mw.html || lw.data === mw.text), JSON.stringify([lw, mw]).slice(0, 400));
  check('…and the Mac also keeps the other format (Linux can keep only one)', !!mw && !!mw.html && !!mw.text);

  // Pick Jira in the panel.
  L.core.action('fix:jira'); await L.advance(50);
  M.ctx.__morphAction('fix:jira'); await M.advance(50);
  compare('main (Jira picked)', L.panel(), M.panel());
  const lj = L.writes[L.writes.length - 1], mj = M.writes[M.writes.length - 1];
  check('the same Jira conversion on both', !!lj && !!mj && lj.data === mj.html, JSON.stringify([lj && lj.data.slice(0, 120), mj && mj.html.slice(0, 120)]));
  await L.advance(2000); await M.advance(2000);
  compare('main (after the tick)', L.panel(), M.panel());

  // Undo.
  L.core.action('orig:'); await L.advance(50);
  M.ctx.__morphAction('orig:'); await M.advance(50);
  compare('main (Undo)', L.panel(), M.panel());

  // Every Settings page.
  for (const v of ['settings', 'edit', 'keys', 'privacy', 'ocr', 'updates', 'uninstall', 'about']) {
    L.core.action('view:' + v); await L.advance(50);
    M.ctx.__morphAction('view:' + v); await M.advance(50);
    const page = v === 'edit' ? 'apps' : v;
    const r = compare(page, L.panel(), M.panel());
    if (v === 'keys') {
      const lk = (L.panel().pane.keys || []).map((k) => k.keys.join('+')), mk = (M.panel().pane.keys || []).map((k) => k.keys.join(''));
      check('shortcuts: the same keys, in each system\'s symbols', lk.length === mk.length && lk.every((k, i) => k.replace(/Ctrl/g, '⌃').replace(/Alt/g, '⌥').replace(/Shift/g, '⇧').replace(/\+/g, '') === mk[i]), JSON.stringify([lk, mk]));
    }
    if (process.env.PARITY_VERBOSE && (r.onlyL.length || r.onlyM.length)) console.log('  ' + page + '\n    Linux: ' + r.onlyL.join('\n           ') + '\n    Mac:   ' + r.onlyM.join('\n           '));
  }
  // Settings changes behave the same.
  for (const a of ['toggle:auto', 'size:l', 'toggle:tabicons', 'toggle:readfrom']) {
    L.core.action(a); await L.advance(50);
    M.ctx.__morphAction(a); await M.advance(50);
  }
  const ls = JSON.parse(L.saved), ms = JSON.parse(M.files['/Users/t/Library/Application Support/Morph/settings.json']);
  const keys = ['autoFormat', 'size', 'tabIcons', 'readFrom', 'pillEnabled', 'theme', 'crossLinks', 'linkBack', 'updateCheck'];
  check('the same settings are saved on both', keys.every((k) => JSON.stringify(ls[k]) === JSON.stringify(ms[k])), JSON.stringify(keys.map((k) => [k, ls[k], ms[k]])));
  L.core.action('view:main'); await L.advance(50);
  M.ctx.__morphAction('view:main'); await M.advance(50);
  compare('main (after those changes)', L.panel(), M.panel());

  console.log((failed ? 'FAILED ' : 'ok ') + passed + ' passed, ' + failed + ' failed (Mac matches Linux)');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('FAIL  crashed: ' + (e && e.stack)); process.exit(1); });
