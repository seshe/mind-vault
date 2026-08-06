# Security policy

Mind Vault is a local single-user application. It is not intended to be exposed directly to the public internet or an untrusted local network.

## Supported version

Security fixes are applied to the current `main` branch.

## Reporting a vulnerability

Use GitHub's private security-advisory feature for the repository. Do not include real passwords, API keys, database files, `.env` files, or decrypted vault content in an issue, pull request, screenshot, or log excerpt.

## Deployment assumptions

- Keep the application bound to `127.0.0.1` unless authentication and TLS are added separately.
- Use a unique `MINDVAULT_KEY` and back it up securely.
- Never commit `.env` or `db/custom.db`.
- Treat browser access and host access as trusted; opening or copying an individual secret transfers its plaintext to the local browser process.
- Review any configured LLM endpoint before sending non-sensitive notes to it.
