import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { newToken } from './db.js';
import { pickLang, LANGS, translator } from './i18n.js';
import { qrPath } from './qr.js';
import { ballotScore, rank } from './scoring.js';
import { cleanZone, submissionsOpen, zonedTime } from './time.js';
import * as view from './views.js';

const SESSION_DAYS = 7;
const BODY_LIMIT = 64 * 1024;
const ADMIN_BODY_LIMIT = 2 * 1024 * 1024; // a big assignment grid is one large form
const MAX_PROJECTS = 2000;
const asset = (name, type) => ({ type, body: readFileSync(new URL(`../public/${name}`, import.meta.url)) });
const ASSETS = {
  '/style.css': asset('style.css', 'text/css; charset=utf-8'),
  '/app.js': asset('app.js', 'text/javascript; charset=utf-8'),
};

class HttpError extends Error {
  constructor(status, key) { super(`HTTP ${status}`); this.status = status; this.key = key; }
}
/** Bad form input. `label` is the text key of the field that is wrong, or { text } for one the organizer named. */
class InvalidField extends Error {
  constructor(input, label) { super(input); this.input = input; this.label = label; }
}

export function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  return `${salt}:${scryptSync(password, salt, 32).toString('hex')}`;
}
export function checkPassword(password, stored) {
  return timingSafeEqual(Buffer.from(hashPassword(password, stored.split(':')[0])), Buffer.from(stored));
}

const cleanText = (form, name, label, max, required = true) => {
  const value = (form.get(name) ?? '').replaceAll('\r\n', '\n').trim();
  if ((required && !value) || value.length > max) throw new InvalidField(name, label);
  return value;
};
const cleanUrl = (form, name, label) => {
  const value = cleanText(form, name, label, 500, false);
  // Only web links: a javascript: link here would run in a judge's browser.
  if (value && (!URL.canParse(value) || !['http:', 'https:'].includes(new URL(value).protocol))) throw new InvalidField(name, label);
  return value;
};
const cleanNumber = (form, name, label, min, max, whole = false) => {
  const raw = form.get(name)?.trim();
  const value = raw ? Number(raw) : NaN;
  if (!(value >= min && value <= max) || (whole && !Number.isInteger(value))) throw new InvalidField(name, label);
  return value;
};
/** Returns [deadline, zone]. An empty deadline means there is none. */
const cleanDeadline = (form) => {
  const zone = cleanZone(form.get('timezone') || 'UTC');
  if (!zone) throw new InvalidField('timezone', 'timeZone');
  const local = form.get('deadline')?.trim();
  const deadline = local ? zonedTime(local, zone) : null;
  if (local && deadline === null) throw new InvalidField('deadline', 'deadline');
  return [deadline, zone];
};
// Also accept the field name used by previously rendered single-judge forms.
const judgeNamesFrom = (form) => form.get('judge_names') ?? form.get('name') ?? '';
const cleanProject = (form) => [
  cleanText(form, 'title', 'title', 100), cleanText(form, 'team', 'team', 100),
  cleanText(form, 'members', 'members', 300, false), cleanText(form, 'description', 'what', 3000),
  cleanUrl(form, 'repo_url', 'repo'), cleanUrl(form, 'demo_url', 'demo'),
];

/** Allow each client `limit` hits per window. */
function throttle(limit, windowMs) {
  const hits = new Map();
  const recent = (client) => (hits.get(client) ?? []).filter((at) => at > Date.now() - windowMs);
  return {
    full: (client) => recent(client).length >= limit,
    hit(client) {
      if (hits.size > 5000) for (const key of hits.keys()) if (!recent(key).length) hits.delete(key);
      hits.set(client, [...recent(client), Date.now()]);
    },
  };
}

/**
 * Quote for CSV, and stop spreadsheets from running text as a formula.
 * Excel splits on ; in French and other locales, so guard the text after each one too.
 */
export function csvCell(value) {
  if (typeof value === 'number') return String(value);
  const text = String(value ?? '');
  return `"${text.replace(/(^|[;\n])(\s*[=+\-@\t\r])/g, "$1'$2").replaceAll('"', '""')}"`;
}

function slugify(name) {
  const base = name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '') || 'event';
  return `${base}-${randomBytes(3).toString('hex')}`;
}

/**
 * `trustProxy` reads the client address and scheme from X-Forwarded-*. Only turn it on
 * behind a proxy, because anyone can send those headers.
 * @param {{db: ReturnType<import('./db.js').openDb>, passwordHash: string, baseUrl?: string, trustProxy?: boolean}} options
 */
export function createApp({ db, passwordHash, baseUrl = '', trustProxy = false }) {
  if (baseUrl) {
    const url = URL.canParse(baseUrl) ? new URL(baseUrl) : null;
    if (!['http:', 'https:'].includes(url?.protocol) || url.pathname !== '/') throw new Error('BASE_URL must look like https://jury.example.org');
    baseUrl = url.origin;
  }
  const failedLogins = throttle(10, 60_000);
  // Loose on purpose: a whole venue often shares one address.
  const submissions = throttle(200, 600_000);

  const eventById = (id) => db.get('SELECT * FROM events WHERE id = ?', id) ?? fail(404);
  const eventBySlug = (slug) => db.get('SELECT * FROM events WHERE slug = ?', slug) ?? fail(404);
  const criteriaOf = (event) => db.all('SELECT * FROM criteria WHERE event_id = ? ORDER BY id', event.id);
  const ballotsOf = (event) => db.all(
    `SELECT b.*, j.name AS judge FROM ballots b JOIN judges j ON j.id = b.judge_id WHERE j.event_id = ? ORDER BY j.id`, event.id,
  ).map((b) => ({ ...b, judgeId: b.judge_id, projectId: b.project_id, values: JSON.parse(b.scores) }));
  const judgeByToken = (token) => db.get('SELECT * FROM judges WHERE token = ? AND disabled = 0', token) ?? fail(404);

  /** The projects a judge should score: the assigned ones, or all of them if none are assigned. */
  const projectsFor = (judge) => db.all(
    `SELECT p.*, EXISTS (SELECT 1 FROM ballots WHERE project_id = p.id AND judge_id = j.id) AS scored
     FROM judges j JOIN projects p ON p.event_id = j.event_id
     WHERE j.id = ? AND (NOT EXISTS (SELECT 1 FROM assignments WHERE judge_id = j.id)
       OR EXISTS (SELECT 1 FROM assignments WHERE judge_id = j.id AND project_id = p.id))
     ORDER BY p.id`, judge.id);

  function results(event) {
    const criteria = criteriaOf(event);
    const ballots = ballotsOf(event);
    const projects = db.all('SELECT * FROM projects WHERE event_id = ? ORDER BY id', event.id);
    return { criteria, ballots, rows: rank({ projects, criteria, ballots, adjust: Boolean(event.adjust) }) };
  }

  function showAdminEvent(c, event, error, { settings, judgeNames } = {}) {
    const { criteria, ballots, rows } = results(event);
    const judges = db.all('SELECT * FROM judges WHERE event_id = ? ORDER BY id', event.id).map((j) => {
      const list = projectsFor(j);
      return { ...j, total: list.length, count: list.filter((p) => p.scored).length };
    });
    return c.show(event.name, view.adminEvent({
      t: c.t, event, criteria, judges, rows, error, settings, judgeNames,
      ballots: ballots.map((b) => ({ ...b, score: ballotScore(criteria, b.values) })),
      locked: ballots.length > 0, saved: c.saved, baseUrl: baseUrl || c.origin,
    }), error ? 400 : 200);
  }

  /** Run an organizer change, then return to the event page. */
  const change = (fn, typed = () => undefined) => (c, id, childId) => {
    const event = eventById(id);
    try {
      fn(c, event, childId);
    } catch (error) {
      if (error instanceof InvalidField) return showAdminEvent(c, event, c.problem(error), typed(c));
      throw error;
    }
    return c.redirect(`/admin/e/${id}?saved=1`);
  };
  const assertUnlocked = (event) => { if (ballotsOf(event).length) fail(409); };

  // [method, path pattern, handler, organizer only]
  const routes = [
    ['GET', '/', (c) => c.show(c.t('events'), view.home({ t: c.t, events: db.all('SELECT * FROM events ORDER BY id DESC') }))],
    ['GET', '/healthz', (c) => c.send(200, 'text/plain', 'ok')],
    ['GET', '/lang/:', (c, lang) => {
      if (!Object.hasOwn(LANGS, lang)) fail(404);
      c.cookie('lang', lang, 365);
      // Resolve against a dummy host and keep only the path, so this can never leave the site.
      const wanted = c.query.get('to') ?? '/';
      const to = URL.canParse(wanted, 'http://local') ? new URL(wanted, 'http://local') : null;
      return c.redirect(to?.host === 'local' ? to.pathname.replace(/^\/+/, '/') : '/');
    }],
    ['GET', '/login', (c) => (c.admin ? c.redirect('/admin') : c.show(c.t('login'), view.login({ t: c.t })))],
    ['POST', '/login', (c) => {
      const now = Date.now();
      if (failedLogins.full(c.client)) return c.show(c.t('login'), view.login({ t: c.t, error: c.t('tooMany') }), 429);
      if (!checkPassword(c.form.get('password') ?? '', passwordHash)) {
        failedLogins.hit(c.client);
        return c.show(c.t('login'), view.login({ t: c.t, error: c.t('wrongPassword') }), 401);
      }
      const token = newToken();
      db.run('DELETE FROM sessions WHERE expires < ?', now);
      db.run('INSERT INTO sessions VALUES (?, ?)', token, now + SESSION_DAYS * 86_400_000);
      c.cookie('session', token, SESSION_DAYS);
      return c.redirect('/admin');
    }],
    ['POST', '/logout', (c) => {
      db.run('DELETE FROM sessions WHERE token = ?', c.cookies.session ?? '');
      c.cookie('session', '', 0);
      return c.redirect('/');
    }],

    // Public pages
    ['GET', '/e/:', (c, slug) => {
      const event = eventBySlug(slug);
      return c.show(event.name, view.publicEvent({ t: c.t, event, rows: event.published ? results(event).rows : [] }));
    }],
    ['GET', '/e/:/present', (c, slug) => {
      const event = eventBySlug(slug);
      // Ties share a rank, so this keeps everyone tied for tenth.
      const rows = event.published ? results(event).rows.filter((r) => r.rank !== null && r.rank <= 10) : [];
      return c.send(200, 'text/html; charset=utf-8', String(view.present({ t: c.t, event, rows })));
    }],
    ['GET', '/e/:/submit', (c, slug) => c.show(c.t('submit'), view.projectForm({ t: c.t, event: eventBySlug(slug) }))],
    ['POST', '/e/:/submit', (c, slug) => {
      const event = eventBySlug(slug);
      if (!submissionsOpen(event)) {
        return c.show(c.t('submit'), view.projectForm({ t: c.t, event, project: Object.fromEntries(c.form) }), 403);
      }
      return c.tryForm(() => {
        const values = cleanProject(c.form);
        const count = db.get('SELECT count(*) AS n FROM projects WHERE event_id = ?', event.id).n;
        if (submissions.full(c.client) || count >= MAX_PROJECTS) {
          return c.show(c.t('submit'), view.projectForm({ t: c.t, event, project: Object.fromEntries(c.form), error: c.t('tooMany') }), 429);
        }
        submissions.hit(c.client);
        const token = newToken();
        db.run('INSERT INTO projects (title, team, members, description, repo_url, demo_url, event_id, token) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', ...values, event.id, token);
        return c.redirect(`/p/${token}?saved=1`);
      }, (error) => c.show(c.t('submit'), view.projectForm({ t: c.t, event, project: Object.fromEntries(c.form), error }), 400));
    }],
    ['GET', '/p/:', (c, token) => {
      const project = db.get('SELECT * FROM projects WHERE token = ?', token) ?? fail(404);
      return c.show(project.title, view.projectForm({ t: c.t, event: eventById(project.event_id), project, editing: true, saved: c.saved }));
    }],
    ['POST', '/p/:', (c, token) => {
      const project = db.get('SELECT * FROM projects WHERE token = ?', token) ?? fail(404);
      const event = eventById(project.event_id);
      if (!submissionsOpen(event)) {
        return c.show(project.title, view.projectForm({ t: c.t, event, project: Object.fromEntries(c.form), editing: true }), 403);
      }
      return c.tryForm(() => {
        db.run('UPDATE projects SET title = ?, team = ?, members = ?, description = ?, repo_url = ?, demo_url = ? WHERE id = ?', ...cleanProject(c.form), project.id);
        return c.redirect(`/p/${token}?saved=1`);
      }, (error) => c.show(project.title, view.projectForm({ t: c.t, event, project: Object.fromEntries(c.form), editing: true, error }), 400));
    }],

    // Judges
    ['GET', '/j/:', (c, token) => {
      const judge = judgeByToken(token);
      const event = eventById(judge.event_id);
      // Each judge starts at a different project, so the last ones are not always judged by tired people.
      const list = projectsFor(judge);
      const start = list.length ? judge.id % list.length : 0;
      return c.show(event.name, view.judgeHome({ t: c.t, event, judge, projects: [...list.slice(start), ...list.slice(0, start)] }));
    }],
    ['GET', '/j/:/:', (c, token, projectId) => {
      const { judge, event, project } = judging(token, projectId);
      const ballot = db.get('SELECT * FROM ballots WHERE judge_id = ? AND project_id = ?', judge.id, project.id);
      return c.show(project.title, view.judgeProject({ t: c.t, event, judge, project, criteria: criteriaOf(event), values: ballot ? JSON.parse(ballot.scores) : {}, notes: ballot?.notes }));
    }],
    ['POST', '/j/:/:', (c, token, projectId) => {
      const { judge, event, project } = judging(token, projectId);
      if (!event.judging_open) fail(403, 'judgingClosed');
      const criteria = criteriaOf(event);
      return c.tryForm(() => {
        const values = Object.fromEntries(criteria.map((k) => [k.id, cleanNumber(c.form, `c${k.id}`, { text: k.name }, 0, k.max, true)]));
        db.run('INSERT INTO ballots VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET scores = excluded.scores, notes = excluded.notes', judge.id, project.id, JSON.stringify(values), cleanText(c.form, 'notes', 'notes', 2000, false));
        return c.redirect(`/j/${token}`);
      }, (error) => {
        const values = Object.fromEntries(criteria.filter((k) => c.form.get(`c${k.id}`)).map((k) => [k.id, Number(c.form.get(`c${k.id}`))]));
        return c.show(project.title, view.judgeProject({ t: c.t, event, judge, project, criteria, values, notes: c.form.get('notes'), error }), 400);
      });
    }],

    // Organizer
    ['GET', '/admin', (c) => showAdminHome(c), true],
    ['POST', '/admin/events', (c) => c.tryForm(() => {
      const name = cleanText(c.form, 'name', 'eventName', 100);
      const description = cleanText(c.form, 'description', 'description', 2000, false);
      const id = db.transaction(() => {
        const { lastInsertRowid } = db.run('INSERT INTO events (slug, name, description) VALUES (?, ?, ?)', slugify(name), name, description);
        for (const key of ['c1', 'c2', 'c3', 'c4']) db.run('INSERT INTO criteria (event_id, name, max, weight) VALUES (?, ?, 10, 1)', lastInsertRowid, c.t(key));
        return lastInsertRowid;
      });
      return c.redirect(`/admin/e/${id}`);
    }, (error) => showAdminHome(c, error)), true],
    ['GET', '/admin/e/:', (c, id) => showAdminEvent(c, eventById(id)), true],
    ['GET', '/admin/e/:/scores.csv', (c, id) => {
      const event = eventById(id);
      const { criteria, ballots, rows } = results(event);
      const judges = [...new Map(ballots.map((b) => [b.judge_id, b.judge]))];
      const lines = [['Rank', 'Project', 'Team', 'Members', 'Score', 'Average', 'Judges', ...judges.map(([, name]) => name)]];
      for (const r of rows) {
        lines.push([r.rank, r.project.title, r.project.team, r.project.members, r.score, r.raw, r.judges, ...judges.map(([judgeId]) => {
          const b = ballots.find((x) => x.judge_id === judgeId && x.project_id === r.project.id);
          return b ? Math.round(ballotScore(criteria, b.values) * 100) / 100 : '';
        })]);
      }
      c.headers['content-disposition'] = `attachment; filename="${event.slug}.csv"`;
      // The BOM makes Excel read Arabic and accents correctly.
      return c.send(200, 'text/csv; charset=utf-8', `\ufeff${lines.map((l) => l.map(csvCell).join(',')).join('\r\n')}\r\n`);
    }, true],
    ['POST', '/admin/e/:/settings', change((c, event) => {
      const flags = ['submissions_open', 'judging_open', 'published', 'adjust'].map((k) => (c.form.get(k) === '1' ? 1 : 0));
      db.run('UPDATE events SET name = ?, description = ?, submissions_open = ?, judging_open = ?, published = ?, adjust = ?, deadline = ?, timezone = ? WHERE id = ?',
        cleanText(c.form, 'name', 'eventName', 100), cleanText(c.form, 'description', 'description', 2000, false), ...flags, ...cleanDeadline(c.form), event.id);
    }, (c) => ({ settings: Object.fromEntries(c.form) })), true],
    ['POST', '/admin/e/:/criteria', change((c, event) => {
      assertUnlocked(event);
      db.run('INSERT INTO criteria (event_id, name, max, weight) VALUES (?, ?, ?, ?)', event.id, cleanText(c.form, 'name', 'criterion', 100),
        cleanNumber(c.form, 'max', 'maxPoints', 1, 1000, true), cleanNumber(c.form, 'weight', 'weight', 0.1, 100));
    }), true],
    ['POST', '/admin/e/:/criteria/:/delete', change((c, event, id) => {
      assertUnlocked(event);
      if (criteriaOf(event).length < 2) fail(409);
      db.run('DELETE FROM criteria WHERE id = ? AND event_id = ?', id, event.id);
    }), true],
    ['POST', '/admin/e/:/judges', change((c, event) => {
      const names = judgeNamesFrom(c.form).split(/\r\n?|\n/).map((name) => name.trim()).filter(Boolean);
      if (!names.length || names.some((name) => name.length > 100)) throw new InvalidField('judge_names', 'judgeName');
      db.transaction(() => {
        for (const name of names) db.run('INSERT INTO judges (event_id, token, name) VALUES (?, ?, ?)', event.id, newToken(), name);
      });
    }, (c) => ({ judgeNames: judgeNamesFrom(c.form) })), true],
    ['GET', '/admin/e/:/assign', (c, id) => {
      const event = eventById(id);
      const judges = db.all('SELECT * FROM judges WHERE event_id = ? ORDER BY id', event.id);
      const projects = db.all('SELECT * FROM projects WHERE event_id = ? ORDER BY id', event.id);
      const assigned = new Set(db.all('SELECT a.* FROM assignments a JOIN judges j ON j.id = a.judge_id WHERE j.event_id = ?', event.id).map((a) => `${a.judge_id}-${a.project_id}`));
      return c.show(c.t('assign'), view.assign({ t: c.t, event, judges, projects, assigned }));
    }, true],
    ['POST', '/admin/e/:/assign', change((c, event) => db.transaction(() => {
      db.run('DELETE FROM assignments WHERE judge_id IN (SELECT id FROM judges WHERE event_id = ?)', event.id);
      for (const pair of c.form.getAll('a')) {
        const [judgeId, projectId = ''] = pair.split('-');
        // The join drops anything from another event, or removed since the page was opened.
        db.run(`INSERT OR IGNORE INTO assignments SELECT j.id, p.id FROM judges j JOIN projects p ON p.event_id = j.event_id
          WHERE j.event_id = ? AND j.id = ? AND p.id = ?`, event.id, judgeId, projectId);
      }
    })), true],
    ['GET', '/admin/e/:/links', (c, id) => {
      const event = eventById(id);
      const judges = db.all('SELECT * FROM judges WHERE event_id = ? AND disabled = 0 ORDER BY id', event.id);
      const base = baseUrl || c.origin;
      return c.show(c.t('qrCodes'), view.judgeLinks({
        t: c.t, event, local: /^(localhost|127\.|\[::1\])/.test(new URL(base).hostname),
        judges: judges.map((j) => ({ ...j, link: `${base}/j/${j.token}`, qr: qrPath(`${base}/j/${j.token}`) })),
      }));
    }, true],
    ['POST', '/admin/e/:/judges/:/toggle', change((c, event, id) => {
      db.run('UPDATE judges SET disabled = 1 - disabled WHERE id = ? AND event_id = ?', id, event.id);
    }), true],
    ['POST', '/admin/e/:/judges/:/delete', change((c, event, id) => {
      db.run('DELETE FROM judges WHERE id = ? AND event_id = ?', id, event.id);
    }), true],
    ['POST', '/admin/e/:/projects/:/delete', change((c, event, id) => {
      db.run('DELETE FROM projects WHERE id = ? AND event_id = ?', id, event.id);
    }), true],
    ['POST', '/admin/e/:/delete', (c, id) => {
      const event = eventById(id);
      if (c.form.get('confirm')?.trim() !== event.name) return showAdminEvent(c, event, c.t('nameMismatch'));
      db.run('DELETE FROM events WHERE id = ?', event.id);
      return c.redirect('/admin');
    }, true],
  ].map(([method, path, handler, admin]) => ({ method, admin, handler, pattern: new RegExp(`^${path.replaceAll('.', '\\.').replaceAll(':', '([^/]+)')}$`) }));

  function showAdminHome(c, error) {
    const events = db.all(`SELECT e.*, (SELECT count(*) FROM projects WHERE event_id = e.id) AS projects,
      (SELECT count(*) FROM judges WHERE event_id = e.id) AS judges FROM events e ORDER BY id DESC`);
    return c.show(c.t('events'), view.adminHome({ t: c.t, events, error, typed: error && Object.fromEntries(c.form) }), error ? 400 : 200);
  }
  function judging(token, projectId) {
    const judge = judgeByToken(token);
    const project = projectsFor(judge).find((p) => String(p.id) === projectId) ?? fail(404);
    return { judge, project, event: eventById(judge.event_id) };
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://local');
    const cookies = Object.fromEntries((req.headers.cookie ?? '').split(';').map((p) => p.trim().split('=')));
    const lang = pickLang(cookies.lang, req.headers['accept-language']);
    const t = translator(lang);
    const forwarded = (name) => (trustProxy && req.headers[`x-forwarded-${name}`]?.split(',').pop().trim()) || '';
    // A form error is shown at the form's own address, which cannot be opened directly.
    const path = req.method === 'POST' ? url.pathname.replace(/^\/admin\/events$/, '/admin').replace(/^(\/admin\/e\/\d+)\/.*/, '$1') : url.pathname;
    const https = baseUrl.startsWith('https://') || forwarded('proto') === 'https';
    const origin = `${https ? 'https' : 'http'}://${req.headers.host}`;
    const secure = https ? '; Secure' : '';
    const c = {
      t, cookies, origin, client: forwarded('for') || req.socket.remoteAddress, query: url.searchParams, saved: url.searchParams.has('saved'),
      admin: Boolean(cookies.session && db.get('SELECT 1 FROM sessions WHERE token = ? AND expires > ?', cookies.session, Date.now())),
      setCookies: [],
      headers: {
        'content-security-policy': "default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
        // Private links are in the URL. Do not leak them to the sites judges open.
        'referrer-policy': 'same-origin',
        'x-content-type-options': 'nosniff',
        'cache-control': 'no-store',
        ...(https && { 'strict-transport-security': 'max-age=31536000' }),
      },
      cookie: (name, value, days) => c.setCookies.push(`${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${days * 86_400}${secure}`),
      send(status, type, body) {
        res.writeHead(status, { ...c.headers, 'content-type': type, ...(c.setCookies.length && { 'set-cookie': c.setCookies }) });
        res.end(body);
      },
      show(title, body, status = 200) {
        const page = String(view.page({ t, lang, title, body, admin: c.admin, path }));
        // Point to the field that was wrong. User text cannot match, because its quotes are escaped.
        const input = `name="${c.invalid}"`;
        const clear = c.invalid && (page.split(input).length === 2 || page.includes(`type="radio" ${input}`));
        c.send(status, 'text/html; charset=utf-8', clear ? page.replace(input, `${input} aria-invalid="true" aria-describedby="problem" autofocus`) : page);
      },
      redirect(location) { c.headers.location = location; c.send(303, 'text/plain', ''); },
      problem(error) {
        c.invalid = error.input;
        return `${t('invalid')} ${error.label.text ?? t(error.label)}`;
      },
      tryForm(action, onError) {
        try { return action(); } catch (error) {
          if (error instanceof InvalidField) return onError(c.problem(error));
          throw error;
        }
      },
    };

    try {
      const method = req.method === 'HEAD' ? 'GET' : req.method;
      if (method === 'GET' && Object.hasOwn(ASSETS, url.pathname)) {
        c.headers['cache-control'] = 'public, max-age=300';
        return c.send(200, ASSETS[url.pathname].type, ASSETS[url.pathname].body);
      }
      if (method === 'POST') {
        // Another website must not be able to post forms on someone's behalf.
        const from = req.headers.origin;
        if (from && (!URL.canParse(from) || new URL(from).host !== (baseUrl ? new URL(baseUrl).host : req.headers.host))) fail(403);
        c.form = new URLSearchParams(await readBody(req, c.admin ? ADMIN_BODY_LIMIT : BODY_LIMIT));
      }
      for (const route of routes) {
        const match = route.method === method && route.pattern.exec(url.pathname);
        if (!match) continue;
        if (route.admin && !c.admin) return c.redirect('/login');
        return route.handler(c, ...match.slice(1));
      }
      fail(404);
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 500;
      if (status === 500) console.error(error);
      const text = t(error.key ?? (status === 404 ? 'notFound' : 'error'));
      return c.show(text, view.message(text), status);
    }
  }

  return createServer((req, res) => {
    handle(req, res).catch((error) => {
      console.error(error);
      if (!res.headersSent) res.writeHead(400);
      res.end();
    });
  });
}

function fail(status, key) { throw new HttpError(status, key); }

async function readBody(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) fail(413);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

