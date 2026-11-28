# Vercel → VPS Migration Runbook

This guide walks through migrating **There Is An App** from Vercel (serverless + managed Postgres/Upstash) to a self-hosted VPS using Docker Compose, PostgreSQL, Redis, and Caddy, with minimal downtime and a clean rollback path.

---

## 1. Provision the VPS & Clone the Repository

1. Provision a Linux VPS (Ubuntu 24.04 / Debian 12, 2+ vCPU, 2+ GB RAM) with ports **80** and **443** open in the firewall.
2. Install Docker Engine and the Docker Compose plugin:
   ```bash
   curl -fsSL https://get.docker.com | sh
   sudo usermod -aG docker "$USER"
   ```
3. Clone the repository into `/opt/there-is-an-app`:
   ```bash
   git clone https://github.com/abshwabu/tiaa.git /opt/there-is-an-app
   cd /opt/there-is-an-app
   ```

---

## 2. Copy & Adapt Environment Variables

Copy `.env.example` to `.env` and populate values from your Vercel project settings.

> **CRITICAL:** You MUST reuse the exact same `APP_ENCRYPTION_KEY` and `SESSION_SECRET` from Vercel.
> - `APP_ENCRYPTION_KEY` encrypts all AI & search provider API keys stored in `provider_credentials`. Changing it makes saved API keys unreadable.
> - `SESSION_SECRET` signs admin session cookies.

Update the cache and domain settings for the VPS:

```dotenv
# Point to the VPS Postgres container (or keep your managed DB URL)
DATABASE_URL=postgresql://postgres:STRONG_PASSWORD@db:5432/there_is_an_app
POSTGRES_USER=postgres
POSTGRES_PASSWORD=STRONG_PASSWORD
POSTGRES_DB=there_is_an_app

# Switch from Upstash to local Redis
CACHE_DRIVER=redis
REDIS_URL=redis://redis:6379

# Set your production domain for automatic HTTPS via Caddy
DOMAIN=app.example.com
APP_URL=https://app.example.com

# Reuse these verbatim from Vercel
APP_ENCRYPTION_KEY=...
SESSION_SECRET=...
ADMIN_EMAIL=admin@example.com
# Escape $ as \$ in ADMIN_PASSWORD_HASH
ADMIN_PASSWORD_HASH=\$2b\$12\$...
```

---

## 3. Migrate the Database

**Option A — Move Postgres to the VPS:**

1. Start only `db` first:
   ```bash
   docker compose up -d db
   ```
2. Dump from your old/managed Postgres database:
   ```bash
   pg_dump "$OLD_DATABASE_URL" --no-owner --no-acl | gzip -9 > pre-cutover.sql.gz
   ```
3. Restore into the VPS `db` container:
   ```bash
   ./scripts/restore.sh pre-cutover.sql.gz
   ```

**Option B — Keep your existing managed Postgres:**

Simply keep `DATABASE_URL` pointing to your managed Postgres instance; no dump/restore is needed.

---

## 4. Run Migrations, Start the Stack, and Verify via Hosts Override

1. Run database migrations explicitly (migrations never run automatically on app start):
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.migrate.yml run --rm migrate
   ```
2. Build and start all services (`app`, `db`, `redis`, `caddy`):
   ```bash
   docker compose up -d --build
   ```
3. Check the health endpoint locally on the VPS:
   ```bash
   curl -fsS http://127.0.0.1/api/health
   # Expected: {"status":"ok","db":"connected","redis":"connected"}
   ```
4. **Test via `/etc/hosts` before changing DNS:**
   Add `<VPS_IP> app.example.com` to your local machine's `/etc/hosts` and test:
   - Home page `/` and a streaming search (`POST /api/search` SSE stream).
   - Shareable results page `/results/[searchId]`.
   - Admin login `/admin/login` and `/admin/settings` (verify saved API keys decrypt and test-ping cleanly).

---

## 5. DNS Cutover (Zero-Downtime Tips)

1. **Lower DNS TTL** (e.g., to `60` seconds) at least 24 hours before cutover.
2. **Recommend a brief maintenance window** (2–5 minutes) if moving Postgres to the VPS, perform a final `pg_dump` → `./scripts/restore.sh` so no searches or feedback are lost during cutover.
3. Update your `A` / `AAAA` DNS records to point `DOMAIN` to the VPS IP. Caddy will automatically obtain a Let's Encrypt TLS certificate on the first HTTPS request.
4. **Keep Vercel running** for 24–48 hours until DNS has fully propagated and traffic has drained from Vercel.
5. Enable daily backups via cron on the VPS (see `scripts/backup.sh`):
   ```cron
   0 3 * * * cd /opt/there-is-an-app && ./scripts/backup.sh >> /var/log/tiaa-backup.log 2>&1
   ```

---

## 6. Rollback

If an issue occurs after cutover:

1. Point your DNS `A` / `AAAA` records back to Vercel (with low TTL, traffic shifts back within minutes).
2. **Database sync note:** Any new searches, feedback, or admin settings written to the VPS Postgres while DNS pointed to the VPS will not exist in the old Vercel database unless you sync them back (`pg_dump` from VPS → restore/merge into the old DB). Using a short maintenance window during final cutover or keeping the shared managed DB avoids split-brain writes.
