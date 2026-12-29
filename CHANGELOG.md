# Changelog

## 0.3.1 (2026-12-29)

**New**
- The assign page shows how many judges each project has.

**Fixed**
- If submissions close while a team is typing, the page keeps their text so they can copy it. Nothing is saved after the deadline.

Both changes were contributed by [@chiragdhunna](https://github.com/chiragdhunna). Thank you!

## 0.3.0 (2026-12-28)

**New**
- Submission deadline with a time zone and a countdown.
- Presenter view: a full-screen top 10 for a projector.
- QR codes for judge links, ready to print.
- [Website](https://b5x0.github.io/hackjury/) with a score simulator and a judging guide.
- Docker images for Intel and ARM.

**Security**
- Wrong passwords now only slow down the visitor who typed them. Before, anyone could lock the organizer out.
- Changing `ADMIN_PASSWORD` signs everyone out and permanently replaces the old password.
- Limits on how many projects one visitor can submit.
- The database file can only be read by the user who runs HackJury.
- Stronger protection against formulas in the CSV export, and HTTPS-only mode when served over HTTPS.

**Fixed**
- Projects with exactly the same average could get different ranks.
- With the correction on, two projects at the top of the scale could tie by accident.
- An incomplete `BASE_URL` broke every form. HackJury now refuses to start and says why.
- Judges could all start with the same project.
- Many accessibility, French and Arabic improvements.

**If you upgrade behind a proxy**, set `TRUST_PROXY=1`. The database updates itself. Back up your data folder first.

## 0.2.0 (2026-12-28)

- Assign projects to judges.

## 0.1.0

- Submissions, judging, strict judge correction, live leaderboard, CSV export, English, French and Arabic.
