'use strict';
/* node tests/server.js: runs the server on this computer with an empty throw-away database and tests it. Never touches the real one. */
const { spawn, execFileSync } = require('child_process'), path = require('path'), fs = require('fs'), os = require('os');
const dir = path.join(__dirname, '..', 'server'), W = path.join(dir, 'node_modules', 'wrangler', 'bin', 'wrangler.js'), data = fs.mkdtempSync(path.join(os.tmpdir(), 'mb-srv-')), PORT = 8799;
const opt = { cwd: dir, env: { ...process.env, CI: '1', WRANGLER_HIDE_BANNER: 'true', WRANGLER_SEND_METRICS: 'false' } };
execFileSync(process.execPath, [W, 'd1', 'execute', 'manstudio-domains', '--local', '--persist-to', data, '--file', 'schema.sql'], { ...opt, stdio: 'pipe' });
const p = spawn(process.execPath, [W, 'dev', '--local', '--port', String(PORT), '--persist-to', data], { ...opt, stdio: ['pipe', 'pipe', 'pipe'] });
let log = ''; p.stdout.on('data', d => { log += d; }); p.stderr.on('data', d => { log += d; });
const B = `http://127.0.0.1:${PORT}`, sleep = ms => new Promise(r => setTimeout(r, ms));
const rpc = (f, b = {}) => fetch(`${B}/rpc/${f}`, { method: 'POST', body: JSON.stringify(b) }).then(r => r.json());
let bad = 0; const ok = (n, v, x) => { if (!v) bad++; console.log(`${v ? '  ok ' : 'FAIL '} server: ${n}${v ? '' : '  -> ' + JSON.stringify(x)}`); };
(async () => {
  for (let i = 0; i < 150; i++) { try { if ((await fetch(B)).ok) break; } catch { /* starting */ } await sleep(200); }
  const key = 'k'.repeat(40), pw = 'test-only-' + Math.random().toString(36).slice(2);
  const a = await rpc('acct_signup', { username: 'Alice', password: pw }), b = await rpc('acct_signup', { username: 'Bob', password: pw });
  ok('sign up', a.ok && b.ok, a);
  ok('mail arrives', (await rpc('mail_send', { token: a.token, to: 'bob@man.mail', subject: 'hey', body: 'hi' })).ok && (await rpc('mail_send', { token: b.token, to: 'alice@man.mail', subject: 'yo', body: 'yo' })).ok);
  ok('delete needs the password', (await rpc('acct_delete', { token: a.token, password: 'wrong-one' })).error === 'wrong');
  const d = await rpc('acct_delete', { token: a.token, password: pw }); ok('account deleted', d.ok, d);
  ok('signed out after deleting', (await rpc('acct_me', { token: a.token })).error === 'signed_out');
  ok('other person keeps the message', (await rpc('mail_inbox', { token: b.token })).mails.some(m => m.subject === 'hey'));
  const a2 = await rpc('acct_signup', { username: 'Alice', password: pw }), box = await rpc('mail_inbox', { token: a2.token });
  ok('new owner of the name sees no old mail', a2.ok && box.mails.length === 1 && box.mails[0].from === null, box);
  ok('new owner sees no old sent mail', (await rpc('mail_inbox', { token: a2.token, box: 'sent' })).mails.length === 0);
  const dev = await rpc('acct_signup', { username: 'Man Studio', password: pw }); ok('dev account protected', (await rpc('acct_delete', { token: dev.token, password: pw })).error === 'dev');
  ok('site created', await rpc('mb_site_register', { p_domain: 'test.fun', p_token: key, p_title: 'T', p_html: '<p>zebra</p>' }) === 'ok');
  ok('site found in search', (await fetch(`${B}/search?q=zebra`).then(r => r.json())).length === 1);
  const big = 'x'.repeat(2.2e6), put = await fetch(`${B}/site/test.fun/big`, { method: 'PUT', headers: { 'X-Owner-Key': key }, body: big }).then(r => r.json());
  ok('big page saved and read back', put.ok && (await fetch(`${B}/site/test.fun/big`).then(r => r.text())) === big, put);
  ok('stranger cannot publish', (await fetch(`${B}/site/test.fun`, { method: 'PUT', headers: { 'X-Owner-Key': 'z'.repeat(40) }, body: 'no' })).status === 403);
  ok('inner functions are closed', (await fetch(`${B}/rpc/constructor`, { method: 'POST', body: '{}' })).status === 404);
  const r = []; for (let i = 0; i < 40; i++) r.push(await rpc('acct_reset', { username: 'nobody', code: 'x', password: pw })); // 40: enough even if a new minute starts in the middle
  ok('too many tries slowed down', r[0].error === 'wrong_code' && r.some(x => x.error === 'slow_down'), [r.map(x => x.error).join(), log.slice(-1200)]);
})().catch(e => { bad++; console.log('FAIL ', e, log.slice(-1500)); }).finally(() => {
  try { if (process.platform === 'win32') execFileSync('taskkill', ['/pid', String(p.pid), '/t', '/f'], { stdio: 'ignore' }); else p.kill(); } catch { /* gone */ }
  console.log(bad ? 'SERVER: SOME FAILED' : 'SERVER: ALL PASSED'); process.exit(bad ? 1 : 0);
});
