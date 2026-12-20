# TransitSmart – Triển khai bằng Docker

TransitSmart là website tra cứu và tìm lộ trình xe buýt Hà Nội. Toàn bộ hệ thống được khởi động bằng một lệnh `docker compose up -d --build` và chỉ dùng trên máy cục bộ (localhost).

## 1. Kiến trúc

```
Trình duyệt ──► http://localhost:8080
                    │
              ┌─────▼──────┐   /api/*, /assets/avatar/*   ┌────────────┐
              │  frontend  │ ───────────────────────────► │  backend   │
              │  (Nginx)   │                              │ (Express)  │
              └────────────┘                              └─┬───┬────┬─┘
                                                            │   │    │ POST /find_route, /reload
                                     ┌──────────────────────┘   │    ▼
                                     ▼                          ▼  ┌────────────┐
                               ┌──────────┐              ┌───────┐ │  routing   │
                               │ postgres │ ◄────────────│ redis │ │ (FastAPI)  │
                               └──────────┘   (routing   └───────┘ └─────┬──────┘
                                     ▲         đọc GTFS)                 │
                                     └───────────────────────────────────┘
```

Chỉ container `frontend` publish cổng ra máy host (`127.0.0.1:8080`). Các container còn lại chỉ giao tiếp với nhau trong mạng Docker nội bộ `transitsmart_default` bằng tên service (`postgres`, `redis`, `routing`, `backend`).

| Container | Image / Dockerfile | Vai trò | Cổng |
|---|---|---|---|
| `transitsmart-frontend` | `TransitSmart_Frontend/Dockerfile` (build bằng Node 22, phục vụ bằng Nginx) | Phục vụ giao diện React đã build; chuyển tiếp `/api/` và `/assets/avatar/` tới backend | `127.0.0.1:8080 → 80` |
| `transitsmart-backend` | `TransitSmart_Backend/Dockerfile` (Node 22) | REST API Express, xác thực JWT, Prisma, lưu ảnh đại diện | chỉ nội bộ `4000` |
| `transitsmart-routing` | `TransitSmart_Routing/Dockerfile` (Python 3.12) | Dịch vụ FastAPI tìm đường bằng RAPTOR, kể cả `POST /reload` nội bộ | chỉ nội bộ `8000` |
| `transitsmart-postgres` | `postgres:16-alpine` | Cơ sở dữ liệu (người dùng, tuyến, điểm dừng, lịch trình GTFS, lộ trình đã lưu, đánh giá) | không publish |
| `transitsmart-redis` | `redis:7-alpine` (bật AOF) | Refresh token, lịch sử tìm kiếm, bộ đếm giới hạn tốc độ | không publish |

Volume lưu dữ liệu bền vững:

| Volume | Gắn vào | Nội dung |
|---|---|---|
| `transitsmart_postgres_data` | `/var/lib/postgresql/data` | Dữ liệu PostgreSQL |
| `transitsmart_redis_data` | `/data` | `dump.rdb` và `appendonlydir` của Redis |
| `transitsmart_avatar_data` | `/app/uploads/avatar` của backend | Ảnh đại diện người dùng tải lên |

Thứ tự khởi động: `postgres` → `routing`; `postgres` + `redis` + `routing` → `backend` → `frontend`. Mỗi bước chỉ bắt đầu khi service phụ thuộc đã qua healthcheck (`depends_on: condition: service_healthy`).

## 2. Biến môi trường

Docker Compose đọc file `.env` ở thư mục gốc. Tạo file này từ mẫu rồi điền giá trị thật:

```bash
cp .env.example .env
```

| Biến | Ý nghĩa |
|---|---|
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | Tên database, tài khoản và mật khẩu PostgreSQL. Backend và routing tự ghép `DATABASE_URL` với host `postgres` |
| `POSTGRES_PORT`, `REDIS_PORT` | Cổng publish ra host, chỉ dùng ở chế độ dev (`docker-compose.dev.yml`) |
| `JWT_SECRET`, `JWT_REFRESH_SECRET` | Khóa ký access token và refresh token (bắt buộc, chuỗi ngẫu nhiên dài) |
| `JWT_EXPIRES_IN`, `JWT_REFRESH_EXPIRES_IN` | Thời hạn token, mặc định `15m` và `7d` |
| `ORS_API_KEY` | Khóa OpenRouteService của HeiGIT (không bắt buộc). Chỉ container `backend` nhận biến này; Frontend không bao giờ thấy key. Để trống thì bản đồ vẽ đường nối thẳng ước tính (xem mục 10.1) |
| `WEB_PORT` | Cổng truy cập website trên host, mặc định `8080` |

Các biến nội bộ (`REDIS_URL=redis://redis:6379`, `ROUTING_API_URL=http://routing:8000`, `AVATAR_DIR`) được khai báo cố định trong `docker-compose.yml`. Frontend gọi API bằng đường dẫn tương đối `/api/...` nên không cần cấu hình URL backend và không phát sinh CORS.

File `.env` đã nằm trong `.gitignore`; không commit file này.

## 3. Khởi động

Yêu cầu: Docker Desktop (Docker Engine + Docker Compose v2).

```bash
cd TransitSmart   # thư mục gốc của dự án
docker compose up -d --build
```

Mở trình duyệt tại <http://localhost:8080>.

Lần đầu trên máy mới, database còn trống: xem mục 8 để tạo bảng và nạp dữ liệu.

## 4. Dừng và khởi động lại

```bash
docker compose stop              # dừng, giữ nguyên container
docker compose start             # chạy lại
docker compose restart backend   # khởi động lại một service
docker compose down              # xóa container và mạng, GIỮ volume
docker compose up -d             # tạo lại container từ image đã build
docker compose up -d --build     # build lại sau khi sửa mã nguồn
```

**Không dùng** `docker compose down -v` hoặc `docker volume rm`: hai lệnh này xóa volume, làm mất toàn bộ database, Redis và ảnh đại diện.

## 5. Xem log và kiểm tra trạng thái

```bash
docker compose ps                         # trạng thái và healthcheck
docker compose logs -f backend            # theo dõi log một service
docker compose logs --tail 100 routing
docker compose exec backend wget -qO- http://127.0.0.1:4000/health
docker compose exec routing python -c "import urllib.request;print(urllib.request.urlopen('http://127.0.0.1:8000/health').read().decode())"
docker compose exec postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "select count(*) from users"'
```

Log của backend không chứa `userId`, tọa độ hay nội dung tìm kiếm; log truy cập chỉ ghi phương thức, đường dẫn (không kèm query string), mã trạng thái và thời gian xử lý.

Khi admin thêm, sửa hoặc xóa tuyến/điểm dừng, backend tự gọi `POST http://routing:8000/reload` trong mạng nội bộ để FastAPI nạp lại dữ liệu; endpoint này không truy cập được từ máy host.

## 6. Sao lưu và khôi phục

Sao lưu (chạy ở thư mục gốc, thay `<ngày>` bằng ngày hiện tại):

```bash
mkdir -p backups/<ngày>
docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > backups/<ngày>/postgres.dump
docker compose exec redis redis-cli save
docker compose cp redis:/data backups/<ngày>/redis-data
docker compose cp backend:/app/uploads/avatar backups/<ngày>/avatar
```

Khôi phục PostgreSQL từ bản dump (ghi đè dữ liệu hiện có, cần cân nhắc trước khi chạy):

```bash
docker compose exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists' < backups/<ngày>/postgres.dump
```

Khôi phục ảnh đại diện:

```bash
docker compose cp backups/<ngày>/avatar/. backend:/app/uploads/avatar/
```

Thư mục `backups/` nằm trong `.gitignore`.

## 7. Chạy chế độ phát triển (dev) như trước

Ở chế độ dev, chỉ PostgreSQL và Redis chạy trong Docker, kèm cổng publish ra `127.0.0.1` nhờ file `docker-compose.dev.yml`:

```bash
docker compose stop frontend backend routing
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres redis
```

Sau đó chạy ba dự án như cũ, mỗi dự án dùng `.env` riêng (xem `.env.example` của từng thư mục):

```bash
# FastAPI
cd TransitSmart_Routing && .venv\Scripts\activate && uvicorn app.main:app --host 127.0.0.1 --port 8000
# Backend
cd TransitSmart_Backend && npm run dev
# Frontend (Vite chuyển tiếp /api và /assets/avatar tới http://localhost:4000)
cd TransitSmart_Frontend && npm run dev
```

Ở chế độ dev, ảnh đại diện được lưu tại `TransitSmart_Backend/uploads/avatar` (thư mục đã nằm trong `.gitignore`), tách biệt với volume `avatar_data` của Docker.

Ở chế độ dev, Backend đọc `TransitSmart_Backend/.env`, không đọc `.env` ở thư mục gốc. Muốn bản đồ vẽ đường theo OpenRouteService thì thêm cùng giá trị `ORS_API_KEY=...` vào `TransitSmart_Backend/.env` (file đã nằm trong `.gitignore`); để trống thì bản đồ dùng đường nối thẳng.

Quay lại chế độ Docker đầy đủ: dừng các tiến trình dev rồi chạy `docker compose up -d` (không kèm file dev, cổng 5432/6379 sẽ không còn publish).

## 8. Chuyển sang máy khác

Máy mới chỉ cần Docker Desktop; không cần cài Node.js, Python hay PostgreSQL.

1. Sao chép mã nguồn (không cần `node_modules`, `.venv`, `dist`, `uploads`).
2. Tạo `.env` ở thư mục gốc từ `.env.example`, đặt mật khẩu PostgreSQL và hai JWT secret mới (chuỗi ngẫu nhiên dài).
3. Chỉ khởi động PostgreSQL và Redis trước. Dịch vụ `routing` nạp dữ liệu từ database khi khởi động nên database phải có dữ liệu trước khi chạy toàn bộ hệ thống:

   ```bash
   docker compose up -d postgres redis
   ```

4. Đưa dữ liệu vào database theo **một** trong hai cách:

   **Cách A – Khôi phục từ bản sao lưu** (giữ nguyên tài khoản, yêu thích, đánh giá):

   ```bash
   docker compose exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner' < backups/<ngày>/postgres.dump
   ```

   **Cách B – Tạo database mới từ mã nguồn** (chạy ở thư mục gốc):

   ```bash
   docker compose exec -T postgres sh -c 'psql -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < TransitSmart_Backend/db_migration/db_table
   for f in stops routes trips stopTimes; do
     docker compose exec -T -e PGCLIENTENCODING=UTF8 postgres sh -c 'psql -q -v ON_ERROR_STOP=1 -1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < TransitSmart_Backend/db_migration/db_data/$f.sql
   done
   ```

   `db_table` tạo 7 bảng theo `prisma/schema.prisma`; bốn file trong `db_data` là dữ liệu GTFS (7.705 điểm dừng, 224 tuyến theo chiều, 13.038 chuyến, 434.606 giờ dừng). Thứ tự stops → routes → trips → stopTimes là bắt buộc vì có khóa ngoại.

5. Build và chạy toàn bộ hệ thống:

   ```bash
   docker compose up -d --build
   ```

6. Với cách B, tạo tài khoản admin (mục 9) rồi mở <http://localhost:8080>.
7. Với cách A, chép thêm ảnh đại diện từ bản sao lưu: `docker compose cp backups/<ngày>/avatar/. backend:/app/uploads/avatar/`.

## 9. Tài khoản admin và tài khoản demo

- **Admin:** chạy script `scripts/create-admin.js` bên trong container backend (mật khẩu tối thiểu 8 ký tự). Nếu email đã tồn tại, script cập nhật mật khẩu và đặt quyền admin.

  ```bash
  docker compose exec -e ADMIN_EMAIL=admin@example.com -e ADMIN_PASSWORD='mat-khau-manh' -e ADMIN_NAME='Quản trị viên' backend node scripts/create-admin.js
  ```

- **Tài khoản người dùng demo:** đăng ký trực tiếp tại trang `/register` (mật khẩu tối thiểu 6 ký tự). Tài khoản đăng ký luôn có quyền `user`.
- Chế độ dev (không dùng Docker): trong thư mục `TransitSmart_Backend` chạy `ADMIN_EMAIL=... ADMIN_PASSWORD=... node scripts/create-admin.js`.
- Dự án **không** có tài khoản hay mật khẩu mặc định. Mỗi máy tự tạo admin bằng lệnh trên với mật khẩu riêng; không ghi mật khẩu thật vào README, mã nguồn hay Git.
- Mật khẩu được lưu dạng băm bcrypt; không có chức năng khôi phục mật khẩu qua email. Quên mật khẩu admin thì chạy lại lệnh trên.

## 10. Giới hạn của hệ thống

- **Dữ liệu tĩnh:** lịch trình lấy từ dữ liệu GTFS đã nạp sẵn (khung giờ khoảng 06:30–22:04), không có vị trí xe theo thời gian thực. Giờ đến/đi là giờ theo lịch.
- **Thời gian đi bộ** tính theo khoảng cách × hệ số 1,25 với tốc độ 5 km/h (do RAPTOR tính, không lấy từ OpenRouteService).
- **Đường trên bản đồ là đường ước tính**, xem mục 10.1.
- **Tìm đường:** tối đa 3 lần chuyển tuyến; đoạn đi bộ tới trạm đầu, từ trạm cuối và đi bộ thẳng bị giới hạn theo **phạm vi đi bộ** (300 m / 500 m / 1 km, xem mục 10.2); chuyển tuyến đi bộ tối đa 300 m. Hành trình nhiều điểm tối đa 2 điểm trung gian, thời gian dừng 0/15/30 phút, chỉ có ở trang chủ.
- **Lịch sử tìm kiếm** lưu trong Redis, giữ tối đa 5 mục mới nhất và hết hạn sau 2 giờ. Admin xoá tài khoản thì lịch sử Redis của tài khoản đó bị xoá theo; nếu lúc đó Redis không hoạt động, tài khoản vẫn được xoá và lịch sử tự hết hạn sau tối đa 2 giờ.
- **Tổng thời gian hành trình** (thẻ kết quả, trang chi tiết, trang yêu thích) = giờ đến − giờ đi, gồm đi bộ, chờ xe, đi xe và thời gian dừng tại các điểm trung gian.
- **Điểm dừng gần** (trang Tra cứu điểm dừng) dùng giờ hiện tại của máy chủ để tìm chuyến sắp đến; ngoài khoảng 06:30–22:04 sẽ không có chuyến nào.
- **Giới hạn tốc độ:** tìm đường 10 lần/phút với khách, 30 lần/phút với người đã đăng nhập; đăng nhập/đăng ký 15 lần/phút; upload ảnh 5 lần/15 phút. Bộ đếm lưu trong bộ nhớ của backend nên khởi động lại backend sẽ đặt lại bộ đếm.
- **Gợi ý địa điểm** dùng dịch vụ công cộng Nominatim (OpenStreetMap), cần Internet và có giới hạn sử dụng; bản đồ nền tải từ OpenStreetMap.
- **Ảnh đại diện:** JPG/PNG/WebP tối đa 3 MB. Thư mục ảnh của chế độ dev và volume Docker không tự đồng bộ.
- **Đăng xuất** chỉ thu hồi refresh token của phiên hiện tại; access token đã cấp vẫn hợp lệ tới khi hết hạn (15 phút).
- **Triển khai:** chỉ cấu hình cho localhost (HTTP, không HTTPS, không domain).
- Build Frontend có cảnh báo chunk lớn hơn 500 kB; không ảnh hưởng chức năng.

### 10.1. Đường hiển thị trên bản đồ (OpenRouteService)

- Dữ liệu GTFS hiện tại **không có `shapes.txt`** (cột `shape_id` để trống), nên không có hình dạng tuyến xe buýt chính thức.
- Khi có `ORS_API_KEY`, Backend gọi Directions V2 của HeiGIT: `POST https://api.heigit.org/openrouteservice/v2/directions/{profile}/geojson`, key gửi trong header `Authorization`. Địa chỉ cũ `api.openrouteservice.org` đã bị HeiGIT gỡ bỏ ngày 24/11/2026.
  - Đoạn đi bộ dùng profile `foot-walking`.
  - Đoạn xe buýt dùng `driving-car`, đi qua lần lượt **mọi điểm dừng** hành khách đi qua. Đây là đường ô tô ước tính, **không phải đường xe buýt chạy chính xác**: có thể đi vòng do đường một chiều hoặc chọn phố khác tuyến thật. ORS gắn mỗi trạm vào đoạn đường **gần nhất**; trạm GTFS nằm lệch vào ngõ hoặc khuôn viên (ví dụ "Bến 138A Phố Giảng Võ", "Bến Ngõ 59 Giảng Võ" của tuyến 25) làm đường vẽ rẽ vào nhánh, quay đầu rồi đi lại chính đoạn đó, nên có đoạn chồng lên nhau và quãng đường theo đường phố của chặng đó lớn hơn thực tế. Đây là hạn chế của dữ liệu GTFS và profile `driving-car`; dự án không sửa toạ độ GTFS hay hiệu chỉnh đường.
  - Tối đa 50 điểm mỗi request; đoạn dài hơn được chia nhiều request rồi ghép lại.
- ORS chỉ dùng để vẽ và để hiển thị quãng đường ước tính theo đường phố (mục 10.4). Thời gian, giá vé, tuyến, điểm chuyển tuyến, phạm vi đi bộ vẫn là kết quả RAPTOR.
- Bản đồ ghi chú rõ nguồn hình dạng: "đường ước tính theo mạng lưới giao thông (OpenRouteService)" hoặc "đoạn nối thẳng ước tính".
- Khi không có key, key sai, hết hạn mức (HTTP 429), mất kết nối, timeout (10 giây), ORS không tìm được đường hoặc trả dữ liệu lỗi, bản đồ tự quay về đường nối thẳng; kết quả tìm đường không bị ảnh hưởng.
- **Hạn mức** (tài khoản Basic: 2.000 lượt/chu kỳ, 40 lượt/phút):
  - chỉ tải đường của hành trình đang hiển thị;
  - cache trong trình duyệt và trong Redis (key `ors:*`, giữ 30 ngày);
  - Backend tự giới hạn 35 lượt gọi ORS/phút và mỗi IP 30 request `/api/ors/directions`/phút; khi ORS lỗi, trình duyệt tạm ngừng gọi 60 giây.
  - Xem số lượt gọi thật từ lúc backend khởi động: `docker compose logs backend | grep "\[ORS\] call"`. Hạn mức còn lại xem ở trang tài khoản HeiGIT.

### 10.2. Phạm vi đi bộ

Phía trên nút **Tìm lộ trình** có nhóm chọn **Phạm vi đi bộ**:

| Lựa chọn | Giá trị API `walkingMode` | Tối đa mỗi đoạn đi bộ |
|---|---|---|
| Ngắn | `strict` | 300 m |
| Cân bằng (mặc định của giao diện) | `balanced` | 500 m |
| Mở rộng | `flexible` | 1 km |

- Ngắn chỉ giới hạn **từng đoạn** đi bộ ở 300 m nên có thể ít lựa chọn hơn; điều này không bảo đảm tổng quãng đi bộ của cả hành trình là ngắn nhất. Cân bằng cân đối giữa quãng đi bộ và khả năng kết nối tuyến; Mở rộng tìm trạm ở xa hơn để có thêm lựa chọn.
- Áp dụng cho đoạn đi bộ từ điểm xuất phát tới trạm đầu tiên, từ trạm cuối tới điểm đến và đi bộ thẳng tới nơi, ở cả hành trình A→B và từng chặng của hành trình nhiều điểm. Đi bộ chuyển tuyến giữa hai trạm luôn tối đa 300 m.
- Khoảng cách tính theo **đường chim bay**; quãng đường thực tế theo phố thường dài hơn. Thời gian đi bộ, thời gian xe chạy, giá vé, số lần chuyển tuyến vẫn tính như trước.
- Luồng xử lý: React (`WalkingModeSelector`, state `walkingMode`) → Axios (`walkingMode` trong body `POST /api/path/find` hoặc `/api/path/find-multi`) → Express (`normalizeWalkingMode`, đổi thành mét) → FastAPI (`/find_route?max_walk_m=...`) → RAPTOR chỉ xét các trạm trong bán kính đó.
- API không nhận `walkingMode` thì dùng `flexible` (1 km) để client cũ có kết quả như trước; giá trị sai trả HTTP 400 `INVALID_WALKING_MODE`.
- **Phạm vi đi bộ khác "Sắp xếp theo":** phạm vi đi bộ giới hạn từng đoạn đi bộ *khi tìm*; "Sắp xếp theo" (Nhanh nhất / Ít đổi xe / Ít đi bộ – theo tổng khoảng cách đi bộ) chỉ xếp lại các phương án *đã tìm được*, chỉ có với hành trình A→B.
- Đổi phạm vi khi đã có kết quả và chưa sửa điểm đi/đến/điểm trung gian/giờ thì trang tự tìm lại (bấm liên tục chỉ gửi một request); đã sửa mà chưa bấm Tìm thì chỉ đổi lựa chọn.
- Không tìm được hành trình: thông báo ghi đúng bán kính đang dùng và gợi ý thử phạm vi rộng hơn (Ngắn → Cân bằng/Mở rộng, Cân bằng → Mở rộng); hệ thống không tự nới phạm vi. Không gợi ý khi lỗi do ngoài giờ hoạt động, lỗi hệ thống hoặc mất kết nối. Hành trình nhiều điểm ghi rõ chặng không tìm được.
- Phạm vi đã dùng được lưu cùng lịch sử tìm kiếm và lộ trình yêu thích, hiển thị ở trang chi tiết, trang yêu thích và trang cá nhân. Lịch sử và yêu thích tạo trước khi có tính năng (chưa có `walkingMode`) được hiểu là **Mở rộng**, vì trước đây giới hạn là 1 km; dữ liệu cũ không bị sửa, không cần migration.

### 10.3. Bố cục trang tìm lộ trình

- Trang chủ (`/`) và trang bản đồ (`/map`) **không hiện footer**: sidebar và bản đồ chiếm toàn bộ chiều cao còn lại dưới header (`h-[calc(100dvh-4rem)]`). Trên máy tính, trang không có thanh cuộn chung; chỉ sidebar bên trái cuộn, bản đồ luôn chiếm phần còn lại.
- Các trang khác vẫn có footer gọn (tên, mô tả ngắn, bản quyền trên một hàng).
- **Form tìm kiếm thu gọn:** tìm thành công thì form thu lại thành khung **Hành trình của bạn** (điểm đi, các điểm trung gian kèm thời gian dừng, điểm đến, giờ khởi hành, phạm vi đi bộ) để danh sách **Lộ trình đề xuất** có nhiều chỗ hơn.
  - **Chỉnh sửa hành trình** mở lại form đầy đủ, **Thu gọn** đóng lại. Mở/đóng chỉ ẩn/hiện form, không gửi request, không mất dữ liệu đã nhập, kết quả hiện tại vẫn giữ.
  - Sửa thông tin rồi thu gọn mà chưa tìm lại: khung tóm tắt nhắc "Bạn đã thay đổi thông tin…", kết quả cũ vẫn là của lần tìm trước.
  - Tìm không thành công: form luôn mở, không hiện kết quả cũ.
  - Đổi phạm vi đi bộ trong form đang mở thì tự tìm lại như mục 10.2 và form vẫn mở để tiếp tục so sánh.
- Bấm **Tìm lộ trình** với dữ liệu hợp lệ thì thoát chế độ "chạm bản đồ để chọn điểm"; muốn chọn lại trên bản đồ, bấm vào ô địa điểm tương ứng.
- Trên điện thoại: bản đồ ở trên (khoảng 45% chiều cao), form và kết quả ở dưới, cả trang cuộn.
- Bản đồ tự tính lại kích thước khi khung thay đổi (thu gọn form, kéo thanh chia, đổi cỡ cửa sổ) và không khởi tạo lại.
- Tên tài khoản dài trên thanh điều hướng được cắt bằng dấu "…"; tên đầy đủ hiện khi rê chuột.

### 10.4. Tổng quãng đường ước tính

Thẻ lộ trình (dòng "4,6 km • Giá vé…"), trang chi tiết và trang lộ trình đã lưu (thẻ **Tổng quãng đường**, phần xe buýt, khoảng cách đi bộ trong thẻ **Đi bộ**, quãng đường từng đoạn) hiển thị quãng đường **ước tính** từ một trong hai nguồn:

| Nguồn | Khi nào | Cách tính |
|---|---|---|
| **Ước tính theo điểm dừng** | Ngay khi có kết quả, cho mọi phương án | Xe buýt: cộng khoảng cách đường thẳng (Haversine) giữa **các trạm liên tiếp** xe đi qua (`segments[].path`, toạ độ GTFS). Đi bộ: `distance_meters` của RAPTOR – khoảng cách **đường chim bay**, cùng giá trị dùng cho phạm vi đi bộ và "Ít đi bộ". |
| **Ước tính theo đường phố** | Khi đường OpenRouteService của phương án **đang vẽ trên bản đồ** tải xong và **mọi đoạn** đều có đường ORS | Cộng `distance` ORS trả về cho từng đoạn (đi bộ `foot-walking`, xe buýt `driving-car` qua mọi trạm). Nếu response không có `distance` thì cộng độ dài đường ORS. |

- **Tổng quãng đường = đi bộ + xe buýt**, cả hai phần luôn cùng một nguồn. Hành trình nhiều điểm cộng mọi đoạn của mọi chặng theo thứ tự đã chọn; thời gian chờ và thời gian dừng ở điểm trung gian không làm tăng quãng đường. Không tính bằng đường chim bay trực tiếp từ điểm đi tới điểm đến.
- Danh sách hiện ngay số theo điểm dừng cho mọi phương án, **không chờ ORS**. Khi ORS xong, chỉ thẻ đang vẽ trên bản đồ đổi sang số theo đường phố; rê chuột vào số km để xem nguồn. Trang chi tiết và trang yêu thích ghi nguồn ngay dưới số km.
- **Không gọi thêm ORS để tính quãng đường:** chỉ dùng lại đúng các request vẽ bản đồ đã có (và cache trong trình duyệt, cache Redis `ors:*`). Phương án chưa được chọn không được gọi ORS nên vẫn theo điểm dừng.
- **Không dùng nhầm số của hành trình khác:** khoảng cách ORS gắn với đúng đối tượng lộ trình đã tải nó; đổi phương án, tìm hành trình mới, đổi giờ hay đảo điểm trung gian đều quay về số theo điểm dừng của hành trình mới cho tới khi ORS của hành trình đó tải xong.
- **ORS không khả dụng** (thiếu key, hết hạn mức, mất kết nối, timeout) hoặc **thiếu một đoạn** (đoạn đó vẽ bằng đường nối thẳng): giữ số theo điểm dừng, không cộng một phần. Đường nối thẳng không bao giờ được coi là đường ORS.
- **Chỉ để hiển thị:** quãng đường theo đường phố không ảnh hưởng RAPTOR, phạm vi đi bộ (300 m / 500 m / 1 km), ba tiêu chí sắp xếp, thời gian, thời gian đi bộ, giá vé, số lần chuyển tuyến.
- **Khác với phạm vi đi bộ:** phạm vi đi bộ kiểm tra theo **đường chim bay**. Quãng đi bộ theo đường phố thường dài hơn và có thể **vượt** giới hạn đã chọn (ví dụ đoạn 224 m đường chim bay là 348 m theo đường phố); đây không phải lỗi.
- **Độ chính xác:** cả hai đều là ước tính, không phải số liệu GPS của xe buýt. Số theo điểm dừng thường ngắn hơn thực tế (nối thẳng giữa hai trạm dù đường phải đi vòng). Số theo đường phố gần thực tế hơn nhưng đoạn xe buýt là đường ô tô ORS chọn, không phải tuyến xe buýt chạy thật. Ví dụ BK → Lancaster (tuyến 26, 08:00): 4,6 km theo điểm dừng, 6,2 km theo đường phố.
- **Hiển thị:** dưới 1 km ghi theo mét, từ 1 km ghi theo km tối đa một chữ số thập phân (`4,6 km`; tiếng Anh/Nhật `4.6 km`); tổng luôn ghi theo km; cộng từ giá trị gốc rồi mới làm tròn.
- **Thiếu dữ liệu:** nếu không tính được bằng nguồn nào (ví dụ lộ trình yêu thích rất cũ thiếu toạ độ và ORS không khả dụng), trang ghi **"Chưa có dữ liệu quãng đường"**, không hiện 0 km. Không đổi cách lưu yêu thích và database; lịch sử tìm kiếm chỉ lưu điểm đi/đến nên không hiện quãng đường.

## 11. Nguồn gốc mã nguồn

> Bản nháp, cần nhóm và chủ sở hữu repo gốc xác nhận trước khi công bố.

**Nguồn gốc.** Frontend và Backend phát triển tiếp từ hai repository của nhóm:

| Thư mục | Repository gốc | Commit gốc (`origin/main`) |
|---|---|---|
| `TransitSmart_Frontend` | https://github.com/huyle0112/TransitSmart_Frontend | `5604ee7` (03/06/2026) |
| `TransitSmart_Backend` | https://github.com/huyle0112/TransitSmart_Backend | `5a787a8` (03/06/2026) |

Tác giả của mã gốc là các thành viên có tên trong lịch sử commit của hai repository trên. `TransitSmart_Routing` không có repository gốc; dịch vụ này được viết mới trong đồ án.

**Giấy phép.** Hai repository gốc không có file LICENSE, nên mặc định mọi quyền thuộc về tác giả. Chỉ sao chép hoặc công bố lại khi đã có sự đồng ý của chủ sở hữu và các thành viên đóng góp.

**Chức năng có sẵn trong repository gốc:**
- Giao diện React/Vite/Tailwind:
  - tìm đường A→B với ba tiêu chí;
  - tra cứu tuyến và điểm dừng, điểm dừng gần;
  - bản đồ Leaflet;
  - đăng ký/đăng nhập, hồ sơ và ảnh đại diện;
  - lộ trình yêu thích, lịch sử tìm kiếm, đánh giá;
  - trang quản trị (thống kê, người dùng, tuyến, điểm dừng);
  - đa ngôn ngữ VI/EN/JA bằng i18next.
- Backend Express + Prisma + PostgreSQL + Redis:
  - JWT access/refresh token;
  - các API tương ứng với giao diện trên;
  - giới hạn tốc độ;
  - dữ liệu GTFS xe buýt Hà Nội và các file SQL nạp dữ liệu;
  - lời gọi tới một dịch vụ tìm đường ngoài qua `ROUTING_API_URL`. Dịch vụ này không có trong repository gốc.

**Phần phát triển thêm trong đồ án:**
- Dịch vụ `TransitSmart_Routing` (FastAPI + thuật toán RAPTOR) đọc lịch trình từ PostgreSQL. Backend tự yêu cầu nạp lại dữ liệu khi admin sửa tuyến hoặc điểm dừng (`reloadRoutingData`).
- Hành trình nhiều điểm A→C→B, A→C→D→B:
  - API `/api/path/find-multi`;
  - giao diện thêm điểm trung gian, đổi thứ tự, chọn thời gian dừng.
- Triển khai bằng Docker:
  - Dockerfile cho ba dịch vụ, `docker-compose.yml`, Nginx;
  - hướng dẫn sao lưu và khôi phục;
  - script `create-admin.js`.
- Sửa lỗi và hoàn thiện các chức năng sẵn có: lịch sử tìm kiếm, yêu thích, ảnh đại diện (kiểm tra chữ ký file, xoá file cũ), đánh giá, lịch chạy, CRUD tuyến và điểm dừng của admin, phân quyền, giới hạn tìm đường, bản dịch và thông báo lỗi.
- Dọn dẹp:
  - gỡ mã không dùng;
  - ẩn các liên kết chân trang chưa có trang;
  - bỏ file tạo tài khoản mẫu có mật khẩu công khai.
- Vẽ đường trên bản đồ bằng OpenRouteService (HeiGIT) qua Backend, có cache Redis, giới hạn lượt gọi và cơ chế quay về đường nối thẳng.
- Phạm vi đi bộ Ngắn / Cân bằng / Mở rộng (300 m / 500 m / 1 km) truyền từ giao diện tới RAPTOR; trình bày lại nhóm "Sắp xếp theo".
- Tài liệu `README.md` và `CODE_GUIDE.md`; bộ kiểm thử `tests/`.

Chi tiết từng thay đổi xem bằng `git diff 5604ee7` (Frontend) và `git diff 5a787a8` (Backend).
