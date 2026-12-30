import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, test } from 'node:test';
import { createApp, csvCell, hashPassword } from '../src/app.js';
import { openDb } from '../src/db.js';
import { allText, LANGS } from '../src/i18n.js';
import { localInput, zonedTime } from '../src/time.js';

const db = openDb(':memory:');
const server = createApp({ db, passwordHash: hashPassword('secret'), trustProxy: true });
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
  const late = await post(`/e/${event.slug}/submit`, project);
  assert.equal(late.status, 403);
  assert.match(await late.text(), /Submissions are closed/);
  assert.equal((await post(`/p/${p.token}`, { ...project, title: 'Late' })).status, 403);
  assert.equal((await post(`/j/${judge.token}/${p.id}`, marks(event, 5))).status, 403);
  await post(`/admin/e/${event.id}/settings`, { name: event.name, ...open }, { admin: true });
  assert.equal((await post(`/p/${p.token}`, { ...project, title: 'On time' })).status, 303);
});

test('late new submissions and edits keep typed text without saving anything', async () => {
  const event = await makeEvent('Late drafts');
  const existing = await submit(event, { title: 'Original saved title' });
  db.run('UPDATE events SET deadline = ? WHERE id = ?', Date.now() - 1, event.id);
  const typed = {
    title: 'Unsaved title', team: 'Unsaved team', members: 'Unsaved member',
    description: 'Unsaved <script> draft', repo_url: 'https://example.org/code', demo_url: 'https://example.org/demo',
  };
  for (const path of [`/e/${event.slug}/submit`, `/p/${existing.token}`]) {
    const res = await post(path, typed);
    assert.equal(res.status, 403);
    const page = await res.text();
    assert.match(page, /Submissions are closed\./);
    assert.match(page, /name="title"[^>]*value="Unsaved title"[^>]*readonly/);
    assert.match(page, /name="team"[^>]*value="Unsaved team"[^>]*readonly/);
    assert.match(page, /name="members"[^>]*value="Unsaved member"[^>]*readonly/);
    assert.match(page, /name="description"[^>]*readonly[^>]*>Unsaved &lt;script&gt; draft/);
    assert.match(page, /name="repo_url"[^>]*value="https:\/\/example.org\/code"[^>]*readonly/);
    assert.match(page, /name="demo_url"[^>]*value="https:\/\/example.org\/demo"[^>]*readonly/);
    assert.match(page, /<button disabled>/);
  }
  assert.equal(db.get('SELECT count(*) AS n FROM projects WHERE event_id = ?', event.id).n, 1);
  assert.equal(db.get('SELECT title FROM projects WHERE id = ?', existing.id).title, 'Original saved title');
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

test('one or 30 judges can be added with one form', async () => {
  const event = await makeEvent('Bulk judging');
  const path = `/admin/e/${event.id}/judges`;
  const page = await (await get(`/admin/e/${event.id}`, { admin: true })).text();
  assert.match(page, /<textarea name="judge_names"[^>]*><\/textarea>/);
  assert.equal((await post(path, { judge_names: 'Solo' }, { admin: true })).status, 303);
  const names = Array.from({ length: 30 }, (_, i) => `Judge ${i + 1}`);
  const res = await post(path, { judge_names: names.map((name) => `  ${name}  `).join('\r\n\r\n') }, { admin: true });
  assert.equal(res.status, 303);
  const judges = db.all('SELECT name, token FROM judges WHERE event_id = ? ORDER BY id', event.id);
  assert.deepEqual(judges.map((judge) => judge.name), ['Solo', ...names]);
  assert.equal(new Set(judges.map((judge) => judge.token)).size, 31);
});

test('invalid bulk judge names add nothing and preserve the typed text', async () => {
  const event = await makeEvent('Judge form errors');
  const path = `/admin/e/${event.id}/judges`;
  await addJudge(event, 'Existing');
  const tooLong = 'x'.repeat(101);
  const typed = `Valid judge\n${tooLong}\n<Another judge>`;
  const res = await post(path, { judge_names: typed }, { admin: true });
  assert.equal(res.status, 400);
  const page = await res.text();
  assert.match(page, /<textarea name="judge_names" aria-invalid="true"[^>]*>/);
  assert.ok(page.includes(`Valid judge\n${tooLong}\n&lt;Another judge&gt;</textarea>`));
  assert.match(page, /name="name" value="Judge form errors"/, 'other settings stay intact');
  assert.deepEqual(db.all('SELECT name FROM judges WHERE event_id = ?', event.id).map((j) => j.name), ['Existing']);
  assert.equal((await post(path, { judge_names: ' \r\n ' }, { admin: true })).status, 400);
  assert.equal(db.get('SELECT count(*) AS n FROM judges WHERE event_id = ?', event.id).n, 1);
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

test('assignment grid counts enabled judges who can score each project', async () => {
  const event = await makeEvent('Assignment coverage');
  const [a, b] = [await submit(event, { title: 'Coverage Alpha' }), await submit(event, { title: 'Coverage Beta' })];
  const specific = await addJudge(event, 'Specific');
  await addJudge(event, 'All');
  const disabledSpecific = await addJudge(event, 'Disabled specific');
  const disabledAll = await addJudge(event, 'Disabled all');
  await post(`/admin/e/${event.id}/assign`, [['a', `${specific.id}-${a.id}`], ['a', `${disabledSpecific.id}-${b.id}`]], { admin: true });
  for (const j of [disabledSpecific, disabledAll]) {
    await post(`/admin/e/${event.id}/judges/${j.id}/toggle`, {}, { admin: true });
  }
  const grid = await (await get(`/admin/e/${event.id}/assign`, { admin: true })).text();
  assert.match(grid, /<th scope="col">Assigned judges<\/th>/);
  assert.match(grid, /<bdi>Coverage Alpha<\/bdi><\/th>[^\n]*<td>2<\/td><\/tr>/);
  assert.match(grid, /<bdi>Coverage Beta<\/bdi><\/th>[^\n]*<td>1<\/td><\/tr>/);
  await post(`/admin/e/${event.id}/assign`, {}, { admin: true });
  const cleared = await (await get(`/admin/e/${event.id}/assign`, { admin: true })).text();
  assert.match(cleared, /<bdi>Coverage Beta<\/bdi><\/th>[^\n]*<td>2<\/td><\/tr>/);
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

test('after a form error the language links still open a page', async () => {
  const event = await makeEvent('Errors');
  const root = `/admin/e/${event.id}`;
  for (const [path, form] of [['/admin/events', { name: ' ' }], [`${root}/settings`, { name: ' ' }], [`${root}/delete`, { confirm: 'no' }]]) {
    const res = await post(path, form, { admin: true });
    assert.equal(res.status, 400, path);
    const to = decodeURIComponent((await res.text()).match(/\/lang\/fr\?to=([^"]+)/)[1]);
    assert.equal((await get(to, { admin: true })).status, 200, path);
  }
});

test('a form error names the field and keeps what was typed', async () => {
  const event = await makeEvent('Typed');
  const home = await (await post('/admin/events', { name: ' ', description: 'long text' }, { admin: true })).text();
  assert.match(home, /name="name" aria-invalid="true" aria-describedby="problem"/);
  assert.match(home, /id="problem"/);
  assert.ok(home.includes('long text'));
  const settings = await (await post(`/admin/e/${event.id}/settings`, { name: ' ', description: 'new words', published: '1' }, { admin: true })).text();
  assert.ok(settings.includes('new words'));
  assert.match(settings, /name="published" value="1" checked/);
  assert.ok(!/name="judging_open" value="1" checked/.test(settings));
  assert.equal(db.get('SELECT published FROM events WHERE id = ?', event.id).published, 0);

  const p = await submit(event);
  const judge = await addJudge(event, 'Sami');
  const page = await (await post(`/j/${judge.token}/${p.id}`, { ...marks(event, 5), [`c${criteria(event)[1].id}`]: '' })).text();
  assert.match(page, /Technical work<\/p>/, 'says which criterion');
  assert.equal(page.match(/aria-invalid/g).length, 1);
});

test('a BASE_URL that would break links is refused at startup', () => {
  for (const baseUrl of ['jury.example.org', 'localhost:3000', 'https://example.org/jury', 'ftp://example.org']) {
    assert.throws(() => createApp({ db, passwordHash: '', baseUrl }), /BASE_URL/, baseUrl);
  }
  createApp({ db, passwordHash: '', baseUrl: 'https://jury.example.org/' });
});

test('QR codes are for organizers and skip disabled judges', async () => {
  const event = await makeEvent('Codes');
  const [amira, karim] = [await addJudge(event, 'Amira'), await addJudge(event, 'Karim')];
  await post(`/admin/e/${event.id}/judges/${karim.id}/toggle`, {}, { admin: true });
  assert.equal(where(await get(`/admin/e/${event.id}/links`)), '/login');
  const page = await (await get(`/admin/e/${event.id}/links`, { admin: true })).text();
  assert.ok(page.includes(`/j/${amira.token}`) && !page.includes(karim.token));
  assert.equal(page.match(/<svg/g).length, 1);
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

const saveSettings = (event, fields) => post(`/admin/e/${event.id}/settings`, { name: event.name, ...open, ...fields }, { admin: true });
const reload = (event) => db.get('SELECT * FROM events WHERE id = ?', event.id);

test('the deadline is enforced by the server on both sides', async () => {
  const event = await makeEvent('Deadline');
  assert.equal((await saveSettings(event, { deadline: '2999-06-01T18:00', timezone: 'Africa/Tunis' })).status, 303);
  assert.equal(reload(event).deadline, Date.UTC(2999, 5, 1, 17));
  const p = await submit(event);
  assert.equal((await post(`/p/${p.token}`, { ...project, title: 'On time' })).status, 303);
  const before = await (await get(`/e/${event.slug}`)).text();
  assert.match(before, /18:00 GMT\+1.*\(Africa\/Tunis\)/);
  assert.match(before, /data-countdown="\d+"/);
  assert.ok(before.includes(`/e/${event.slug}/submit`));

  assert.equal((await saveSettings(event, { deadline: '2000-01-01T00:00', timezone: 'UTC' })).status, 303);
  for (const res of [await post(`/e/${event.slug}/submit`, project), await post(`/p/${p.token}`, { ...project, title: 'Late' })]) {
    assert.equal(res.status, 403);
    assert.match(await res.text(), /Submissions are closed\./);
  }
  assert.equal(db.get('SELECT title FROM projects WHERE id = ?', p.id).title, 'On time');
  for (const path of [`/e/${event.slug}/submit`, `/p/${p.token}`]) {
    const page = await (await get(path)).text();
    assert.match(page, /name="title"[^>]*readonly/, path);
    assert.match(page, /<button disabled>/, path);
    assert.ok(page.includes('Submissions are closed.') && !page.includes('data-countdown'), path);
  }
  assert.ok(!(await (await get(`/e/${event.slug}`)).text()).includes(`/e/${event.slug}/submit`));

  // Just passed.
  db.run('UPDATE events SET deadline = ? WHERE id = ?', Date.now() - 1, event.id);
  assert.equal((await post(`/e/${event.slug}/submit`, project)).status, 403);

  // The switch still closes at once, whatever the deadline says.
  await saveSettings(event, { submissions_open: '0', deadline: '2999-01-01T00:00' });
  assert.equal((await post(`/e/${event.slug}/submit`, project)).status, 403);

  // An empty deadline means none.
  await saveSettings(event, { deadline: '' });
  assert.equal(reload(event).deadline, null);
  assert.equal((await post(`/e/${event.slug}/submit`, project)).status, 303);
});

test('a bad deadline or time zone is refused, named, and kept in the form', async () => {
  const event = await makeEvent('Bad dates');
  await saveSettings(event, { deadline: '2999-06-01T18:00', timezone: 'Europe/Paris' });
  const saved = reload(event);
  const bad = [{ deadline: 'tomorrow' }, { deadline: '2027-02-30T10:00' }, { deadline: '2027-13-01T10:00' }, { deadline: '2027-01-01T24:00' },
    { deadline: '2027-01-01' }, { deadline: '0099-01-01T10:00' }, { timezone: 'Mars/Olympus' }, { deadline: '', timezone: '<script>' }];
  for (const fields of bad) {
    const res = await saveSettings(event, { name: 'Changed', deadline: '2998-01-01T10:00', timezone: 'Asia/Tokyo', ...fields });
    assert.equal(res.status, 400, JSON.stringify(fields));
    const page = await res.text();
    assert.match(page, new RegExp(`name="${fields.timezone ? 'timezone' : 'deadline'}" aria-invalid="true"`), JSON.stringify(fields));
    if (fields.timezone) assert.match(page, /name="deadline"[^>]*value="(2998-01-01T10:00)?"/);
    else assert.ok(page.includes(`value="${fields.deadline}"`) && page.includes('<option selected>Asia/Tokyo</option>'));
    assert.ok(!page.includes('<script>'), 'typed text is escaped');
  }
  assert.deepEqual(reload(event), saved);
});

test('wall clock times follow the chosen zone, including clock changes', () => {
  const at = (local, zone) => new Date(zonedTime(local, zone)).toISOString();
  assert.equal(at('2027-01-15T12:00', 'UTC'), '2027-01-15T12:00:00.000Z');
  assert.equal(at('2027-01-15T12:00', 'Asia/Kolkata'), '2027-01-15T06:30:00.000Z');
  assert.equal(at('2027-01-15T12:00', 'America/New_York'), '2027-01-15T17:00:00.000Z');
  assert.equal(at('2027-07-15T12:00', 'America/New_York'), '2027-07-15T16:00:00.000Z');
  // 02:30 does not exist on this night: it becomes 03:30.
  assert.equal(at('2027-03-14T02:30', 'America/New_York'), '2027-03-14T07:30:00.000Z');
  assert.equal(localInput(zonedTime('2027-03-14T02:30', 'America/New_York'), 'America/New_York'), '2027-03-14T03:30');
  assert.equal(at('2027-03-28T02:30', 'Europe/Paris'), '2027-03-28T01:30:00.000Z');
  // 01:30 happens twice on this night: the first one counts.
  assert.equal(at('2027-11-07T01:30', 'America/New_York'), '2027-11-07T05:30:00.000Z');
  assert.equal(at('2027-10-31T02:30', 'Europe/Paris'), '2027-10-31T00:30:00.000Z');
});

test('the settings form shows the saved time in its zone, and pages use their language', async () => {
  const event = await makeEvent('Zones');
  await saveSettings(event, { deadline: '2999-12-31T23:30', timezone: 'Asia/Tokyo' });
  const form = await (await get(`/admin/e/${event.id}`, { admin: true })).text();
  assert.match(form, /name="deadline" value="2999-12-31T23:30"/);
  assert.match(form, /<option selected>Asia\/Tokyo<\/option>/);
  for (const [lang, month] of [['en', 'December'], ['fr', 'décembre'], ['ar', 'ديسمبر']]) {
    const page = await (await get(`/e/${event.slug}`, { headers: { cookie: `lang=${lang}` } })).text();
    assert.ok(page.includes(month) && page.includes('(Asia/Tokyo)') && page.includes('23:30'), lang);
  }
});

test('the presenter view never shows unpublished results', async () => {
  const event = await makeEvent('Ceremony');
  const judge = await addJudge(event, 'Hidden Judge');
  for (let i = 1; i <= 12; i++) {
    const p = await submit(event, { title: `Entry ${String(i).padStart(2, '0')}` });
    if (i <= 11) await post(`/j/${judge.token}/${p.id}`, marks(event, i === 11 ? 0 : 11 - i));
  }
  const view = async (options) => (await get(`/e/${event.slug}/present`, options)).text();
  for (const options of [{}, { admin: true }]) {
    const hidden = await view(options);
    assert.ok(!hidden.includes('Entry') && !hidden.includes('Owls'));
    assert.match(hidden, /data-live.*not public yet/s);
  }
  await saveSettings(event, { published: '1' });
  const shown = await view();
  assert.equal(shown.match(/<li /g).length, 10);
  assert.ok(shown.indexOf('Entry 01') < shown.indexOf('Entry 02'));
  assert.ok(!shown.includes('Entry 11') && !shown.includes('Entry 12'), 'only the top ten scored projects');
  assert.ok(!shown.includes('<nav') && !shown.includes('<header') && !shown.includes('Hidden Judge'));
  await saveSettings(event, {});
  assert.ok(!(await view()).includes('Entry'), 'unpublishing hides them again');
  assert.equal((await get('/e/nope/present')).status, 404);
  assert.ok((await (await get(`/admin/e/${event.id}`, { admin: true })).text()).includes(`href="/e/${event.slug}/present"`));
});

test('a database from 0.2 is upgraded in place', () => {
  const dir = mkdtempSync(join(tmpdir(), 'hackjury-'));
  try {
    const path = join(dir, 'old.db');
    const old = new DatabaseSync(path);
    old.exec(`CREATE TABLE events (id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '', submissions_open INTEGER NOT NULL DEFAULT 1, judging_open INTEGER NOT NULL DEFAULT 1,
      published INTEGER NOT NULL DEFAULT 0, adjust INTEGER NOT NULL DEFAULT 0);
      INSERT INTO events (slug, name, published) VALUES ('kept', 'Kept', 1);`);
    old.close();
    for (let start = 0; start < 2; start++) {
      const upgraded = openDb(path);
      const event = upgraded.get("SELECT * FROM events WHERE slug = 'kept'");
      assert.deepEqual([event.name, event.published, event.deadline, event.timezone], ['Kept', 1, null, 'UTC']);
      upgraded.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('CSV cells cannot run as spreadsheet formulas', () => {
  assert.equal(csvCell('=1+1'), '"\'=1+1"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell('a;=1+1'), '"a;\'=1+1"', 'Excel splits on ; in some locales');
  assert.equal(csvCell('well-made; a+b'), '"well-made; a+b"');
  assert.equal(csvCell(-5), '-5');
});

test('every text exists in every language', () => {
  for (const [key, list] of Object.entries(allText)) {
    assert.equal(list.length, Object.keys(LANGS).length, key);
    assert.ok(list.every(Boolean), key);
  }
});

test('repeated wrong passwords are slowed down, only for that visitor', async () => {
  const from = (ip) => ({ headers: { 'x-forwarded-for': `1.2.3.4, ${ip}` } });
  for (let i = 0; i < 10; i++) assert.equal((await post('/login', { password: 'no' }, from('9.9.9.9'))).status, 401);
  assert.equal((await post('/login', { password: 'secret' }, from('9.9.9.9'))).status, 429);
  assert.equal((await post('/login', { password: 'secret' }, from('8.8.8.8'))).status, 303, 'others can still sign in');
});

test('a script cannot flood an event with projects', async () => {
  const event = await makeEvent('Flood');
  const headers = { 'x-forwarded-for': '7.7.7.7' };
  const codes = [];
  for (let i = 0; i < 201; i++) codes.push((await post(`/e/${event.slug}/submit`, project, { headers })).status);
  assert.equal(codes.filter((code) => code === 303).length, 200);
  assert.equal(codes.at(-1), 429);
  await submit(event);
});

test('HTTPS behind a proxy gets secure cookies and links', async () => {
  const event = await makeEvent('Secure');
  await addJudge(event, 'Amira');
  const headers = { 'x-forwarded-proto': 'https', cookie: session };
  const res = await get(`/admin/e/${event.id}`, { headers });
  assert.ok(res.headers.get('strict-transport-security'));
  assert.match(await res.text(), /href="https:[^"]+" data-copy/);
  assert.match((await get('/lang/fr', { headers })).headers.get('set-cookie'), /; Secure/);
});

