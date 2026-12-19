# Security Policy

## Reporting a vulnerability

Do not open a public issue for a suspected vulnerability or a leaked
secret. Contact the maintainer privately via GitHub
(https://github.com/HazEOskA) with a description, affected files or
commits, and steps to reproduce.

## Secrets

- Never commit `.env` files, API keys, tokens or keystores.
  `.gitignore` blocks `.env*` (except `.env.example`).
- Automated secret scanning is not currently enabled for every pull request.
  Review the diff for secrets before merging.
- If a secret lands in history: rotate it first, then clean history.
  Rotation is not optional.

## Supported versions

Only the current `main` branch receives security fixes.
