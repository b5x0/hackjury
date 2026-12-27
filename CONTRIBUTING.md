# Contributing

```bash
npm run demo   # sample event on http://localhost:3000
npm test
```

There is nothing to install and no build step.

| File | What it does |
|---|---|
| `src/scoring.js` | Scores and ranking. Pure functions |
| `src/app.js` | Routes, permissions and form checks |
| `src/views.js` | HTML pages |
| `src/i18n.js` | All text, in every language |
| `src/db.js` | Database tables |

- **Keep it small.** Please open an issue before adding a dependency or a large feature.
- **Pages must work without JavaScript.** `public/app.js` only adds conveniences.
- **Changes to scoring need a test** that shows a case where the old result was wrong.
- **To add a language**, add it to `LANGS` in `src/i18n.js` and add one entry to each text. A test finds any you missed.

## Ideas for a first contribution

- Submission deadline with a countdown
- QR codes for judge links
- Assigning projects to judges automatically, so that every pair of judges overlaps
- A full-screen leaderboard for the closing ceremony

Found a security problem? Please report it privately from the repository's Security tab, not in a public issue.
