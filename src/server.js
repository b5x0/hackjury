#!/usr/bin/env node
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { checkPassword, createApp, hashPassword } from './app.js';
import { newToken, openDb } from './db.js';

const { PORT = '', DATA_DIR = './data', BASE_URL = '', ADMIN_PASSWORD = '', TRUST_PROXY = '' } = process.env;

const port = Number(PORT || 3000);
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error('PORT must be a number from 0 to 65535');
  process.exit(1);
}
// The database holds private links, so keep it from other users of this computer.
process.umask(0o077);
mkdirSync(DATA_DIR, { recursive: true });
const db = openDb(join(DATA_DIR, 'hackjury.db'));

let passwordHash = db.get("SELECT value FROM settings WHERE key = 'password'")?.value;
const setPassword = (password) => {
  passwordHash = hashPassword(password);
  db.run("INSERT OR REPLACE INTO settings VALUES ('password', ?)", passwordHash);
  db.run('DELETE FROM sessions'); // a new password signs everyone out
};
if (ADMIN_PASSWORD) {
  if (!passwordHash || !checkPassword(ADMIN_PASSWORD, passwordHash)) setPassword(ADMIN_PASSWORD);
} else if (!passwordHash) {
  const password = newToken().slice(0, 16);
  setPassword(password);
  console.log(`\n  Organizer password: ${password}\n  Save it now. It is shown only once.\n`);
}

const server = createApp({ db, passwordHash, baseUrl: BASE_URL, trustProxy: TRUST_PROXY === '1' });
server.listen(port, () => console.log(`HackJury is running on ${BASE_URL || `http://localhost:${server.address().port}`}`));

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => { db.close(); process.exit(0); });
    server.closeAllConnections();
  });
}
