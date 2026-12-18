#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "شغّلي السكربت من داخل نسخة Git للمشروع." >&2; exit 2; }
cd "$ROOT"
BRANCH="$(git branch --show-current)"
[[ "$BRANCH" == "sales-management" ]] || { echo "مرفوض: الفرع الحالي ليس sales-management." >&2; exit 2; }

MIGRATIONS=(
  supabase/migrations/20261218000000_sales_management.sql
  supabase/migrations/20261218000001_sales_orders_items.sql
  supabase/migrations/20261218000002_sales_capture_review.sql
  supabase/migrations/20261218000003_sales_history_reporting.sql
  supabase/migrations/20261218000004_sales_multiline_catalog_reports.sql
)
for f in "${MIGRATIONS[@]}" tools/sales-release/fixture.sql tools/sales-release/sales-integration.sql; do
  [[ -s "$f" ]] || { echo "ملف مطلوب غير موجود: $f" >&2; exit 2; }
done

command -v docker >/dev/null || { echo "Docker غير مثبت. ثبّتي Docker Desktop أو Docker Engine ثم أعيدي الأمر." >&2; exit 2; }
docker info >/dev/null 2>&1 || { echo "Docker موجود لكنه غير مشغّل أو لا يمكن الوصول إليه." >&2; exit 2; }

IMAGE="${POSTGRES_TEST_IMAGE:-postgres:17-alpine}"
NAME="sudanesetouch-sales-test-$$"
cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT INT TERM

echo "إنشاء PostgreSQL محلي معزول (network=none)، بلا منافذ منشورة وبلا أي اتصال خارجي..."
docker run -d --name "$NAME" --network none --tmpfs /var/lib/postgresql/data:rw,noexec,nosuid,size=512m \
  -e POSTGRES_PASSWORD='local-only-test-password' -e POSTGRES_DB=sales_test "$IMAGE" >/dev/null
for _ in $(seq 1 60); do
  if docker exec "$NAME" pg_isready -U postgres -d sales_test >/dev/null 2>&1; then break; fi
  sleep 1
done
docker exec "$NAME" pg_isready -U postgres -d sales_test >/dev/null

echo "تهيئة قاعدة الاختبار الوهمية..."
docker exec -i "$NAME" psql -X -v ON_ERROR_STOP=1 -U postgres -d sales_test < tools/sales-release/fixture.sql

for f in "${MIGRATIONS[@]}"; do
  echo "تطبيق $f"
  docker exec -i "$NAME" psql -X -v ON_ERROR_STOP=1 -U postgres -d sales_test -f "/workspace/$f" 2>/dev/null && continue
  # Files are mounted read-only at /workspace; rerun with the host path mount if this script's root path differs.
  echo "فشل تطبيق $f. راجعي مخرجات PostgreSQL أعلاه." >&2
  exit 1
done

echo "تشغيل اختبارات التكامل..."
docker exec -i "$NAME" psql -X -v ON_ERROR_STOP=1 -U postgres -d sales_test < tools/sales-release/sales-integration.sql
echo "اكتملت اختبارات SQL على PostgreSQL محلي مؤقت. سيُحذف الحاوي تلقائياً."
