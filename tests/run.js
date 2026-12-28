'use strict';
/* npm test: opens the real browser several times side by side (each with its own empty profile), against a small local web server. */
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..'), TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'mb-test-'));
const only = process.argv.slice(2);

const page = (title, body) => `<!doctype html><meta charset="utf-8"><title>${title}</title><body style="margin:0">${body}`;
const BIG = 'position:fixed;inset:0;display:block;width:100vw;height:100vh';
const server = http.createServer((q, s) => {
  const p = q.url.split('?')[0];
  const html = {
    '/a': page('Page A', '<p>hello hello hello</p>'), '/b': page('Page B', 'b'),
    '/auto': page('Auto', '<script>window.open("/b");window.open("/b","x","width=300,height=200")</script>'),
    '/link': page('Link', `<a target="_blank" href="/b" style="${BIG}">go</a>`),
    '/pop': page('Pop', `<button style="${BIG}" onclick="window.open('/child','p','width=420,height=300')">x</button><script>onmessage=e=>{document.title='GOT '+e.data}</script>`),
    '/child': page('Child', '<script>if(opener){opener.postMessage("hi","*");setTimeout(()=>close(),300)}</script>'),
    '/frame': page('Frame', '<iframe id="f" src="man://browser.domain/"></iframe>'),
    '/ads': page('Ads', '<script src="https://www.googletagmanager.com/gtag/js?id=x"></script><script src="https://securepubads.g.doubleclick.net/tag/js/gpt.js"></script>'),
    '/notif': page('Notif', '<script>document.title="N "+Notification.permission</script>'),
  }[p];
  if (p === '/file.bin') { s.writeHead(200, { 'content-disposition': 'attachment; filename="mbtest.bin"' }); return s.end(Buffer.alloc(5000, 1)); }
  s.writeHead(html ? 200 : 404, { 'content-type': 'text/html' }); s.end(html || 'no');
});

// runs inside the browser's own window
const LIB = `
const out = [], sleep = ms => new Promise(r => setTimeout(r, ms));
const ok = (name, v, extra) => out.push([!!v, name, v ? '' : String(extra ?? '')]);
const until = async (f, ms = 12000) => { const e = Date.now() + ms; for (;;) { let v; try { v = await f(); } catch {} if (v) return v; if (Date.now() > e) return null; await sleep(60); } };
const open = async p => { const t = createTab(/^[a-z]+:/.test(p) ? p : B + p, { end: true }); await until(() => t.ready && !t.loading && t.title); return t; };
const why = async t => { const s = await t.wv.executeJavaScript('JSON.stringify([window.__got || 0, innerWidth, document.visibilityState, document.hasFocus()])').catch(e => String(e)); return 'clicks/width/visible/focus ' + s + ' active ' + (t === active) + ' toast ' + $('#toast').textContent; };
const click = async t => { const o = { x: 60, y: 60, button: 'left', clickCount: 1 }; await sleep(400); await t.wv.executeJavaScript('window.__got = 0; addEventListener("mousedown", () => { window.__got++; }, true); 0'); t.wv.sendInputEvent({ type: 'mouseDown', ...o }); t.wv.sendInputEvent({ type: 'mouseUp', ...o }); };
`;
const SCENARIOS = {
  core: { code: `
    ok('case kept in path', toUrl('Cool.domain/AbC') === 'man://cool.domain/AbC', toUrl('Cool.domain/AbC'));
    ok('x.app.link is a normal site', !INTERNAL_RE.exec('https://x.app.link/abc'));
    ok('free domain found', INTERNAL_RE.exec('https://foo.fun/a#b')[1] === 'foo.fun');
    ok('query and hash kept', toMan('Foo.fun', '?x=1', '#z') === 'man://foo.fun/?x=1#z', toMan('Foo.fun', '?x=1', '#z'));
    const a = await open('/a'); ok('page opens', a.title === 'Page A', a.title);
    ok('saved in history', await until(async () => (await api.historyQuery('')).some(h => h.title === 'Page A')));
    zoom(1); zoom(1); const b = await open('/b'); ok('same site keeps zoom', b.zoom === a.zoom && b.zoom !== Z1, b.zoom);
    ok('zoom really applied', Math.abs(b.wv.getZoomFactor() - ZOOMS[b.zoom]) < 0.01, b.wv.getZoomFactor());
    select(a); openFind(); findInput.value = 'hello'; findInput.dispatchEvent(new Event('input'));
    ok('find in page', await until(() => $('#find-count').textContent === '1/3'), $('#find-count').textContent);
    runCmd('view-source'); ok('view source', await until(() => active.url.startsWith('view-source:')));
    const n = tabs.length; runCmd('close-tab'); ok('close tab', tabs.length === n - 1); runCmd('reopen-tab'); ok('reopen tab', tabs.length === n);
    const e = createTab('http://no-such-host.invalid/'); ok('error page', await until(() => e.error && !$('#error').hidden)); ok('no lock on an error page', !$('#lock').classList.contains('secure'));
    navigate(e, 'nosuchthing.zzqq'); ok('error page offers search', await until(() => e.error && e.error.typed === 'nosuchthing.zzqq' && !$('#err-search').hidden, 15000), JSON.stringify(e.error));
    ok('commands work with no tabs', (() => { const s = tabs; tabs = []; try { runCmd('next-tab'); return true; } catch { return false; } finally { tabs = s; } })());` },
  popups: { code: `
    const a = await open('/auto'); await sleep(900); ok('automatic popups blocked', tabs.every(t => t === a || t.isNew), tabs.length);
    const l = await open('/link'), n = tabs.length; await click(l); ok('clicked link opens a tab', await until(() => tabs.length === n + 1 && tabs.some(t => t.title === 'Page B')), await why(l));
    const p = await open('/pop'); await click(p); ok('popup talks to its page', await until(() => p.title === 'GOT hi'), await why(p));` },
  safety: { code: `
    const here = location.href; location.href = B + '/a'; await sleep(700); ok('browser window stays', location.href === here && !!window.mb);
    ok('no popup from own window', !window.open(B + '/a'));
    const f = await open('/a'); let blocked = false; f.wv.addEventListener('did-fail-load', e => { if (!e.isMainFrame && /^man:/.test(e.validatedURL)) blocked = e.errorCode; }); f.wv.loadURL(B + '/frame'); ok('built-in page not framable', await until(() => blocked, 5000), blocked);
    const t = await open('/notif'); ok('notifications need permission', t.title !== 'N granted', t.title);
    const m = createTab('man://browser.domain/%E0%A4%A'); await until(() => m.ready && !m.loading); ok('broken address gives a page', (await m.wv.executeJavaScript('document.body.innerText')).includes('Not found') || m.error, m.title);
    const w = document.createElement('webview'); w.setAttribute('partition', 'persist:evil'); w.src = B + '/a'; let up = false; w.addEventListener('dom-ready', () => { up = true; }); document.body.append(w); await sleep(1200); ok('foreign storage refused', !up); w.remove();
    const c = await open('/a'); c.wv.loadURL('chrome://crash').catch(() => {}); ok('crash page', await until(() => c.error && c.error.crashed && !$('#error').hidden), JSON.stringify(c.error));
    reload(false); ok('reload after crash', await until(() => !c.error && !c.loading && c.title === 'Page A'), JSON.stringify(c.error));` },
  adblock: { code: `
    const a = await open('/ads'); ok('ads blocked', await until(() => a.blocked > 0), a.blocked);
    S.settings.adblockOff = ['127.0.0.1']; api.set('settings', S.settings); await sleep(200); const before = blockedTotal; a.wv.reload(); await sleep(2500);
    ok('blocker off on this site only', a.blocked === 0 && blockedTotal === before, a.blocked);
    S.settings.adblockOff = []; api.set('settings', S.settings); await sleep(200); a.wv.reload(); ok('blocker back on', await until(() => a.blocked > 0), a.blocked);` },
  incognito: { env: { MB_INCOG: '1' }, code: `
    ok('is incognito', INCOG); await open('/a'); await sleep(600);
    ok('nothing in history', (await api.historyQuery('')).length === 0);
    const r = await open('man://manstudio.domain/'); ok('owner key not shared', (await r.wv.executeJavaScript('fetch("/api/owner-key").then(r=>r.json()).then(x=>x.key)')) === null);` },
  pages: { delay: 1500, code: `
    for (const h of ['browser', 'manstudio', 'whatsnew', 'search', 'mail']) { const t = await open('man://' + h + '.domain/'); const s = await t.wv.executeJavaScript('document.body.innerText.length'); ok(h + '.domain opens', s > 30 && !t.error, s); }
    S.settings.lang = 'he'; api.set('settings', S.settings); applyLang(); ok('Hebrew is right-to-left', document.documentElement.dir === 'rtl');
    const L = I18N; ok('every text has Hebrew', Object.keys(L.en).every(k => k in L.he), Object.keys(L.en).filter(k => !(k in L.he)));
    account = { username: 'Tester', role: 'user', address: 'tester@man.mail', recovery: true }; runCmd('account'); ok('delete account offered', $('#panel').innerText.includes(t('deleteAccount')));` },
  save1: { profile: 'save', code: `
    const r = await open('man://manstudio.domain/'); ok('key saved', await until(() => r.wv.executeJavaScript('fetch("/api/owner-key").then(r=>r.json()).then(x=>x.key === ownerKey)')));
    S.settings.adblockOff = ['example.com']; api.set('settings', S.settings);
    createTab(B + '/file.bin'); ok('download finishes', await until(() => [...downloads.values()].some(d => d.state === 'completed'))); await sleep(900);` },
  save2: { profile: 'save', after: 'save1', code: `
    const d = [...downloads.values()][0]; ok('downloads remembered', d && /mbtest/.test(d.name), JSON.stringify(d));
    ok('missing file noticed', (await api.dl('open', d.id, d.path + '.gone')) === 'missing'); ok('settings remembered', (S.settings.adblockOff || [])[0] === 'example.com');
    out.push(['file', d.path]);
    const r = await open('man://manstudio.domain/'); const k = await r.wv.executeJavaScript('ownerKey');
    await r.wv.executeJavaScript('localStorage.clear()'); r.wv.reload(); await sleep(1200);
    ok('key survives clearing data', await until(() => r.wv.executeJavaScript('ownerKey').then(x => x === k)));` },
};

function run(name, base) {
  const sc = SCENARIOS[name], dir = path.join(TMP, sc.profile || name);
  fs.mkdirSync(dir, { recursive: true });
  const code = `(async () => { const B = ${JSON.stringify(base)}; ${LIB} try { ${sc.code} } catch (e) { ok('no exception', false, e && e.stack || e); } await sleep(700); return JSON.stringify(out); })()`;
  return new Promise(res => {
    const p = spawn(process.env.MB_APP || require('electron'), ['--disable-features=CalculateNativeWinOcclusion', ...(process.env.MB_APP ? [] : ['.'])], // MB_APP: test a built .exe instead
      { cwd: ROOT, env: { ...process.env, MB_PROFILE: dir, MB_SHOT: path.join(TMP, name + '.png'), MB_SHOT_DELAY: String(sc.delay || 1500), MB_DUMP: code, ...sc.env } });
    let log = ''; const t0 = Date.now();
    p.stdout.on('data', d => { log += d; }); p.stderr.on('data', d => { log += d; });
    const kill = setTimeout(() => p.kill(), 75000);
    p.on('exit', () => {
      clearTimeout(kill);
      const m = /\[dump\] (.*)/.exec(log); let rows;
      try { rows = JSON.parse(m[1]); } catch { rows = [[false, 'scenario ran', log.slice(-1500)]]; }
      const file = rows.find(r => r[0] === 'file'); if (file && /mbtest[^\\/]*$/.test(file[1])) fs.rmSync(file[1], { force: true }); // our own test download
      rows = rows.filter(r => r[0] !== 'file');
      for (const [g, n, x] of rows) console.log(`${g ? '  ok ' : 'FAIL '} ${name}: ${n}${x ? '  -> ' + x : ''}`);
      console.log(`      ${name} took ${((Date.now() - t0) / 1000).toFixed(1)}s`);
      if (name === 'save2') {
        const raw = fs.readFileSync(path.join(dir, 'browser-data.json'), 'utf8'), enc = !!(JSON.parse(raw).ownerKey || {}).enc;
        console.log(`${enc ? '  ok ' : 'FAIL '} ${name}: key encrypted on disk`); if (!enc) rows.push([false]);
      }
      res(rows.every(r => r[0]));
    });
  });
}
server.listen(0, '127.0.0.1', async () => {
  const base = `http://127.0.0.1:${server.address().port}`;
  const names = Object.keys(SCENARIOS).filter(n => !only.length || only.includes(n));
  // (occlusion off: Windows stops drawing covered windows, and then test clicks hit nothing)
  const chains = names.filter(n => !names.includes(SCENARIOS[n].after)).map(n => [n, ...names.filter(m => SCENARIOS[m].after === n)]);
  const res = await Promise.all(chains.map(async c => { let g = true; for (const n of c) g = (await run(n, base)) && g; return g; }));
  console.log(res.every(Boolean) ? 'ALL PASSED' : 'SOME FAILED', '- screenshots in', TMP);
  process.exit(res.every(Boolean) ? 0 : 1);
});
