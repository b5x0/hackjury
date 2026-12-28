# Security

Please report problems privately with [Report a vulnerability](https://github.com/b5x0/hackjury/security/advisories/new), not in a public issue. Include the version and the steps to reproduce it.

Fixes go into the latest release. Older versions are not patched.

Worth knowing when you host HackJury:

- A judge or team link works like a password. Share it only with that person or team.
- Serve it over HTTPS, and set `BASE_URL` and `TRUST_PROXY=1` behind a proxy.
- The data folder holds those private links, so protect it and its backups.
