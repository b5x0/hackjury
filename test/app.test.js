import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createApp, csvCell, hashPassword } from '../src/app.js';
import { openDb } from '../src/db.js';
import { allText, LANGS } from '../src/i18n.js';

const db = openDb(':memory:');
const server = createApp({ db, passwordHash: hashPassword('secret') });
let base;
let session = '';

before(async () => {
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${server.address().port}`;
  const res = await post('/login', { password: 'secret' });
  session = res.headers.get('set-cookie').split(';')[0];
});
after(() => { server.close(); server.closeAllConnections(); db.close(); });

const get = (path, { admin, headers } = {}) =>
  fetch(base + path, { redirect: 'manual', headers: { ...(admin && { cookie: session }), ...headers } });
const post = (path, form = {}, { admin, headers } = {}) =>
  fetch(base + path, { method: 'POST', redirect: 'manual', body: new URLSearchParams(form), headers: { ...(admin && { cookie: session }), ...headers } });
const where = (res) => res.headers.get('location');

const project = { title: 'Robo', team: 'Owls', description: 'A robot' };
const open = { submissions_open: '1', judging_open: '1' };

async function makeEvent(name) {
  const res = await post('/admin/events', { name }, { admin: true });
  assert.equal(res.status, 303);
  const id = where(res).split('/').pop();
  return db.get('SELECT * FROM events WHERE id = ?', id);
}
async function submit(event, fields = {}) {
  const res = await post(`/e/${event.slug}/submit`, { ...project, ...fields });
  assert.equal(res.status, 303);
  const token = where(res).match(/^\/p\/([^?]+)/)[1];
  return db.get('SELECT * FROM projects WHERE token = ?', token);
}
async function addJudge(event, name) {
  assert.equal((await post(`/admin/e/${event.id}/judges`, { name }, { admin: true })).status, 303);
  return db.get('SELECT * FROM judges WHERE event_id = ? ORDER BY id DESC', event.id);
}
const criteria = (event) => db.all('SELECT * FROM criteria WHERE event_id = ?', event.id);
const marks = (event, n) => Object.fromEntries(criteria(event).map((c) => [`c${c.id}`, String(n)]));

test('a whole event: submit, judge, publish, export', async () => {
  const event = await makeEvent('Shields Up');
  const good = await submit(event, { title: 'Good one' });
  const weak = await submit(event, { title: 'Weak one' });
  const judge = await addJudge(event, 'Amira');

  assert.match(await (await get(`/j/${judge.token}`)).text(), /0 \/ 2/);
  await post(`/j/${judge.token}/${weak.id}`, marks(event, 3));
  await post(`/j/${judge.token}/${good.id}`, marks(event, 5));
  await post(`/j/${judge.token}/${good.id}`, { ...marks(event, 9), notes: 'secret note' }); // changes their mind
  assert.match(await (await get(`/j/${judge.token}`)).text(), /2 \/ 2/);

  const hidden = await (await get(`/e/${event.slug}`)).text();
  assert.ok(!hidden.includes('Good one'), 'results stay hidden until published');

  await post(`/admin/e/${event.id}/settings`, { name: event.name, published: '1' }, { admin: true });
  const shown = await (await get(`/e/${event.slug}`)).text();
  assert.ok(shown.indexOf('Good one') < shown.indexOf('Weak one'));
  assert.match(shown, /90\.0/);
  assert.ok(!shown.includes('secret note') && !shown.includes('Amira'), 'judges stay private');

  const csv = await get(`/admin/e/${event.id}/scores.csv`, { admin: true });
  assert.match(await csv.text(), /1,"Good one","Owls","",90,90,1,90\r\n2,"Weak one"/);
});

test('organizer pages need a login', async () => {
  const event = await makeEvent('Private');
  for (const path of ['/admin', `/admin/e/${event.id}`, `/admin/e/${event.id}/scores.csv`]) {
    assert.equal(where(await get(path)), '/login', path);
  }
  for (const path of ['settings', 'judges', 'criteria', 'delete']) {
    assert.equal(where(await post(`/admin/e/${event.id}/${path}`, { name: 'x', confirm: 'Private' })), '/login', path);
  }
  assert.ok(db.get('SELECT 1 FROM events WHERE id = ?', event.id));
});

test('closing submissions or judging is enforced by the server', async () => {
  const event = await makeEvent('Closed');
  const p = await submit(event);
  const judge = await addJudge(event, 'Sami');
  await post(`/admin/e/${event.id}/settings`, { name: event.name }, { admin: true });
  assert.equal((await post(`/e/${event.slug}/submit`, project)).status, 403);
  assert.equal((await post(`/p/${p.token}`, { ...project, title: 'Late' })).status, 403);
  assert.equal((await post(`/j/${judge.token}/${p.id}`, marks(event, 5))).status, 403);
  await post(`/admin/e/${event.id}/settings`, { name: event.name, ...open }, { admin: true });
  assert.equal((await post(`/p/${p.token}`, { ...project, title: 'On time' })).status, 303);
});

test('a judge cannot score another event, and a disabled link stops working', async () => {
  const mine = await makeEvent('Mine');
  const other = await makeEvent('Other');
  const foreign = await submit(other);
  const judge = await addJudge(mine, 'Leila');
  assert.equal((await post(`/j/${judge.token}/${foreign.id}`, marks(mine, 5))).status, 404);
  await post(`/admin/e/${mine.id}/judges/${judge.id}/toggle`, {}, { admin: true });
  assert.equal((await get(`/j/${judge.token}`)).status, 404);
});

test('assigned judges see and score only their projects', async () => {
  const event = await makeEvent('Assigned');
  const other = await makeEvent('Elsewhere');
  const [a, b] = [await submit(event, { title: 'Alpha' }), await submit(event, { title: 'Beta' })];
  const [amira, karim] = [await addJudge(event, 'Amira'), await addJudge(event, 'Karim')];
  const foreign = await submit(other);
  const assign = (...pairs) => post(`/admin/e/${event.id}/assign`, pairs.map(([j, p]) => ['a', `${j.id}-${p.id}`]), { admin: true });
  const home = async (judge) => (await get(`/j/${judge.token}`)).text();
  const score = async (judge, p, n) => (await post(`/j/${judge.token}/${p.id}`, marks(event, n))).status;

  assert.equal(await score(amira, b, 4), 303, 'without assignments a judge can score anything');
  assert.equal((await assign([amira, a], [amira, foreign])).status, 303);
  assert.equal(db.get('SELECT count(*) AS n FROM assignments WHERE judge_id = ?', amira.id).n, 1, 'other events are ignored');

  const page = await home(amira);
  assert.ok(page.includes('Alpha') && !page.includes('Beta'));
  assert.match(page, /0 \/ 1/);
  assert.equal((await get(`/j/${amira.token}/${b.id}`)).status, 404);
  assert.equal(await score(amira, b, 9), 404);
  assert.equal(await score(amira, a, 7), 303);
  assert.match(await home(karim), /0 \/ 2/, 'a judge with nothing ticked still sees everything');

  const grid = await (await get(`/admin/e/${event.id}/assign`, { admin: true })).text();
  assert.deepEqual([...grid.matchAll(/value="([\d-]+)"[^>]* checked/g)].map((m) => m[1]), [`${amira.id}-${a.id}`]);
  const csv = await (await get(`/admin/e/${event.id}/scores.csv`, { admin: true })).text();
  assert.match(csv, /"Beta","Owls","",40,40,1/, 'the earlier score still counts');

  await assign();
  assert.match(await home(amira), /2 \/ 2/, 'unticking everything opens all projects again');
});

test('assigning needs a login and cannot touch another event', async () => {
  const [mine, other] = [await makeEvent('Mine too'), await makeEvent('Other too')];
  const p = await submit(other);
  const judge = await addJudge(other, 'Nour');
  const pair = { a: `${judge.id}-${p.id}` };
  assert.equal(where(await get(`/admin/e/${other.id}/assign`)), '/login');
  assert.equal(where(await post(`/admin/e/${other.id}/assign`, pair)), '/login');
  await post(`/admin/e/${mine.id}/assign`, pair, { admin: true });
  assert.equal(db.get('SELECT count(*) AS n FROM assignments WHERE judge_id = ?', judge.id).n, 0);
  await post(`/admin/e/${other.id}/assign`, pair, { admin: true });
  await post(`/admin/e/${mine.id}/assign`, {}, { admin: true });
  assert.equal(db.get('SELECT count(*) AS n FROM assignments WHERE judge_id = ?', judge.id).n, 1);
});

test('bad scores are rejected and nothing is saved', async () => {
  const event = await makeEvent('Scores');
  const p = await submit(event);
  const judge = await addJudge(event, 'Karim');
  for (const bad of ['11', '-1', '5.5', '', 'abc', 'Infinity']) {
    assert.equal((await post(`/j/${judge.token}/${p.id}`, marks(event, bad))).status, 400, bad);
  }
  assert.equal((await post(`/j/${judge.token}/${p.id}`, {})).status, 400);
  assert.equal(db.get('SELECT count(*) AS n FROM ballots WHERE judge_id = ?', judge.id).n, 0);
});

test('criteria lock once scoring starts', async () => {
  const event = await makeEvent('Lock');
  const p = await submit(event);
  const judge = await addJudge(event, 'Nour');
  const add = () => post(`/admin/e/${event.id}/criteria`, { name: 'Impact', max: '20', weight: '2' }, { admin: true });
  assert.equal((await add()).status, 303);
  await post(`/j/${judge.token}/${p.id}`, marks(event, 5));
  assert.equal((await add()).status, 409);
  assert.equal((await post(`/admin/e/${event.id}/criteria/${criteria(event)[0].id}/delete`, {}, { admin: true })).status, 409);
  assert.equal(criteria(event).length, 5);
});

test('text from users is escaped and unsafe links are refused', async () => {
  const event = await makeEvent('<script>alert(1)</script>');
  const page = await (await get(`/e/${event.slug}`)).text();
  assert.ok(!page.includes('<script>alert') && page.includes('&lt;script&gt;alert'));
  const res = await post(`/e/${event.slug}/submit`, { ...project, repo_url: 'javascript:alert(1)' });
  assert.equal(res.status, 400);
  assert.match(await res.text(), /value="Robo"/, 'the form keeps what was typed');
});

test('other websites cannot post forms', async () => {
  const res = await post('/admin/events', { name: 'Forged' }, { admin: true, headers: { origin: 'https://evil.example' } });
  assert.equal(res.status, 403);
  assert.equal(db.get("SELECT count(*) AS n FROM events WHERE name = 'Forged'").n, 0);
});

test('switching language never leaves the site', async () => {
  assert.equal(where(await get('/lang/ar?to=/login')), '/login');
  for (const to of ['//evil.example', 'https://evil.example', '/\\evil.example', 'http://local//evil.example', 'http://']) {
    assert.match(where(await get(`/lang/fr?to=${encodeURIComponent(to)}`)), /^\/(?![/\\])/, to);
  }
  assert.match(await (await get('/', { headers: { 'accept-language': 'ar-TN,ar;q=0.9' } })).text(), /<html lang="ar" dir="rtl">/);
});

test('deleting an event needs its exact name and removes everything', async () => {
  const event = await makeEvent('Gone');
  await submit(event);
  assert.equal((await post(`/admin/e/${event.id}/delete`, { confirm: 'nope' }, { admin: true })).status, 400);
  assert.equal((await post(`/admin/e/${event.id}/delete`, { confirm: 'Gone' }, { admin: true })).status, 303);
  assert.equal(db.get('SELECT count(*) AS n FROM projects WHERE event_id = ?', event.id).n, 0);
});

test('oversized forms are refused', async () => {
  assert.equal((await post('/login', { password: 'x'.repeat(70_000) })).status, 413);
});

test('CSV cells cannot run as spreadsheet formulas', () => {
  assert.equal(csvCell('=1+1'), '"\'=1+1"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell(-5), '-5');
});

test('every text exists in every language', () => {
  for (const [key, list] of Object.entries(allText)) {
    assert.equal(list.length, Object.keys(LANGS).length, key);
    assert.ok(list.every(Boolean), key);
  }
});

test('repeated wrong passwords are slowed down', async () => {
  for (let i = 0; i < 10; i++) assert.equal((await post('/login', { password: 'no' })).status, 401);
  assert.equal((await post('/login', { password: 'secret' })).status, 429);
});
