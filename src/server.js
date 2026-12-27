#!/usr/bin/env node
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createApp, hashPassword } from './app.js';
import { newToken, openDb } from './db.js';

const { PORT = '3000', DATA_DIR = './data', BASE_URL = '', ADMIN_PASSWORD = '' } = process.env;

mkdirSync(DATA_DIR, { recursive: true });
const db = openDb(join(DATA_DIR, 'hackjury.db'));

let passwordHash;
if (ADMIN_PASSWORD) {
  passwordHash = hashPassword(ADMIN_PASSWORD);
} else {
  passwordHash = db.get("SELECT value FROM settings WHERE key = 'password'")?.value;
  if (!passwordHash) {
    const password = newToken().slice(0, 16);
    passwordHash = hashPassword(password);
    db.run("INSERT INTO settings VALUES ('password', ?)", passwordHash);
    console.log(`\n  Organizer password: ${password}\n  Save it now. It is shown only once.\n`);
  }
}

const server = createApp({ db, passwordHash, baseUrl: BASE_URL });
server.listen(Number(PORT), () => console.log(`HackJury is running on ${BASE_URL || `http://localhost:${PORT}`}`));

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => { db.close(); process.exit(0); });
    server.closeAllConnections();
  });
}
