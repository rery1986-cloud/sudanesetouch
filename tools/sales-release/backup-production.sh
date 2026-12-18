#!/usr/bin/env bash
set -Eeuo pipefail
set +x
umask 077

command -v pg_dump >/dev/null || { echo "المتطلب المفقود: pg_dump (يفضّل إصدار PostgreSQL 17)." >&2; exit 2; }
command -v pg_restore >/dev/null || { echo "المتطلب المفقود: pg_restore." >&2; exit 2; }
command -v python3 >/dev/null || { echo "المتطلب المفقود: python3." >&2; exit 2; }
: "${SUPABASE_PROJECT_REF:?عيّني SUPABASE_PROJECT_REF إلى مرجع المشروع المستهدف قبل التشغيل}"
[[ "$SUPABASE_PROJECT_REF" == "gjoybqpjmiobsoskzlgf" ]] || { echo "رفض احترازي: هذا السكربت مضبوط لنسخة إنتاج Sudanese Touch المحددة فقط." >&2; exit 2; }

read -r -p "اكتبي BACKUP PRODUCTION للتأكيد: " CONFIRM
[[ "$CONFIRM" == "BACKUP PRODUCTION" ]] || { echo "أُلغي النسخ الاحتياطي."; exit 1; }
read -r -s -p "الصقي PostgreSQL connection URI (لن يظهر أثناء الكتابة): " DB_URI
printf '\n'
[[ -n "$DB_URI" ]] || { echo "لم يتم إدخال URI."; exit 2; }

OUT="${BACKUP_DIR:-$PWD/sudanesetouch-backups}/$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$OUT"
chmod 700 "$OUT"
PASSFILE="$(mktemp)"
META="$(mktemp)"
URI_FILE="$(mktemp)"
cleanup() { unset DB_URI; rm -f "$PASSFILE" "$META" "$URI_FILE"; }
trap cleanup EXIT INT TERM
chmod 600 "$PASSFILE" "$META" "$URI_FILE"
printf '%s' "$DB_URI" > "$URI_FILE"
unset DB_URI

python3 - "$URI_FILE" "$PASSFILE" "$SUPABASE_PROJECT_REF" >"$META" <<'PY'
import sys, urllib.parse
uri=open(sys.argv[1],encoding="utf-8").read()
expected=sys.argv[3]
try:
    u=urllib.parse.urlsplit(uri)
    host=u.hostname
    port=u.port or 5432
except ValueError:
    raise SystemExit("Invalid PostgreSQL URI; no credentials were written.")
if u.scheme not in ("postgres","postgresql") or not host or not u.username or not u.password:
    raise SystemExit("Invalid PostgreSQL URI; no credentials were written.")
def dec(v): return urllib.parse.unquote(v or "")
def esc(v): return str(v).replace("\\","\\\\").replace(":","\\:")
db=dec(u.path.lstrip("/")) or "postgres"
user=dec(u.username)
direct_host="db."+expected+".supabase.co"
pooler_user="postgres."+expected
if host != direct_host and not (host.endswith(".pooler.supabase.com") and user == pooler_user):
    raise SystemExit("Connection target does not identify the configured production project; refusing to continue.")
if any("\n" in value or "\r" in value for value in (host,str(port),db,user,dec(u.password))):
    raise SystemExit("Invalid PostgreSQL URI fields; no credentials were written.")
with open(sys.argv[2],"w",encoding="utf-8") as f:
    f.write(":".join(esc(x) for x in (host,port,db,user,dec(u.password)))+"\n")
print(host); print(port); print(db); print(user)
PY
rm -f "$URI_FILE"
mapfile -t CONN < "$META"
[[ "${#CONN[@]}" -eq 4 ]] || { echo "تعذر تحليل الاتصال." >&2; exit 2; }
export PGPASSFILE="$PASSFILE"
export PGCONNECT_TIMEOUT=15
export PGSSLMODE=require
DEST="$OUT/database.dump"

echo "بدء النسخ إلى مجلد محلي محمي: $OUT"
pg_dump --host="${CONN[0]}" --port="${CONN[1]}" --username="${CONN[3]}" --dbname="${CONN[2]}" \
  --no-owner --no-acl --format=custom --verbose \
  --exclude-schema=auth --exclude-schema=storage --exclude-schema=realtime \
  --exclude-schema=extensions --exclude-schema=graphql --exclude-schema=graphql_public \
  --exclude-schema=vault --exclude-schema=cron --exclude-schema=net \
  --exclude-schema=supabase_migrations --exclude-schema=supabase_functions \
  --file="$DEST" 2>"$OUT/pg_dump.log"
chmod 600 "$DEST" "$OUT/pg_dump.log"
pg_restore --list "$DEST" > "$OUT/restore-list.txt"
{
  printf 'project_ref=%s\n' "$SUPABASE_PROJECT_REF"
  printf 'backup_utc=%s\n' "$(date -u +%FT%TZ)"
  printf 'pg_dump_version='; pg_dump --version
  printf 'dump_scope=database excluding Supabase-managed auth/storage/realtime/extensions and listed managed schemas\n'
  printf 'auth_password_hashes=NOT EXPORTED\n'
  printf 'storage_objects=NOT EXPORTED; use export-storage.sh separately\n'
  printf 'project_settings=NOT EXPORTED; follow STORAGE-AUTH-SETTINGS.md\n'
} > "$OUT/manifest.txt"
(
  cd "$OUT"
  sha256sum database.dump restore-list.txt manifest.txt pg_dump.log > SHA256SUMS
)
chmod 600 "$OUT"/*
echo "اكتمل ملف قاعدة البيانات وفحص قائمة الاستعادة. لم تُصدّر Auth أو Storage أو إعدادات المشروع."
echo "تحققي من SHA256SUMS ثم اتبعي RESTORE-VERIFY.md. لا تعتبري النسخة مكتملة قبل استعادة تجريبية."
