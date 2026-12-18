#!/usr/bin/env bash
set -Eeuo pipefail
set +x
umask 077
command -v rclone >/dev/null || { echo "ثبّتي rclone أولاً." >&2; exit 2; }
: "${SUPABASE_PROJECT_REF:?عيّني مرجع المشروع}"
[[ "$SUPABASE_PROJECT_REF" == "gjoybqpjmiobsoskzlgf" ]] || { echo "رفض احترازي: مرجع المشروع لا يطابق الإنتاج المحدد." >&2; exit 2; }
read -r -p "اكتبي EXPORT STORAGE للتأكيد: " CONFIRM
[[ "$CONFIRM" == "EXPORT STORAGE" ]] || exit 1
read -r -s -p "S3 Access Key: " ACCESS_KEY; printf '\n'
read -r -s -p "S3 Secret Key: " SECRET_KEY; printf '\n'
: "${SUPABASE_S3_ENDPOINT:?عيّني S3 endpoint من إعدادات Storage في Supabase}"
CFG="$(mktemp)"; trap 'unset ACCESS_KEY SECRET_KEY; rm -f "$CFG"' EXIT INT TERM
chmod 600 "$CFG"
cat > "$CFG" <<EOF
[st]
type = s3
provider = Other
env_auth = false
access_key_id = $ACCESS_KEY
secret_access_key = $SECRET_KEY
endpoint = $SUPABASE_S3_ENDPOINT
acl = private
EOF
unset ACCESS_KEY SECRET_KEY
DEST="${BACKUP_DIR:-$PWD/sudanesetouch-backups}/storage-$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$DEST"; chmod 700 "$DEST"
for bucket in media chat-images receipts; do
  mkdir -p "$DEST/$bucket"
  rclone copy "st:$bucket" "$DEST/$bucket" --config "$CFG" --s3-no-check-bucket --log-level ERROR
done
(
  cd "$DEST"
  find . -type f -print0 | sort -z | xargs -0 -r sha256sum > SHA256SUMS
)
chmod 600 "$DEST/SHA256SUMS"
echo "تم تصدير كائنات Storage إلى $DEST. تحققي من البصمات، ثم خزّني المجلد في وسيط مشفر منفصل."
