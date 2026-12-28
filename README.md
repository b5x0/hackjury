# HackJury

Run the judging of a hackathon from one small app you host yourself: teams submit projects, judges score from their phones, and the leaderboard updates live.

**[Website](https://b5x0.github.io/hackjury/)** · **[Try the strict judge correction on your own scores](https://b5x0.github.io/hackjury/#simulator)** · **[Guide to fair judging](https://b5x0.github.io/hackjury/guide/)**

![The organizer page with a leaderboard and event settings](docs/organizer.jpg)

- **No accounts for judges or teams.** Each judge gets a private link or a printed QR code. Each team gets a private link to edit its project.
- **Deadline and projector view.** Submissions can close on their own, and a full-screen top 10 is ready for the closing ceremony.
- **Fair scoring.** Criteria have clear weights, and you can correct for strict or generous judges.
- **English, French and Arabic**, including right-to-left layout.
- **Easy to host.** One Node process, one SQLite file, no npm dependencies.
- **Yours.** Your event data stays on your server. Export the results to CSV at any time.

> HackJury is new (0.3) and has not been used at a live event yet. Do a test run with your judges first, and please report what breaks.

## Try it

You need [Node.js](https://nodejs.org) 22.13 or newer.

```bash
git clone https://github.com/b5x0/hackjury.git
cd hackjury
npm run demo
```

This starts a sample event and prints links for the public page, a judge and the organizer. Nothing is saved.

## Run a real event

```bash
npm start
```

The first start prints an organizer password. Save it, then open http://localhost:3000/login.

With Docker:

```bash
docker build -t hackjury .
docker run -d --name hackjury -p 3000:3000 -v hackjury:/data hackjury
docker logs hackjury   # shows the organizer password
```

1. Create an event and set the criteria. They lock once the first score is in.
2. Share the public page so teams can submit. In **Settings** you can set a submission deadline and its time zone. After it, teams can no longer submit or edit. Turning off "Teams can submit and edit projects" closes at once.
3. Add your judges and send each one their link, or print their **QR codes**.
4. If judges will not all see every project, open **Assign projects** and tick who scores what. A judge with nothing ticked sees every project.
5. When judging ends, close scoring and make the leaderboard public. **Presenter view** shows the top 10 on a projector, and no results until the leaderboard is public.

### Settings

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | Port to listen on |
| `DATA_DIR` | `./data` | Where the database is stored |
| `BASE_URL` | none | Public address, such as `https://jury.example.org`. Set it when you use a domain or a proxy |
| `ADMIN_PASSWORD` | generated | Organizer password. Set it to replace a lost one. It is remembered, and changing it signs everyone out |
| `TRUST_PROXY` | none | Set to `1` behind a proxy such as Caddy, so sign-in limits apply per visitor. Leave it unset otherwise |

On the internet, put HackJury behind a proxy that provides HTTPS, such as Caddy, and set `BASE_URL` and `TRUST_PROXY=1`. To back up, stop the app and copy the data folder.

## How scoring works

Every score is first turned into a share of that criterion's maximum, then multiplied by its weight. So 10/10 and 20/20 are worth the same, and only the weight makes a criterion matter more. A project's score is the average of its judges, from 0 to 100. Equal scores share a rank.

**The strict judge problem.** At most hackathons each judge sees only some projects, so being assigned a strict judge can cost a team the prize. With the correction on, HackJury compares judges on the projects they scored in common, estimates how far each one sits above or below the others, and removes that difference. In the demo, LeakFinder was scored only by the strictest judge: a plain average puts it 4th, and the corrected score puts it 2nd.

It cannot do magic. Judges need projects in common, so use **Assign projects** to have every project seen by at least two judges, and mix the pairs. The organizer page always shows the plain average too. Tell teams before the event if you plan to use the correction.

The code is short and tested: [`src/scoring.js`](src/scoring.js). You can [try it in your browser](https://b5x0.github.io/hackjury/#simulator) with your own scores, without installing anything.

## Good to know

- A judge's link is their identity. Anyone who has it can score as them. You can disable a link at any time; scores already given still count.
- There is one organizer password, shared by all organizers.
- Event names and descriptions are public on the home page. Projects and results stay hidden until you publish them.

## Contributing

Bug reports, translations and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

HackJury grew out of lessons from Ryovo, a hackathon platform for Tunisian students that has since closed. It is a fresh codebase.

[MIT license](LICENSE)
