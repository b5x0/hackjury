import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const dir = mkdtempSync(join(tmpdir(), 'hackjury-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const entry = fileURLToPath(new URL('../src/server.js', import.meta.url));

/** Run the real server while `fn` runs. Returns what `fn` returns. */
async function withServer(env, fn) {
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', entry], {
    env: { PATH: process.env.PATH, PORT: '0', DATA_DIR: dir, ...env }, stdio: ['ignore', 'pipe', 'inherit'],
  });
  let out = '';
  try {
    await new Promise((ready, reject) => {
      child.stdout.on('data', (chunk) => { out += chunk; if (/running on/.test(out)) ready(); });
      child.on('exit', () => reject(new Error(`server stopped: ${out}`)));
    });
    return await fn(out.match(/http:\/\/localhost:\d+/)[0], out);
  } finally {
    child.removeAllListeners('exit');
    if (child.exitCode === null) { child.kill(); await new Promise((done) => child.once('exit', done)); }
  }
}
const login = (base, password) => fetch(`${base}/login`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ password }) });
const admin = async (base, cookie) => (await fetch(`${base}/admin`, { redirect: 'manual', headers: { cookie } })).status;

test('a new ADMIN_PASSWORD replaces the old one for good and signs everyone out', async () => {
  const [first, cookie] = await withServer({}, async (base, out) => {
    const password = out.match(/password: (\S+)/)[1];
    const res = await login(base, password);
    assert.equal(res.status, 303);
    return [password, res.headers.get('set-cookie').split(';')[0]];
  });
  if (process.platform !== 'win32') assert.equal(statSync(join(dir, 'hackjury.db')).mode & 0o077, 0, 'other users cannot read the database');
  await withServer({}, async (base, out) => {
    assert.ok(!out.includes('password:'), 'the password is shown only once');
    assert.equal(await admin(base, cookie), 200, 'a restart keeps people signed in');
  });
  const next = await withServer({ ADMIN_PASSWORD: 'a-new-one' }, async (base) => {
    assert.equal(await admin(base, cookie), 303);
    return (await login(base, 'a-new-one')).headers.get('set-cookie').split(';')[0];
  });
  await withServer({ ADMIN_PASSWORD: 'a-new-one' }, async (base) => assert.equal(await admin(base, next), 200));
  await withServer({}, async (base) => {
    assert.equal((await login(base, first)).status, 401);
    assert.equal((await login(base, 'a-new-one')).status, 303);
  });
});
