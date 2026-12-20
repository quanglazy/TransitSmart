#!/usr/bin/env bash
# Thử cài đặt sạch theo README mục 8 (cách B: tạo bảng + nạp GTFS) trên MỘT BẢN SAO RIÊNG của dự án,
# với project Compose riêng (mặc định "tsclean", cổng 8090), không đụng tới hệ thống đang chạy.
#
#   bash tests/clean_install.sh <thư-mục-bản-sao>            # cài đặt + chạy bộ API chính
#   bash tests/clean_install.sh <thư-mục-bản-sao> --cleanup  # sau đó xoá container/volume của project tạm
#
# <thư-mục-bản-sao>: một bản clone mới hoặc bản chép các file sẽ đưa lên Git (không có .env, node_modules...).
set -u
COPY="${1:?Cần truyền thư mục bản sao của dự án}"
CLEANUP="${2:-}"
PROJECT="${CLEAN_PROJECT:-tsclean}"
PORT="${CLEAN_PORT:-8090}"
TESTS="$(cd "$(dirname "$0")" && pwd)"
REAL="$(cd "$TESTS/.." && pwd)"
COPY="$(cd "$COPY" && pwd)" || exit 1

if [ "$COPY" = "$REAL" ]; then echo "Không chạy trên thư mục dự án thật; hãy dùng một bản sao."; exit 1; fi
if [ "$PROJECT" = "transitsmart" ]; then echo "Không dùng tên project của hệ thống thật."; exit 1; fi
if [ -f "$COPY/.env" ]; then echo "Bản sao đã có .env; hãy dùng bản sao mới."; exit 1; fi

cd "$COPY" || exit 1
step() { echo; echo "=== $*"; }
DC="${DOCKER_BIN:-docker} compose -p $PROJECT"

step "Bỏ container_name/image cố định trong bản sao để không trùng hệ thống thật"
sed -i '/^\s*container_name:/d; /^\s*image: transitsmart-/d' docker-compose.yml

step "Tạo .env từ .env.example với secret ngẫu nhiên"
cp .env.example .env
rand() { node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"; }
sed -i "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$(rand)/; s/^JWT_SECRET=.*/JWT_SECRET=$(rand)/; s/^JWT_REFRESH_SECRET=.*/JWT_REFRESH_SECRET=$(rand)/; s/^WEB_PORT=.*/WEB_PORT=$PORT/" .env
sed 's/=.*/=<đã đặt>/' .env

step "docker compose up -d postgres redis"
$DC up -d postgres redis 2>&1 | tail -3
for i in $(seq 1 30); do $DC ps postgres --format '{{.Health}}' | grep -qx healthy && break; sleep 2; done

step "Tạo bảng và nạp GTFS (README mục 8, cách B)"
$DC exec -T postgres sh -c 'psql -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < TransitSmart_Backend/db_migration/db_table && echo "db_table OK"
for f in stops routes trips stopTimes; do
  $DC exec -T -e PGCLIENTENCODING=UTF8 postgres sh -c 'psql -q -v ON_ERROR_STOP=1 -1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < "TransitSmart_Backend/db_migration/db_data/$f.sql" && echo "$f OK"
done
$DC exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -c "select (select count(*) from users),(select count(*) from stops),(select count(*) from routes),(select count(*) from trips),(select count(*) from stop_times)"'

step "docker compose up -d --build"
$DC up -d --build 2>&1 | grep -E "Built|Started|Healthy|ERROR|error" | tail -12
for i in $(seq 1 60); do n=$($DC ps --format '{{.Health}}' | grep -cx healthy); [ "$n" = 5 ] && break; sleep 3; done
$DC ps --format '{{.Service}} {{.Status}}'

step "Tạo admin (README mục 9) với mật khẩu ngẫu nhiên, chỉ dùng cho lần thử này"
export ADMIN_EMAIL="admin-clean-$(date +%s)@example.com"
export ADMIN_PASSWORD="Clean-$(rand)"
$DC exec -T -e ADMIN_EMAIL="$ADMIN_EMAIL" -e ADMIN_PASSWORD="$ADMIN_PASSWORD" backend node scripts/create-admin.js 2>&1 | grep -v dotenv

step "Chạy bộ API chính trên bản cài sạch"
BASE_URL="http://127.0.0.1:$PORT" PROJECT_DIR="$COPY" COMPOSE_PROJECT="$PROJECT" node "$TESTS/api/core_api.test.mjs"

if [ "$CLEANUP" = "--cleanup" ]; then
  step "Dọn project tạm $PROJECT (chỉ container, volume, image của project này)"
  $DC down -v --rmi local
fi
