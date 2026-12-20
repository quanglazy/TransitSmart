#!/usr/bin/env bash
# Chạy toàn bộ bộ kiểm thử với bản Docker đang chạy (mặc định http://127.0.0.1:8080).
# Cần: Node.js >= 22, Docker, Chrome/Chromium; biến môi trường ADMIN_EMAIL và ADMIN_PASSWORD.
# Lưu ý: bộ "routing_down" tạm dừng container routing rồi bật lại;
#        bộ "restart" chạy docker compose restart và docker compose down/up (KHÔNG dùng -v, dữ liệu được giữ).
set -u
cd "$(dirname "$0")"
: "${ADMIN_EMAIL:?Cần đặt ADMIN_EMAIL}" "${ADMIN_PASSWORD:?Cần đặt ADMIN_PASSWORD}"
OUT="${TEST_OUTPUT_DIR:-output}/logs"
mkdir -p "$OUT"
PROJECT="${COMPOSE_PROJECT:-transitsmart}"
dc() { (cd .. && "${DOCKER_BIN:-docker}" compose -p "$PROJECT" "$@"); }
# Giới hạn tìm đường của khách là 10 lần/phút: nghỉ giữa các bộ để không bị 429
pause() { sleep "${PAUSE_SECONDS:-60}"; }

node static/i18n_audit.cjs            > "$OUT/00_i18n_audit.log" 2>&1
node api/ors_mock.test.cjs            > "$OUT/00_ors_mock.log" 2>&1   # ORS bằng mock, không tốn hạn mức
node api/core_api.test.mjs            > "$OUT/01_core_api.log" 2>&1;      pause
node api/multistop_api.test.mjs       > "$OUT/02_multistop_api.log" 2>&1; pause
node ui/core_ui.test.mjs              > "$OUT/03_core_ui.log" 2>&1;       pause
node ui/multistop_ui.test.mjs         > "$OUT/04_multistop_ui.log" 2>&1;  pause
# Phạm vi đi bộ (Ngắn / Cân bằng / Mở rộng); bộ UI chặn /api/ors trong trình duyệt nên không tốn hạn mức ORS
node api/walking_mode_api.test.mjs    > "$OUT/04a_walking_mode_api.log" 2>&1;          pause
node ui/walking_mode_ui.test.mjs      > "$OUT/04b_walking_mode_ui.log" 2>&1;           pause
node ui/walking_history_favorites.test.mjs > "$OUT/04c_walking_history_favorites.log" 2>&1; pause
node ui/layout_ui.test.mjs            > "$OUT/04d_layout_ui.log" 2>&1;    pause   # bố cục toàn màn hình, form thu gọn, thanh điều hướng
node api/admin_delete_history.test.mjs > "$OUT/04e_admin_delete_history.log" 2>&1  # đặt REDIS_DOWN_TEST=1 để thử cả khi Redis dừng
node ui/distance_ui.test.mjs          > "$OUT/04f_distance_ui.log" 2>&1;  pause   # tổng quãng đường ước tính; ORS bị chặn hoặc giả lập
node ui/ors_map_ui.test.mjs fallback-mock > "$OUT/04g_ors_fallback_mock.log" 2>&1; pause   # Backend thiếu ORS key (503 giả lập), không gọi ORS thật
node ui/i18n_walk.test.mjs            > "$OUT/05_i18n_walk.log" 2>&1;     pause

# FastAPI ngừng hoạt động: các chức năng khác vẫn chạy, tìm đường báo lỗi rõ ràng
dc stop routing                                   > "$OUT/06_routing_down.log" 2>&1
node api/routing_down_api.test.mjs down          >> "$OUT/06_routing_down.log" 2>&1
node ui/routing_down_core_ui.test.mjs            >> "$OUT/06_routing_down.log" 2>&1
node ui/routing_down_multistop_ui.test.mjs       >> "$OUT/06_routing_down.log" 2>&1
dc start routing                                 >> "$OUT/06_routing_down.log" 2>&1
for i in $(seq 1 30); do dc ps routing --format '{{.Health}}' | grep -qx healthy && break; sleep 2; done
node api/routing_down_api.test.mjs up            >> "$OUT/06_routing_down.log" 2>&1

node ui/nominatim.test.mjs            > "$OUT/07_nominatim.log" 2>&1;     pause
node docker/restart.test.mjs          > "$OUT/08_restart.log" 2>&1

echo "== Tóm tắt =="
grep -h "TỔNG\|^FAIL\|Thiếu" "$OUT"/*.log
echo "Tổng số FAIL: $(grep -h '^FAIL' "$OUT"/*.log | wc -l)"
grep -q "^console errors: \[\]" "$OUT/05_i18n_walk.log" || echo "CẢNH BÁO: i18n_walk có lỗi console, xem $OUT/05_i18n_walk.log"
grep -h '"uiStringsInVietnamese":\["' "$OUT/05_i18n_walk.log" | cut -c1-160 | sed 's/^/Kiểm tra chữ chưa dịch (có thể là dữ liệu người dùng): /'
