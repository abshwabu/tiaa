#!/usr/bin/env bash
set -euo pipefail

# Daily PostgreSQL backup with 7-day retention.
#
# Cron example (runs daily at 03:00):
#   0 3 * * * cd /opt/there-is-an-app && ./scripts/backup.sh >> /var/log/tiaa-backup.log 2>&1

BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${RETENTION_DAYS:-7}"
POSTGRES_USER="${POSTGRES_USER:-postgres}"
POSTGRES_DB="${POSTGRES_DB:-there_is_an_app}"

mkdir -p "$BACKUP_DIR"

TIMESTAMP="$(date -u +"%Y%m%d-%H%M%S")"
OUT_FILE="${BACKUP_DIR}/tiaa-${TIMESTAMP}.sql.gz"

echo "[backup] Dumping database ${POSTGRES_DB} to ${OUT_FILE}..."
docker compose exec -T db pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --no-acl | gzip -9 > "$OUT_FILE"

echo "[backup] Pruning backups older than ${RETENTION_DAYS} days..."
find "$BACKUP_DIR" -type f -name "tiaa-*.sql.gz" -mtime +"$RETENTION_DAYS" -delete

echo "[backup] Done: ${OUT_FILE}"
