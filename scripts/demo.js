// Start HackJury with made-up data in memory. Nothing is saved.
import { createApp, hashPassword } from '../src/app.js';
import { newToken, openDb } from '../src/db.js';

const db = openDb(':memory:');
const port = Number(process.env.PORT ?? 3000);
const event = db.run("INSERT INTO events (slug, name, description, published, adjust) VALUES ('demo', 'Demo Hackathon', '24 hours to build something useful for your city.', 1, 1)").lastInsertRowid;
// A deadline two days away, to show the countdown.
db.run('UPDATE events SET deadline = ?, timezone = ? WHERE id = ?', (Math.floor(Date.now() / 60_000) + 2 * 24 * 60) * 60_000, 'Africa/Tunis', event);
const criteria = [['Innovation', 10, 1], ['Technical work', 10, 2], ['Design', 10, 1], ['Pitch', 20, 1]].map(([name, max, weight]) => ({
  id: db.run('INSERT INTO criteria (event_id, name, max, weight) VALUES (?, ?, ?, ?)', event, name, max, weight).lastInsertRowid, max,
}));
const projects = [
  ['BusWatch', 'Night Owls', 'Live bus arrival times from riders’ phones.', 0.88],
  ['مدرستي', 'فريق الياسمين', 'منصة لتبادل الكتب المدرسية بين التلاميذ.', 0.82],
  ['Récolte', 'Les Oliviers', 'Aide les petites fermes à vendre leurs surplus.', 0.74],
  ['LeakFinder', 'Pipe Dreams', 'Finds water leaks from the sound of pipes.', 0.91],
  ['SafeStreet', 'Four Corners', 'Maps dark streets so the city can fix the lights.', 0.63],
  ['QuietHours', 'Library Card', 'Shows which study rooms are calm right now.', 0.55],
].map(([title, team, description, quality]) => ({
  id: db.run('INSERT INTO projects (event_id, token, title, team, description, repo_url) VALUES (?, ?, ?, ?, ?, ?)', event, newToken(), title, team, description, 'https://example.com').lastInsertRowid, quality,
}));
// The second judge is much stricter, and nobody has scored everything.
const judges = [['Amira', 0.04, [0, 1, 2, 4], [5]], ['Karim', -0.2, [0, 1, 3, 5], []], ['Sofia', 0, [1, 2, 4], []]].map(([name, bias, seen, toScore]) => {
  const token = newToken();
  const id = db.run('INSERT INTO judges (event_id, token, name) VALUES (?, ?, ?)', event, token, name).lastInsertRowid;
  for (const i of [...seen, ...toScore]) db.run('INSERT INTO assignments VALUES (?, ?)', id, projects[i].id);
  for (const i of seen) {
    const scores = Object.fromEntries(criteria.map((c) => [c.id, Math.round(Math.min(1, projects[i].quality + bias) * c.max)]));
    db.run('INSERT INTO ballots (judge_id, project_id, scores) VALUES (?, ?, ?)', id, projects[i].id, JSON.stringify(scores));
  }
  return token;
});

createApp({ db, passwordHash: hashPassword('demo') }).listen(port, '127.0.0.1', () => console.log(`
  Public page   http://localhost:${port}/e/demo
  Projector     http://localhost:${port}/e/demo/present
  Judge link    http://localhost:${port}/j/${judges[0]}
  Organizer     http://localhost:${port}/login   password: demo
`));
