# Kiểm thử TransitSmart

Các kịch bản kiểm thử nghiệm thu, dùng lại được trên máy khác. Chỉ cần Node.js ≥ 22 (có sẵn `fetch`, `WebSocket`); không cài thêm thư viện. Kiểm thử giao diện điều khiển Chrome/Chromium ở chế độ headless.

## Cấu trúc

| Thư mục / file | Nội dung |
|---|---|
| `lib/env.mjs` | Cấu hình chung: URL, đường dẫn dự án, Docker, Chrome, tài khoản admin (lấy từ biến môi trường), ảnh PNG thử nghiệm, hàm tạo người dùng/admin tạm |
| `static/i18n_audit.cjs` | Kiểm tra tĩnh: key dịch bị thiếu trong VI/EN/JA, chuỗi tiếng Việt viết cứng |
| `api/core_api.test.mjs` | Đăng ký/đăng nhập, JWT và refresh, phân quyền, CRUD điểm dừng/tuyến, tra cứu, lịch sử, yêu thích, đánh giá, ảnh đại diện, giới hạn tốc độ |
| `api/multistop_api.test.mjs` | Hành trình nhiều điểm A→C→B, A→C→D→B |
| `api/routing_down_api.test.mjs` | Hành vi khi FastAPI dừng (`down`) và chạy lại (`up`) |
| `ui/core_ui.test.mjs` | Giao diện: ngôn ngữ, tìm đường, ba tiêu chí, bản đồ, lịch sử, yêu thích, hồ sơ, ảnh đại diện, trang quản trị, responsive |
| `ui/multistop_ui.test.mjs` | Giao diện hành trình nhiều điểm, đổi thứ tự, thời gian dừng; điểm dừng gần: lúc 08:00 (có chuyến) và 23:50 (hết chuyến) với response do chính controller `/api/nearby` của Backend tạo ra ở giờ cố định (`lib/nearby_at.cjs`, dữ liệu GTFS thật), và API thật ở giờ hiện tại |
| `api/walking_mode_api.test.mjs` | Phạm vi đi bộ `strict`/`balanced`/`flexible` (300/500/1.000 m): mọi đoạn đi bộ đúng giới hạn, chuyển tuyến ≤ 300 m, không truyền tham số = `flexible`, tham số sai → 400, không tìm được + gợi ý, đi bộ trực tiếp, 1–2 điểm trung gian; ghi bảng so sánh vào `output/walking_mode/comparison.json` |
| `ui/walking_mode_ui.test.mjs` | Giao diện chọn phạm vi đi bộ và "Sắp xếp theo": mặc định Cân bằng, tự tìm lại khi đổi, bấm liên tục, request cũ không ghi đè, không tìm được, nhiều điểm, trang `/map` (bộ kiểm thử chèn giờ 08:00 vào request vì trang này tìm theo giờ hiện tại; riêng trường hợp 21:00 kiểm tra thông báo NO_CONNECTION thật từ backend), VI/EN/JA, di động (chặn `/api/ors` trong trình duyệt, không tốn hạn mức) |
| `ui/walking_history_favorites.test.mjs` | Lưu/khôi phục phạm vi đi bộ trong lịch sử, sessionStorage và yêu thích; dữ liệu cũ chưa có `walkingMode` được hiểu là Mở rộng. Khi mở mục lịch sử, bộ test chờ response của chính lần tìm đó rồi mới đọc kết quả |
| `ui/layout_ui.test.mjs` | Bố cục trang tìm lộ trình: không footer, không cuộn toàn trang, một vùng cuộn; form thu gọn/mở rộng không mất dữ liệu và không gửi request; thoát chế độ chọn điểm khi tìm; nhãn "Tổng thời gian hành trình"; thanh điều hướng với tên dài ở 768–1400 px và VI/EN/JA; footer gọn ở trang thường (chặn `/api/ors`, Nominatim giả) |
| `ui/distance_ui.test.mjs` | Tổng quãng đường ước tính: giá trị trên thẻ, trang chi tiết và yêu thích khớp với cách tính lại độc lập từ response gốc của API; ba phạm vi, ba tiêu chí sắp xếp, 1–2 điểm trung gian và đảo thứ tự, không tìm được, yêu thích cũ thiếu dữ liệu ("Chưa có dữ liệu quãng đường"), VI/EN/JA, desktop/tablet/mobile. Theo đường phố (ORS giả lập trong trình duyệt, distance = 1,37 × độ dài các điểm gửi lên): hiện số theo điểm dừng trước khi ORS trả về, cập nhật đúng phương án đang vẽ, không request ORS bổ sung, cache, chuyển nhanh giữa các phương án, tìm mới/đảo điểm trung gian, thiếu một đoạn, response không có distance, lỗi 503, yêu thích; tablet 820 × 1180 và mobile 390 × 844 với cả hai nguồn (danh sách, chi tiết, chú thích nguồn, không tràn chữ) |
| `api/admin_delete_history.test.mjs` | Admin xoá tài khoản thì xoá khoá `search_history:<id>` của đúng tài khoản đó, không đụng lịch sử người khác; `REDIS_DOWN_TEST=1`: dừng/khởi động lại container redis để kiểm tra xoá tài khoản vẫn thành công và không bị treo (cần `ADMIN_EMAIL`/`ADMIN_PASSWORD`) |
| `ui/routing_down_*_ui.test.mjs` | Giao diện khi FastAPI dừng |
| `ui/i18n_walk.test.mjs` | Đi qua các trang ở EN/JA, tìm chữ chưa dịch và lỗi console |
| `ui/nominatim.test.mjs` | Gợi ý địa điểm (cần Internet) |
| `api/ors_mock.test.cjs` | OpenRouteService bằng **mock** (không gọi API thật, không cần Docker): endpoint HeiGIT, header key, chia >50 điểm, cache, giới hạn lượt gọi, các lỗi 401/403/429/timeout/mất mạng/không có đường/geometry lỗi, key không xuất hiện trong log |
| `ui/ors_map_ui.test.mjs` | Bản đồ dùng ORS trên Docker (**gọi ORS thật, ~30 lượt; không chạy lặp lại**): `before` chỉ chụp ảnh, `after` kiểm thử đầy đủ, `fallback` khi Backend không có/sai `ORS_API_KEY`; `fallback-mock` như `fallback` nhưng không cần sửa `.env`: trình duyệt nhận response 503 `ORS_NOT_CONFIGURED` giả lập, không gọi ORS (có trong `run_all.sh`); chế độ này kiểm tra thêm việc rời trang 0/100/200 ms sau khi bản đồ tự căn khung (trang chủ, điểm dừng gần) không gây lỗi Leaflet. Các chế độ còn lại không có trong `run_all.sh` để tránh tốn hạn mức |
| `docker/restart.test.mjs` | `docker compose restart` và `down`/`up` (không `-v`): dữ liệu còn nguyên |
| `dev/dev_mode.test.mjs` | Chế độ dev (Vite 5173 + Backend 4000): tải lại trang hồ sơ, refresh token, ảnh đại diện |
| `run_all.sh` | Chạy toàn bộ với bản Docker |
| `clean_install.sh` | Cài đặt sạch theo README mục 8 trên một bản sao riêng, rồi chạy bộ API |

## Biến môi trường

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | (bắt buộc) | Tài khoản admin của môi trường đang kiểm thử, dùng để dọn dữ liệu thử |
| `BASE_URL` | `http://127.0.0.1:8080` | Địa chỉ bản Docker |
| `DEV_APP_URL`, `DEV_API_URL` | `http://127.0.0.1:5173`, `http://127.0.0.1:4000/api` | Chế độ dev |
| `COMPOSE_PROJECT` | `transitsmart` | Tên project Docker Compose |
| `DOCKER_BIN` | `docker` | Đường dẫn Docker CLI nếu không có trong PATH |
| `CHROME_PATH` | tự tìm | Đường dẫn Chrome/Chromium |
| `TEST_OUTPUT_DIR` | `tests/output` | Nơi lưu log, `result.json`, ảnh chụp màn hình (đã `.gitignore`); đường dẫn tương đối được đổi thành tuyệt đối |

Không ghi mật khẩu vào file. Ví dụ (Git Bash):

```bash
read -p "Email admin: " ADMIN_EMAIL; read -s -p "Mật khẩu: " ADMIN_PASSWORD; export ADMIN_EMAIL ADMIN_PASSWORD
node tests/api/core_api.test.mjs
bash tests/run_all.sh
```

## Dữ liệu thử

- Mỗi kịch bản tự tạo tài khoản thử (`test-...@example.com`, mật khẩu ngẫu nhiên), ảnh đại diện PNG 1×1 và dữ liệu có tiền tố `TEST_`, rồi tự xoá khi kết thúc. Không dùng tài khoản hay ảnh của người dùng thật.
- Admin tạm cho phép thử "admin tự xoá chính mình" được tạo bằng `scripts/create-admin.js` với mật khẩu ngẫu nhiên và bị xoá ngay trong bài thử.
- Lịch sử tìm kiếm của tài khoản thử nằm trong Redis và tự hết hạn sau 2 giờ.
- Nếu một kịch bản dừng giữa chừng, tài khoản thử có thể còn lại: xoá ở trang **Quản lý người dùng**.

## Lưu ý

- Giới hạn tìm đường của khách là 10 lần/phút; `run_all.sh` nghỉ 60 giây giữa các bộ (`PAUSE_SECONDS`).
- Kiểm tra "tên tuyến ở điểm dừng gần" chỉ chạy trong giờ có chuyến (06:30–22:03 giờ Việt Nam); ngoài khung giờ sẽ báo `SKIP`.
- `docker/restart.test.mjs` khởi động lại toàn bộ container: không chạy khi đang demo.
- `clean_install.sh` từ chối chạy trên thư mục dự án thật hoặc với project `transitsmart`; tuỳ chọn `--cleanup` chỉ xoá container/volume/image của project tạm.
