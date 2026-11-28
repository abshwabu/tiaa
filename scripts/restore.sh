#!/usr/bin/env bash
set -euo pipefail

# Restore a PostgreSQL backup created by scripts/backup.sh.
# Usage: ./scripts/restore.sh ./backups/tiaa-20261128-030000.sql.gz

if [ $# -lt 1 ]; then
  echo "Usage: $0 <backup-file.sql.gz|backup-file.sql>" >&2
  exit 1
fi

BACKUP_FILE="$1"
if [ ! -f "$BACKUP_FILE" ]; then
  echo "Error: Backup file not found: $BACKUP_FILE" >&2
  exit 1
fi

POSTGRES_USER="${POSTGRES_USER:-postgres}"
POSTGRES_DB="${POSTGRES_DB:-there_is_an_app}"

echo "[restore] Restoring ${BACKUP_FILE} into database ${POSTGRES_DB}..."
if [[ "$BACKUP_FILE" == *.gz ]]; then
  gunzip -c "$BACKUP_FILE" | docker compose exec -T db psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1
else
  docker compose exec -T db psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 < "$BACKUP_FILE"
fi

echo "[restore] Restore complete."
