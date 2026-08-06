# Mind Vault on Ubuntu

## Recommended Docker installation

Install Docker Engine and Docker Compose v2 using Docker's official Ubuntu instructions. Then run:

```bash
git clone https://github.com/seshe/mind-vault.git
cd mind-vault
./install.sh --docker
```

The installer creates `.env`, generates the encryption key and `bun.lock`, builds the image, initializes SQLite, starts the container, and checks its health.

Open <http://localhost:3000>.

```bash
docker compose ps
docker compose logs -f mind-vault
docker compose down
```

The Compose configuration uses Linux host networking. This lets the container access a local LLM bound to `127.0.0.1` through the same `localhost:<port>` URL. The Mind Vault UI itself remains bound to host loopback.

## Native development

```bash
./install.sh --no-start
bun run dev
```

The installer ensures Node.js 24+, Bun 1.3.14, dependencies, `.env`, Prisma Client, and the SQLite schema are present.

Manual checks:

```bash
bun run check
bun run build
```

## Environment variables

For manual configuration:

```bash
cp .env.example .env
openssl rand -hex 32
```

Paste the generated value into `MINDVAULT_KEY`.

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | SQLite database URL |
| `MINDVAULT_KEY` | Required 32-byte AES key in hex or base64 |
| `LLM_PROVIDER` | `openai` or `zai` |
| `OPENAI_BASE_URL` | OpenAI-compatible `/v1` endpoint |
| `OPENAI_MODEL` | Model identifier |
| `OPENAI_API_KEY` | Optional bearer token |

Never commit `.env`. Back it up together with `db/custom.db`.

## Local LLM endpoints

- FastFlowLM: `http://localhost:52625/v1`
- Ollama: `http://localhost:11434/v1`
- LM Studio: `http://localhost:1234/v1`

## Updating

```bash
git pull
./install.sh --docker
```

For native development:

```bash
git pull
bun install
bun run db:generate
bun run db:push
bun run dev
```

## Troubleshooting

| Symptom | Check |
|---|---|
| `bun.lock` or frozen-install error | Run `./install.sh --docker`; it regenerates the lockfile before building |
| Container exits with a key error | Restore the original `.env` or run the installer for a new empty database |
| Local LLM is unavailable | Check its process, port, model name, and `/v1` endpoint |
| Existing secrets no longer decrypt | Restore the original `MINDVAULT_KEY` |
| Notes disappear after rebuild | Confirm `./db:/app/db` is mounted and `db/custom.db` exists |

## Backup

```bash
tar czf mind-vault-backup-$(date +%F).tar.gz db/ .env
```

Restore both files before starting the application.
