# There Is An App

Plain-language app discovery powered by AI web search, server-side link verification (SSRF-safe), SSE streaming, and PostgreSQL/Drizzle. Portable across Vercel and self-hosted VPS deployments.

## Local Development

```bash
cp .env.example .env
npm run gen:secrets
npm run hash:password
npm run db:migrate
npm run dev
```

## Vercel Deployment Checklist

A fresh clone can be deployed to Vercel using these steps:

1. **Provision PostgreSQL & Upstash Redis** (e.g. Neon / Supabase Postgres + Upstash Redis REST).
2. **Generate secrets locally**:
   ```bash
   npm run gen:secrets
   npm run hash:password
   ```
3. **Configure Environment Variables in Vercel**:
   - `DATABASE_URL` — PostgreSQL connection string
   - `APP_ENCRYPTION_KEY` — 32-byte base64 key from `npm run gen:secrets`
   - `SESSION_SECRET` — 32-byte base64 key from `npm run gen:secrets`
   - `ADMIN_EMAIL` — Admin login email
   - `ADMIN_PASSWORD_HASH` — Bcrypt hash from `npm run hash:password` (in Vercel UI, paste the raw `$2b$12$...` hash without `\` escaping; in `.env` files, keep `\$` escaped)
   - `CACHE_DRIVER=upstash`
   - `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`
   - `APP_URL` — Your production URL (e.g. `https://thereisanapp.example.com`)
   - *(Optional)* `PLAUSIBLE_DOMAIN`, `PLAUSIBLE_SCRIPT_URL`, `SENTRY_DSN`
4. **Run database migrations** against your production `DATABASE_URL`:
   ```bash
   DATABASE_URL="postgresql://..." npm run db:migrate
   ```
5. **Deploy to Vercel**: Connect the GitHub repository in Vercel and deploy (no `@vercel/*` packages required).
6. **Verify & Configure Admin**:
   - Visit `/api/health` and confirm `{"status":"ok","db":"connected",...}`.
   - Open `/admin/login`, sign in with `ADMIN_EMAIL` and your password, and go to `/admin/settings`.
   - Add at least one AI provider API key + model (e.g. `gemini` with `gemini-2.5-flash`, `openai` with `gpt-4.1`, or `anthropic`), click **Test**, and save.
   - View usage and cache metrics anytime at `/admin`.

## Docker (Self-Hosting)

Run the full production stack (`app`, `db`, `redis`, `caddy`) locally with HTTP on port 80 (`DOMAIN` unset / localhost):

```bash
cp .env.example .env
# Populate APP_ENCRYPTION_KEY, SESSION_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD_HASH
docker compose up -d db
docker compose -f docker-compose.yml -f docker-compose.migrate.yml run --rm migrate
docker compose up -d --build
curl http://localhost/api/health
```

## Moving from Vercel to a VPS

See [MIGRATION.md](./MIGRATION.md) for the full Vercel → VPS runbook, including:
- Reusing `APP_ENCRYPTION_KEY` and `SESSION_SECRET` so encrypted provider keys remain readable.
- Switching `CACHE_DRIVER=redis` and running explicit migrations via `docker-compose.migrate.yml`.
- Zero-downtime cutover tips: lower DNS TTL ahead of time, verify via `/etc/hosts` before switching DNS, keep Vercel running until traffic drains, and use a short maintenance window for final DB sync/rollback safety.
