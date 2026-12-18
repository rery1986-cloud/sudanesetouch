#!/usr/bin/env bash
set -Eeuo pipefail
set +x
umask 077

command -v rclone >/dev/null || { echo "ثبّتي rclone أولاً." >&2; exit 2; }
: "${SUPABASE_PROJECT_REF:?عيّني مرجع المشروع}"
[[ "$SUPABASE_PROJECT_REF" == "gjoybqpjmiobsoskzlgf" ]] || { echo "رفض احترازي: مرجع المشروع لا يطابق الإنتاج المحدد." >&2; exit 2; }
: "${SUPABASE_S3_ENDPOINT:?عيّني S3 endpoint من إعدادات Storage في Supabase}"
[[ "$SUPABASE_S3_ENDPOINT" == https://* ]] || { echo "يجب أن يبدأ S3 endpoint بـ https://." >&2; exit 2; }
read -r -p "اكتبي EXPORT STORAGE للتأكيد: " CONFIRM
[[ "$CONFIRM" == "EXPORT STORAGE" ]] || exit 1
read -r -s -p "S3 Access Key: " ACCESS_KEY; printf '\n'
read -r -s -p "S3 Secret Key: " SECRET_KEY; printf '\n'
[[ -n "$ACCESS_KEY" && -n "$SECRET_KEY" ]] || { echo "مفتاح S3 غير مكتمل." >&2; exit 2; }

# rclone reads credentials from its process environment; no credential-bearing config file is written.
export RCLONE_CONFIG_ST_TYPE=s3
export RCLONE_CONFIG_ST_PROVIDER=Other
export RCLONE_CONFIG_ST_ENV_AUTH=false
export RCLONE_CONFIG_ST_ACCESS_KEY_ID="$ACCESS_KEY"
export RCLONE_CONFIG_ST_SECRET_ACCESS_KEY="$SECRET_KEY"
export RCLONE_CONFIG_ST_ENDPOINT="$SUPABASE_S3_ENDPOINT"
export RCLONE_CONFIG_ST_ACL=private
unset ACCESS_KEY SECRET_KEY

cleanup() {
  unset RCLONE_CONFIG_ST_ACCESS_KEY_ID RCLONE_CONFIG_ST_SECRET_ACCESS_KEY
}
trap cleanup EXIT INT TERM

DEST="${BACKUP_DIR:-$PWD/sudanesetouch-backups}/storage-$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$DEST"; chmod 700 "$DEST"
for bucket in media chat-images receipts; do
  mkdir -p "$DEST/$bucket"
  rclone copy "st:$bucket" "$DEST/$bucket" --config /dev/null --s3-no-check-bucket --log-level ERROR
done
(
  cd "$DEST"
  find . -type f ! -path './SHA256SUMS' -print0 | sort -z | xargs -0 -r sha256sum > SHA256SUMS
)
chmod 600 "$DEST/SHA256SUMS"
echo "اكتمل تصدير Storage إلى $DEST. تحققي من SHA256SUMS واحفظي المجلد على وسيط مشفر."
