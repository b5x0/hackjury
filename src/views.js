import { html } from './html.js';
import { LANGS } from './i18n.js';
import { formatTime, localInput, submissionsOpen, ZONES } from './time.js';

const shell = ({ lang, title, className, content }) => html`<!doctype html>
<html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · HackJury</title>
<link rel="stylesheet" href="/style.css">
<script src="/app.js" defer></script>
</head>
<body${className ? html` class="${className}"` : ''}>
${content}
</body>
</html>`;

export function page({ t, lang, title, body, admin, path }) {
  return shell({ lang, title, content: html`<header class="top">
  <a class="brand" href="/">HackJury</a>
  <nav>
    ${Object.entries(LANGS).map(([code, name]) => html`<a href="/lang/${code}?to=${encodeURIComponent(path)}" lang="${code}" ${code === lang ? html`aria-current="true"` : ''}>${name}</a>`)}
    ${admin
      ? html`<a href="/admin">${t('organizer')}</a><form method="post" action="/logout"><button class="link">${t('logout')}</button></form>`
      : html`<a href="/login">${t('organizer')}</a>`}
  </nav>
</header>
<main>${body}</main>` });
}

/** The deadline as text, with a countdown added by app.js while it is running. */
const deadlineNote = (t, event) => {
  if (event.deadline === null) return '';
  return html`<p class="deadline">${t('deadlineIs')} <time datetime="${new Date(event.deadline).toISOString()}">${formatTime(event.deadline, event.timezone, t.lang)}</time> <bdi dir="ltr">(${event.timezone})</bdi>
  ${submissionsOpen(event) ? html`<span data-countdown="${event.deadline - Date.now()}" data-label="${t('timeLeft')}" data-closed="${t('submissionsClosed')}"></span>` : ''}</p>`;
};

const field = (label, input, hint) => html`<label class="field"><span>${label}${hint ? html` <small>(${hint})</small>` : ''}</span>${input}</label>`;
const notice = (text, kind = 'ok') => (text ? html`<p class="notice ${kind}" role="${kind === 'bad' ? 'alert' : 'status'}" ${kind === 'bad' ? html`id="problem"` : ''}>${text}</p>` : '');
/** A one-button form. With `confirm`, a first click only opens the question. `about` is the id of the thing it acts on. */
const button = (action, label, { confirm, kind = 'quiet', about } = {}) => {
  const describe = about ? html`aria-describedby="${about}"` : '';
  const form = html`<form method="post" action="${action}"><button class="${kind}" ${describe}>${label}</button></form>`;
  return confirm ? html`<details class="confirm"><summary class="${kind}" ${describe}>${label}</summary><p>${confirm}</p>${form}</details>` : form;
};

export const message = (text) => html`<div class="narrow"><h1>${text}</h1></div>`;

export const home = ({ t, events }) => html`
<section class="hero"><h1>${t('tagline')}</h1></section>
<h2>${t('events')}</h2>
${events.length ? html`<ul class="cards">${events.map((e) => html`<li><a href="/e/${e.slug}"><strong dir="auto">${e.name}</strong><span dir="auto">${e.description}</span></a></li>`)}</ul>` : html`<p class="muted">${t('noEvents')}</p>`}`;

export const login = ({ t, error }) => html`<div class="narrow">
<h1>${t('organizer')}</h1>
${notice(error, 'bad')}
<form method="post" class="stack">
  ${field(t('password'), html`<input type="password" name="password" required autofocus autocomplete="current-password">`)}
  <button>${t('login')}</button>
</form></div>`;

export const adminHome = ({ t, events, error, typed = {} }) => html`
<h1>${t('events')}</h1>
${notice(error, 'bad')}
${events.length ? html`<ul class="cards">${events.map((e) => html`<li><a href="/admin/e/${e.id}"><strong dir="auto">${e.name}</strong><span>${t('projectCount')} ${e.projects} · ${t('judgeCount')} ${e.judges}</span></a></li>`)}</ul>` : html`<p class="muted">${t('noEvents')}</p>`}
<section class="panel"><h2>${t('newEvent')}</h2>
<form method="post" action="/admin/events" class="stack">
  ${field(t('eventName'), html`<input name="name" value="${typed.name}" required maxlength="100" dir="auto">`)}
  ${field(t('description'), html`<textarea name="description" rows="3" maxlength="2000" dir="auto">${typed.description}</textarea>`, t('optional'))}
  <button>${t('create')}</button>
</form></section>`;

const links = (t, p) => html`<span class="links">
${p.repo_url ? html`<a href="${p.repo_url}" target="_blank" rel="noopener noreferrer">${t('repo')}</a>` : ''}
${p.demo_url ? html`<a href="${p.demo_url}" target="_blank" rel="noopener noreferrer">${t('demo')}</a>` : ''}</span>`;

const board = ({ t, rows, adjusted, detail }) => rows.length ? html`<ol class="board">${rows.map((r) => html`
<li class="${r.rank && r.rank <= 3 ? `place-${r.rank}` : ''}">
  <span class="rank">${r.rank ?? '–'}</span>
  <span class="who"><strong dir="auto">${r.project.title}</strong><span class="muted" dir="auto">${r.project.team}</span>${links(t, r.project)}
  ${detail ? detail(r) : ''}</span>
  <span class="points"><b>${r.score === null ? '–' : t.score(r.score)}</b>
  ${adjusted && detail && r.raw !== null ? html`<small>${t('average')} ${t.score(r.raw)}</small>` : ''}
  <meter min="0" max="100" value="${r.score ?? 0}" aria-label="${t('score')}"></meter></span>
</li>`)}</ol>` : html`<p class="muted">${t('noProjects')}</p>`;

export const publicEvent = ({ t, event, rows }) => html`
<section class="hero"><h1 dir="auto">${event.name}</h1><p class="prose" dir="auto">${event.description}</p>
${deadlineNote(t, event)}
${submissionsOpen(event) ? html`<a class="button" href="/e/${event.slug}/submit">${t('submit')}</a>` : html`<p class="muted">${t('submissionsClosed')}</p>`}</section>
<h2>${t('leaderboard')}</h2>
<div data-live>${event.published ? board({ t, rows }) : html`<p class="muted">${t('notPublished')}</p>`}</div>`;

export const projectForm = ({ t, event, project = {}, saved, error, editing }) => {
  const open = submissionsOpen(event);
  const readonly = open ? '' : html`readonly`;
  return html`<div class="narrow">
<p class="muted" dir="auto">${event.name}</p>
<h1>${editing ? t('editProject') : t('submit')}</h1>
${notice(error, 'bad')}${saved ? notice(t('saved')) : ''}
${editing ? html`<p class="keep">${t('keepLink')} <button type="button" class="quiet" hidden data-copy-page data-done="${t('copied')}">${t('copy')}</button></p>` : ''}
${deadlineNote(t, event)}
${open ? '' : notice(t('submissionsClosed'), 'bad')}
<form method="post" class="stack"><fieldset>
  ${field(t('title'), html`<input name="title" value="${project.title}" required maxlength="100" dir="auto" ${readonly}>`)}
  ${field(t('team'), html`<input name="team" value="${project.team}" required maxlength="100" dir="auto" ${readonly}>`)}
  ${field(t('members'), html`<input name="members" value="${project.members}" maxlength="300" dir="auto" ${readonly}>`, t('optional'))}
  ${field(t('what'), html`<textarea name="description" rows="5" required maxlength="3000" dir="auto" ${readonly}>${project.description}</textarea>`)}
  ${field(t('repo'), html`<input type="url" name="repo_url" value="${project.repo_url}" maxlength="500" placeholder="https://" dir="ltr" ${readonly}>`, t('optional'))}
  ${field(t('demo'), html`<input type="url" name="demo_url" value="${project.demo_url}" maxlength="500" placeholder="https://" dir="ltr" ${readonly}>`, t('optional'))}
  <button ${open ? '' : html`disabled`}>${editing ? t('save') : t('submit')}</button>
</fieldset></form></div>`;
};

export const judgeHome = ({ t, event, judge, projects }) => {
  const done = projects.filter((p) => p.scored).length;
  return html`<div class="narrow">
<p class="muted" dir="auto">${event.name}</p>
<h1>${t('hello')} <bdi>${judge.name}</bdi></h1>
${event.judging_open ? '' : notice(t('judgingClosed'), 'bad')}
<p><strong><bdi dir="ltr">${done} / ${projects.length}</bdi></strong> ${t('progress')}</p>
<progress aria-label="${t('progress')}" max="${projects.length || 1}" value="${done}"></progress>
<p class="muted">${t('skipHelp')}</p>
${projects.length ? html`<ul class="cards one">${projects.map((p) => html`<li><a href="/j/${judge.token}/${p.id}"><strong dir="auto">${p.title}</strong><span dir="auto">${p.team}</span><em class="${p.scored ? 'done' : ''}">${p.scored ? t('scored') : t('toScore')}</em></a></li>`)}</ul>` : html`<p class="muted">${t('noProjects')}</p>`}</div>`;
};

export const judgeProject = ({ t, event, judge, project, criteria, values, notes, error }) => html`<div class="narrow">
<a href="/j/${judge.token}">${t('back')}</a>
<h1 dir="auto">${project.title}</h1>
<p class="muted" dir="auto">${project.team}${project.members ? ` · ${project.members}` : ''}</p>
<p class="prose" dir="auto">${project.description}</p>
${links(t, project)}
${notice(error, 'bad')}${event.judging_open ? '' : notice(t('judgingClosed'), 'bad')}
<form method="post" class="stack"><fieldset ${event.judging_open ? '' : html`disabled`}>
${criteria.map((c) => c.max <= 10
    ? html`<fieldset class="scale"><legend dir="auto">${c.name}</legend><div>${Array.from({ length: c.max + 1 }, (_, n) => html`<label><input type="radio" name="c${c.id}" value="${n}" required ${values[c.id] === n ? html`checked` : ''}><span>${n}</span></label>`)}</div></fieldset>`
    : field(c.name, html`<input type="number" name="c${c.id}" min="0" max="${c.max}" step="1" value="${values[c.id]}" required>`, `0–${c.max}`))}
${field(t('notes'), html`<textarea name="notes" rows="3" maxlength="2000" dir="auto">${notes}</textarea>`, t('optional'))}
<button>${t('saveScore')}</button>
</fieldset></form></div>`;

export const judgeLinks = ({ t, event, judges, local }) => html`
<div class="no-print"><a href="/admin/e/${event.id}">${t('back')}</a>
<h1>${t('qrCodes')}</h1>
<p class="muted">${t('qrHelp')}</p>
${local ? notice(t('qrLocal'), 'bad') : ''}</div>
<ul class="codes">${judges.map((j) => html`<li><strong dir="auto">${j.name}</strong><span dir="auto">${event.name}</span>
<svg viewBox="0 0 ${j.qr.size} ${j.qr.size}" role="img" aria-label="${j.name}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${j.qr.size}v${j.qr.size}H0z"/><path fill="#000" d="${j.qr.path}"/></svg>
<small dir="ltr">${j.link}</small></li>`)}</ul>`;

export const assign = ({ t, event, judges, projects, assigned }) => {
  const enabled = judges.filter((j) => !j.disabled);
  const unrestricted = new Set(enabled.filter((j) => !projects.some((p) => assigned.has(`${j.id}-${p.id}`))).map((j) => j.id));
  const count = (p) => enabled.filter((j) => unrestricted.has(j.id) || assigned.has(`${j.id}-${p.id}`)).length;
  return html`
<a href="/admin/e/${event.id}">${t('back')}</a>
<h1>${t('assign')}</h1>
<p class="muted">${t('assignHelp')}</p>
${judges.length && projects.length ? html`<form method="post" class="stack">
<div class="grid"><table>
<thead><tr><th scope="col">${t('projects')}</th>${judges.map((j) => html`<th scope="col" class="${j.disabled ? 'off' : ''}"><bdi>${j.name}</bdi></th>`)}<th scope="col">${t('assignedJudges')}</th></tr></thead>
<tbody>${projects.map((p) => html`<tr><th scope="row"><bdi>${p.title}</bdi></th>${judges.map((j) => html`<td><label><input type="checkbox" name="a" value="${j.id}-${p.id}" aria-label="${j.name}: ${p.title}" ${assigned.has(`${j.id}-${p.id}`) ? html`checked` : ''}></label></td>`)}<td>${count(p)}</td></tr>`)}</tbody>
</table></div>
<button>${t('save')}</button></form>` : html`<p class="muted">${t('assignEmpty')}</p>`}`;
};

/** A projector view for the closing ceremony: no navigation, only the top of the board. */
export const present = ({ t, event, rows }) => shell({ lang: t.lang, title: event.name, className: 'present', content: html`<main>
<h1 dir="auto">${event.name}</h1>
<div data-live>${!event.published ? html`<p class="waiting">${t('notPublished')}</p>`
    : rows.length ? html`<ol>${rows.map((r) => html`<li class="${r.rank <= 3 ? `place-${r.rank}` : ''}">
  <span class="rank">${r.rank}</span>
  <span class="who"><strong dir="auto">${r.project.title}</strong><span dir="auto">${r.project.team}</span></span>
  <b>${t.score(r.score)}</b></li>`)}</ol>` : html`<p class="waiting">${t('noScores')}</p>`}</div>
</main>` });

export const adminEvent = ({ t, event, criteria, judges, rows, ballots, locked, baseUrl, saved, error, settings = event, judgeNames = '' }) => {
  const root = `/admin/e/${event.id}`;
  const toggle = (name, label, help) => html`<label class="check"><input type="checkbox" name="${name}" value="1" ${settings[name] ? html`checked` : ''}><span>${label}${help ? html`<small>${help}</small>` : ''}</span></label>`;
  // After a form error, show what was typed rather than what is stored.
  const deadline = settings !== event ? settings.deadline : event.deadline === null ? '' : localInput(event.deadline, event.timezone);
  const chosen = settings.timezone || 'UTC';
  return html`
<div class="title"><h1 dir="auto">${event.name}</h1><span class="actions"><a class="button quiet" href="/e/${event.slug}/present">${t('presenter')}</a><a class="button quiet" href="/e/${event.slug}">${t('publicPage')}</a></span></div>
${notice(error, 'bad')}${saved ? notice(t('saved')) : ''}
<div class="columns"><div>
<section class="panel">
  <div class="title"><h2>${t('leaderboard')}</h2><a href="${root}/scores.csv">${t('exportCsv')}</a></div>
  <div data-live="${root}">${board({ t, rows, adjusted: event.adjust, detail: (r) => {
    const own = ballots.filter((b) => b.project_id === r.project.id);
    return html`<details><summary>${t('judgeCount')} ${r.judges}</summary>
      ${own.map((b) => html`<p><bdi>${b.judge}</bdi>: <b>${t.score(b.score)}</b>${b.notes ? html`<br><span class="prose" dir="auto">${b.notes}</span>` : ''}</p>`)}
      ${button(`${root}/projects/${r.project.id}/delete`, t('remove'), { confirm: t('removeProject'), kind: 'danger' })}</details>`;
  } })}</div>
</section>
<section class="panel"><div class="title"><h2>${t('judges')}</h2>${judges.length && rows.length ? html`<a href="${root}/assign">${t('assign')}</a>` : ''}${judges.length ? html`<a href="${root}/links">${t('qrCodes')}</a>` : ''}</div><p class="muted">${t('judgeHelp')}</p>
<ul class="rows">${judges.map((j) => html`<li class="${j.disabled ? 'off' : ''}"><span><strong dir="auto" id="judge-${j.id}">${j.name}</strong> <small><bdi dir="ltr">${j.count} / ${j.total}</bdi></small></span>
  <span class="actions"><a class="button quiet" href="${baseUrl}/j/${j.token}" data-copy data-done="${t('copied')}" aria-describedby="judge-${j.id}">${t('copy')}</a>
  ${button(`${root}/judges/${j.id}/toggle`, j.disabled ? t('enable') : t('disable'), { about: `judge-${j.id}` })}
  ${button(`${root}/judges/${j.id}/delete`, t('remove'), { confirm: t('removeJudge'), kind: 'danger', about: `judge-${j.id}` })}</span></li>`)}</ul>
<form method="post" action="${root}/judges" class="stack">${field(t('judgeName'), html`<textarea name="judge_names" required rows="3" dir="auto">${judgeNames}</textarea>`, t('oneJudgePerLine'))}<button>${t('add')}</button></form>
</section></div><div>
<section class="panel"><h2>${t('settings')}</h2>
<form method="post" action="${root}/settings" class="stack">
  ${field(t('eventName'), html`<input name="name" value="${settings.name}" required maxlength="100" dir="auto">`)}
  ${field(t('description'), html`<textarea name="description" rows="3" maxlength="2000" dir="auto">${settings.description}</textarea>`, t('optional'))}
  ${toggle('submissions_open', t('submissionsOpen'))}
  ${field(t('deadline'), html`<input type="datetime-local" name="deadline" value="${deadline}" dir="ltr">`, t('deadlineHelp'))}
  ${field(t('timeZone'), html`<select name="timezone" dir="ltr">${(ZONES.includes(chosen) ? ZONES : [chosen, ...ZONES]).map((zone) => html`<option ${zone === chosen ? html`selected` : ''}>${zone}</option>`)}</select>`)}
  ${deadlineNote(t, event)}
  ${toggle('judging_open', t('judgingOpen'))}
  ${toggle('published', t('published'))}${toggle('adjust', t('adjust'), t('adjustHelp'))}
  <button>${t('save')}</button></form></section>
<section class="panel"><h2>${t('criteria')}</h2><p class="muted">${t('weightHelp')}</p>
<ul class="rows">${criteria.map((c) => html`<li><span><strong dir="auto">${c.name}</strong> <small>0–${c.max} · ${t('weight')} ${c.weight}</small></span>
${locked || criteria.length === 1 ? '' : button(`${root}/criteria/${c.id}/delete`, t('remove'), { kind: 'danger' })}</li>`)}</ul>
${locked ? html`<p class="muted">${t('criteriaLocked')}</p>` : html`<form method="post" action="${root}/criteria" class="inline">
  ${field(t('criterion'), html`<input name="name" required maxlength="100" dir="auto">`)}
  ${field(t('maxPoints'), html`<input type="number" name="max" value="10" min="1" max="1000" required>`)}
  ${field(t('weight'), html`<input type="number" name="weight" value="1" min="0.1" max="100" step="0.1" required>`)}
  <button>${t('add')}</button></form>`}</section>
<details class="panel"><summary>${t('deleteEvent')}</summary><p>${t('deleteHelp')}</p>
<form method="post" action="${root}/delete" class="inline">${field(t('eventName'), html`<input name="confirm" required autocomplete="off" dir="auto">`)}<button class="danger">${t('deleteEvent')}</button></form></details>
</div></div>`;
};

