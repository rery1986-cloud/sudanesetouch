#!/usr/bin/env bash
set -Eeuo pipefail
trap 'rc=$?; echo "FAIL: credential smoke test stopped at line $LINENO (exit $rc)" >&2; exit "$rc"' ERR
set +x
umask 077

ROOT="$(git rev-parse --show-toplevel)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT INT TERM
mkdir -p "$TMP/bin"
chmod 700 "$TMP" "$TMP/bin"

cat > "$TMP/bin/pg_dump" <<'SH'
#!/usr/bin/env bash
set -Eeuo pipefail
if [[ "${1:-}" == "--version" ]]; then echo "pg_dump (PostgreSQL) 17.test"; exit 0; fi
[[ "${PGSSLMODE:-}" == "require" ]]
[[ -f "${PGPASSFILE:?}" ]]
[[ "$(stat -c '%a' "$PGPASSFILE")" == "600" ]]
grep -Fq "$TEST_EXPECT_SECRET" "$PGPASSFILE"
printf '%s' "$PGPASSFILE" > "$TEST_PASSFILE_CAPTURE"
out=""
for arg in "$@"; do [[ "$arg" == --file=* ]] && out="${arg#--file=}"; done
[[ -n "$out" ]]
printf 'synthetic dump fixture\n' > "$out"
printf 'synthetic pg_dump completed\n' >&2
SH
cat > "$TMP/bin/pg_restore" <<'SH'
#!/usr/bin/env bash
set -Eeuo pipefail
[[ "${1:-}" == "--list" ]]
printf 'synthetic archive listing\n'
SH
cat > "$TMP/bin/rclone" <<'SH'
#!/usr/bin/env bash
set -Eeuo pipefail
[[ "${1:-}" == "copy" ]]
[[ -n "${RCLONE_CONFIG_ST_ACCESS_KEY_ID:-}" ]]
[[ -n "${RCLONE_CONFIG_ST_SECRET_ACCESS_KEY:-}" ]]
[[ "${4:-}" == "--config" && "${5:-}" == "/dev/null" ]]
mkdir -p "$3"
printf 'synthetic storage object\n' > "$3/object.txt"
SH
chmod 700 "$TMP/bin/"*

DUMMY_SECRET="CI-DUMMY-SECRET-NOT-A-CREDENTIAL"
URI="postgresql://postgres:${DUMMY_SECRET}@db.gjoybqpjmiobsoskzlgf.supabase.co:5432/postgres?sslmode=require"
export TEST_EXPECT_SECRET="$DUMMY_SECRET"
export TEST_PASSFILE_CAPTURE="$TMP/passfile-path"
OUT="$TMP/backup"
mkdir -p "$OUT"

printf 'BACKUP PRODUCTION\n%s\n' "$URI" |
  env PATH="$TMP/bin:$PATH" SUPABASE_PROJECT_REF=gjoybqpjmiobsoskzlgf BACKUP_DIR="$OUT" \
  bash "$ROOT/tools/sales-release/backup-production.sh" > "$TMP/backup.stdout" 2>&1

if ! compgen -G "$OUT/*/database.dump" >/dev/null; then
  echo "FAIL: backup dump file was not created; sanitized script output follows:" >&2
  sed "s/$DUMMY_SECRET/[REDACTED]/g" "$TMP/backup.stdout" >&2
  find "$OUT" -maxdepth 3 -type f -print >&2
  exit 1
fi
CHECKSUM_FILE="$(find "$OUT" -mindepth 2 -maxdepth 2 -type f -name SHA256SUMS -size +0c -print -quit)"
[[ -n "$CHECKSUM_FILE" ]]
! grep -R -F "$DUMMY_SECRET" "$TMP/backup.stdout" "$OUT"
PASSFILE_PATH="$(cat "$TEST_PASSFILE_CAPTURE")"
[[ ! -e "$PASSFILE_PATH" ]]
(
  cd "$OUT"/*
  sha256sum -c SHA256SUMS >/dev/null
)
echo "PASS: synthetic PostgreSQL backup flow kept credentials out of output and removed its temporary passfile."

STORAGE_OUT="$TMP/storage"
printf 'EXPORT STORAGE\nDUMMY-S3-ACCESS\nDUMMY-S3-SECRET\n' |
  env PATH="$TMP/bin:$PATH" SUPABASE_PROJECT_REF=gjoybqpjmiobsoskzlgf \
  SUPABASE_S3_ENDPOINT=https://gjoybqpjmiobsoskzlgf.storage.supabase.co/storage/v1/s3 \
  BACKUP_DIR="$STORAGE_OUT" bash "$ROOT/tools/sales-release/export-storage.sh" > "$TMP/storage.stdout" 2>&1

STORAGE_DIR="$(find "$STORAGE_OUT" -mindepth 1 -maxdepth 1 -type d -name 'storage-*' -print -quit)"
[[ -n "$STORAGE_DIR" ]]
! grep -R -E 'DUMMY-S3-ACCESS|DUMMY-S3-SECRET' "$TMP/storage.stdout" "$STORAGE_DIR"
(
  cd "$STORAGE_DIR"
  sha256sum -c SHA256SUMS >/dev/null
  ! grep -q 'SHA256SUMS' SHA256SUMS
)
echo "PASS: synthetic Storage export kept credentials out of output and checksums are valid."

echo "PASS: backup/storage secret-handling smoke tests (synthetic credentials only; no real backup or cloud access)."
