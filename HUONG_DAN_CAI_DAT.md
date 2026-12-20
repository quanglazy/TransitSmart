# Hướng dẫn cài đặt TransitSmart trên máy mới

TransitSmart là website tra cứu và tìm lộ trình xe buýt Hà Nội, gồm 5 container Docker:
- `frontend`: React + Nginx;
- `backend`: Express + Prisma;
- `routing`: FastAPI + RAPTOR;
- `postgres`;
- `redis`.

Bản đóng gói này chỉ có mã nguồn và dữ liệu xe buýt. **Không có** tài khoản, mật khẩu, API key, lịch sử tìm kiếm hay ảnh đại diện của máy cũ. Mỗi máy tự tạo các thông tin này.

Tài liệu chi tiết hơn: `README.md` (vận hành, giới hạn, nguồn gốc mã nguồn) và `CODE_GUIDE.md` (cấu trúc mã nguồn).

## 1. Phần mềm cần cài đặt

| Phần mềm | Bắt buộc | Ghi chú |
|---|---|---|
| Docker Desktop (Windows/macOS) hoặc Docker Engine + Docker Compose v2 (Linux) | Có | Kiểm tra bằng `docker --version` và `docker compose version`. Trên Windows cần bật WSL 2 khi cài Docker Desktop. |
| Trình giải nén ZIP | Có | Có sẵn trong Windows, macOS và Linux. |
| Kết nối Internet | Có | Để tải image Docker, thư viện npm/pip khi build, bản đồ nền OpenStreetMap và gợi ý địa điểm Nominatim. |
| Node.js 20 trở lên và Google Chrome | Không | Chỉ cần nếu muốn chạy bộ kiểm thử trong `tests/`. |

Không cần cài Node.js, Python hay PostgreSQL để chạy website. Mọi thứ đều chạy trong Docker.

Máy nên còn trống khoảng 5 GB ổ đĩa cho các image Docker và dữ liệu.

## 2. Giải nén

1. Giải nén `TransitSmart_Final_2026-12-20.zip` ra một thư mục, ví dụ `D:\TransitSmart` hoặc `~/TransitSmart`.
2. Kiểm tra thư mục vừa giải nén có `docker-compose.yml`, `.env.example`, `README.md` và 4 thư mục:
   - `TransitSmart_Frontend`
   - `TransitSmart_Backend`
   - `TransitSmart_Routing`
   - `tests`
3. Mở terminal tại thư mục đó. Mọi lệnh bên dưới đều chạy ở thư mục này.
   - Windows: PowerShell hoặc Git Bash.
   - macOS/Linux: Terminal.

> Trên Windows, file `.env.example` bắt đầu bằng dấu chấm nên có thể bị ẩn trong File Explorer. Hãy bật **View → Show → Hidden items**.

## 3. Cấu hình `.env`

Docker Compose đọc file `.env` ở thư mục gốc. Tạo file này từ file mẫu:

```bash
# PowerShell / Command Prompt
copy .env.example .env
# Git Bash / macOS / Linux
cp .env.example .env
```

Mở `.env` bằng trình soạn thảo và sửa các dòng sau:

| Biến | Cần đặt |
|---|---|
| `POSTGRES_PASSWORD` | Mật khẩu PostgreSQL mới, không dùng `change-me` |
| `JWT_SECRET` | Chuỗi ngẫu nhiên dài (tối thiểu 32 ký tự) |
| `JWT_REFRESH_SECRET` | Một chuỗi ngẫu nhiên dài **khác** `JWT_SECRET` |
| `ORS_API_KEY` | API key OpenRouteService của bạn (mục 4). Có thể để trống. |
| `WEB_PORT` | Cổng website, mặc định `8080`. Đổi nếu cổng này đã bị chiếm. |

Các biến còn lại giữ nguyên.

Cách tạo chuỗi ngẫu nhiên:

```bash
# PowerShell
-join ((1..48) | ForEach-Object { '{0:x}' -f (Get-Random -Maximum 16) })
# Git Bash / macOS / Linux
openssl rand -hex 32
```

Lưu ý:
- Không chia sẻ file `.env` và không đưa lên Git; file này đã nằm trong `.gitignore`.
- Chỉ sửa file `.env` ở thư mục gốc. Các file `.env.example` trong ba thư mục con chỉ dùng cho chế độ phát triển không Docker (README mục 7).

## 4. Tạo API key OpenRouteService (ORS) riêng

ORS (của HeiGIT) chỉ dùng để vẽ đường bám theo đường phố trên bản đồ và tính quãng đường "theo đường phố". Không có key, website vẫn tìm đường bình thường; bản đồ vẽ đường nối thẳng và quãng đường tính theo điểm dừng.

1. Truy cập <https://account.heigit.org> và đăng ký tài khoản miễn phí, rồi xác nhận email.
2. Đăng nhập. Trong trang quản lý tài khoản (Dashboard), tạo token/API key với gói miễn phí **Standard**.
3. Sao chép key và dán vào `.env`: `ORS_API_KEY=<key của bạn>`. Không có dấu cách, không cần dấu ngoặc kép.

Một số điểm cần biết:
- Gói miễn phí giới hạn số lượt gọi theo phút và theo ngày (xem số cụ thể trên trang tài khoản HeiGIT).
- Backend đã cache kết quả 30 ngày trong Redis, nên cùng một đoạn đường chỉ tốn một lượt gọi.
- Key chỉ được đưa vào container `backend`, trình duyệt không bao giờ thấy key.
- Mỗi người nên dùng key riêng, không dùng chung key với người khác.

Đã khởi động hệ thống rồi mới thêm hoặc đổi key thì chạy `docker compose up -d backend` để backend nhận key mới.

## 5. Khởi tạo dữ liệu xe buýt (chỉ làm một lần)

Database của máy mới còn trống. Dịch vụ `routing` đọc lịch trình từ database khi khởi động, nên **phải nạp dữ liệu trước** khi chạy toàn bộ hệ thống.

**Bước 5.1 – Chỉ khởi động PostgreSQL và Redis:**

```bash
docker compose up -d postgres redis
docker compose ps
```

Chờ tới khi `postgres` hiện `healthy` (khoảng 10–20 giây).

**Bước 5.2 – Chép file SQL vào container PostgreSQL rồi nạp.** Các lệnh dưới đây chạy được trên cả PowerShell, Git Bash, macOS và Linux. Chạy lần lượt từng dòng:

```bash
docker compose cp TransitSmart_Backend/db_migration/db_table postgres:/tmp/db_table.sql
docker compose cp TransitSmart_Backend/db_migration/db_data/stops.sql postgres:/tmp/stops.sql
docker compose cp TransitSmart_Backend/db_migration/db_data/routes.sql postgres:/tmp/routes.sql
docker compose cp TransitSmart_Backend/db_migration/db_data/trips.sql postgres:/tmp/trips.sql
docker compose cp TransitSmart_Backend/db_migration/db_data/stopTimes.sql postgres:/tmp/stopTimes.sql

docker compose exec postgres sh -c 'psql -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f /tmp/db_table.sql'
docker compose exec -e PGCLIENTENCODING=UTF8 postgres sh -c 'for f in stops routes trips stopTimes; do psql -q -v ON_ERROR_STOP=1 -1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f /tmp/$f.sql || exit 1; echo "$f OK"; done'
docker compose exec postgres sh -c 'rm -f /tmp/*.sql'
```

- `db_table` tạo 7 bảng theo `TransitSmart_Backend/prisma/schema.prisma`.
- Bốn file trong `db_data` là dữ liệu GTFS xe buýt Hà Nội. Phải nạp đúng thứ tự stops → routes → trips → stopTimes vì có khóa ngoại.
- File `stopTimes` lớn nhất (khoảng 38 MB) nên bước này mất khoảng 1–3 phút.

**Bước 5.3 – Kiểm tra số bản ghi:**

```bash
docker compose exec postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -c "select (select count(*) from stops),(select count(*) from routes),(select count(*) from trips),(select count(*) from stop_times)"'
```

Kết quả đúng: `7705|224|13038|434606`.

## 6. Chạy dự án

```bash
docker compose up -d --build
docker compose ps
```

- Lần đầu mất khoảng 3–10 phút để tải image và build. Các lần sau nhanh hơn nhiều.
- Hệ thống sẵn sàng khi cả 5 container hiện `healthy`.

## 7. Địa chỉ truy cập

- Website: <http://localhost:8080>. Nếu đã đổi `WEB_PORT` thì dùng `http://localhost:<WEB_PORT>`.
- Chỉ truy cập được từ chính máy đó: cổng được mở trên `127.0.0.1` và chỉ có HTTP.
- Backend, routing, PostgreSQL và Redis không mở cổng ra ngoài. Trình duyệt gọi API qua `/api/...` của Nginx.

## 8. Tạo tài khoản để kiểm thử

Dự án **không có** tài khoản hay mật khẩu mặc định.

**Tài khoản admin.** Thay email và mật khẩu (tối thiểu 8 ký tự) bằng giá trị của bạn:

```bash
docker compose exec -e ADMIN_EMAIL=admin@example.com -e ADMIN_PASSWORD="MatKhauManh123" -e ADMIN_NAME="Quản trị viên" backend node scripts/create-admin.js
```

- Nếu email đã tồn tại, script đặt lại mật khẩu và cấp quyền admin. Quên mật khẩu admin thì chạy lại lệnh này.
- Đăng nhập tại <http://localhost:8080/login> rồi mở trang quản trị tại <http://localhost:8080/admin>.

**Tài khoản thường.** Đăng ký trực tiếp tại <http://localhost:8080/register> (mật khẩu tối thiểu 6 ký tự). Tài khoản đăng ký luôn có quyền `user`.

**Gợi ý kiểm tra nhanh:**
1. Ở trang chủ, nhập điểm đi "Đại học Bách khoa Hà Nội", điểm đến "Lancaster Luminaire, Đường Láng" và chọn giờ 08:00.
2. Bấm "Tìm lộ trình". Sẽ có lộ trình tuyến 26, đi lúc 08:03 và đến lúc 08:29.
3. Lịch trình chỉ có chuyến trong khoảng 06:30–22:04. Chọn giờ ngoài khoảng này sẽ không có kết quả.

## 9. Dừng và khởi động lại

```bash
docker compose stop              # dừng, giữ nguyên container và dữ liệu
docker compose start             # chạy lại sau khi stop
docker compose restart backend   # khởi động lại một dịch vụ
docker compose down              # xóa container và mạng, GIỮ dữ liệu (volume)
docker compose up -d             # tạo lại container sau khi down
docker compose up -d --build     # build lại sau khi sửa mã nguồn
docker compose logs -f backend   # xem log một dịch vụ
```

- Dữ liệu (database, Redis, ảnh đại diện) nằm trong Docker volume, vẫn còn sau khi `stop`, `down` hay khởi động lại máy.
- Container có `restart: unless-stopped`, nên tự chạy lại khi Docker Desktop khởi động, trừ khi đã `stop`.
- **Không dùng** `docker compose down -v`: lệnh này xóa volume và mất toàn bộ dữ liệu. Sau đó phải làm lại mục 5 và mục 8.

## 10. Lỗi cài đặt thường gặp

| Hiện tượng | Nguyên nhân và cách xử lý |
|---|---|
| `Cannot connect to the Docker daemon`, `error during connect` | Docker Desktop chưa chạy. Mở Docker Desktop, chờ trạng thái "Engine running" rồi chạy lại lệnh. |
| `JWT_SECRET is required` hoặc `JWT_REFRESH_SECRET is required` | Chưa có file `.env` ở thư mục gốc, hoặc chưa đặt hai biến này (mục 3). |
| `Bind for 127.0.0.1:8080 failed: port is already allocated` | Cổng 8080 đang bị chương trình khác dùng. Đổi `WEB_PORT=8081` trong `.env` rồi chạy lại `docker compose up -d`. |
| `docker compose cp` báo `no container found` | PostgreSQL chưa chạy. Làm bước 5.1 trước và chờ `healthy`. |
| Khi nạp dữ liệu báo `already exists` hoặc `duplicate key` | Dữ liệu đã được nạp trước đó. Kiểm tra theo bước 5.3; nếu đủ số bản ghi thì bỏ qua. Nếu nạp dở dang trên máy mới, chưa có dữ liệu cần giữ: `docker compose down -v` rồi làm lại từ mục 5. |
| Tìm đường báo không có lộ trình với mọi địa điểm, hoặc `routing` không `healthy` | Đã chạy `docker compose up -d --build` trước khi nạp dữ liệu. Nạp dữ liệu (mục 5) rồi chạy `docker compose restart routing`. |
| Build lỗi khi `npm ci` hoặc `pip install` | Mất mạng hoặc mạng chặn npm/PyPI. Kiểm tra Internet rồi chạy lại `docker compose up -d --build`. |
| Trang web hiện nhưng không có bản đồ nền, hoặc không gợi ý được địa điểm | Bản đồ nền (OpenStreetMap) và gợi ý địa điểm (Nominatim) cần Internet. Nominatim là dịch vụ công cộng, có giới hạn tốc độ. |
| Bản đồ chỉ vẽ đường thẳng, có ghi chú về đường nối thẳng | Chưa có `ORS_API_KEY`, key sai, hoặc đã hết hạn mức ORS. Kiểm tra key (mục 4) rồi chạy `docker compose up -d backend`. Website vẫn hoạt động bình thường. |
| Trang "Điểm dừng gần" không có chuyến sắp đến | Tính năng này dùng giờ hiện tại; ngoài 06:30–22:04 không có chuyến theo lịch. |
| Đăng nhập admin báo sai mật khẩu | Chạy lại lệnh tạo admin ở mục 8 để đặt lại mật khẩu. |
| Trình duyệt vẫn hiện giao diện cũ sau khi build lại | Tải lại trang bằng Ctrl+F5. |

## 11. Chạy bộ kiểm thử (không bắt buộc)

Bộ kiểm thử nằm trong `tests/`; cách chạy xem `tests/README.md`. Cần Node.js 20+, Google Chrome và một tài khoản admin. Truyền tài khoản qua biến môi trường `ADMIN_EMAIL` và `ADMIN_PASSWORD`, không ghi vào file.

Một số điều cần biết trước khi chạy:
- Bộ kiểm thử tự tạo rồi tự xóa tài khoản thử.
- Bộ `restart` chạy `docker compose restart` và `docker compose down`/`up` (không có `-v`, dữ liệu được giữ).
- `tests/ors_map_ui.test.mjs` ở chế độ `after` gọi ORS thật và tốn hạn mức. `run_all.sh` không chạy chế độ này.

## 12. Nguồn gốc mã nguồn

Frontend và Backend được phát triển tiếp từ hai repository của nhóm:

| Thư mục | Repository gốc | Commit gốc |
|---|---|---|
| `TransitSmart_Frontend` | https://github.com/huyle0112/TransitSmart_Frontend | `5604ee7` |
| `TransitSmart_Backend` | https://github.com/huyle0112/TransitSmart_Backend | `5a787a8` |

- `TransitSmart_Routing` (FastAPI + RAPTOR) được viết mới trong đồ án.
- Phần phát triển thêm: hành trình nhiều điểm, triển khai Docker, vẽ đường bằng OpenRouteService, phạm vi đi bộ, tổng quãng đường, sửa lỗi và hoàn thiện chức năng, tài liệu và bộ kiểm thử. Chi tiết xem `README.md` mục 11.
- Hai repository gốc không có file LICENSE nên mặc định mọi quyền thuộc về tác giả. Chỉ dùng trong phạm vi nhóm và môn học; muốn công bố lại cần có sự đồng ý của chủ sở hữu và các thành viên đóng góp.
- Bản đóng gói **không có thư mục `.git`**. Muốn xem lịch sử thay đổi, hãy clone hai repository gốc ở trên.

## 13. Hạn chế hiện tại

Đầy đủ hơn ở `README.md` mục 10.

- **Lịch trình tĩnh:** lịch trình là dữ liệu GTFS tĩnh, khoảng 06:30–22:04. Không có vị trí xe theo thời gian thực; giờ đi/đến là giờ theo lịch.
- **Đường trên bản đồ:** chỉ là đường **ước tính**. Dữ liệu GTFS không có `shapes.txt`, nên đoạn xe buýt được mô phỏng bằng đường ô tô (`driving-car`) qua mọi trạm. Đường vẽ có thể đi vòng do đường một chiều, hoặc rẽ vào ngõ ở các trạm có tọa độ lệch khỏi đường chính (ví dụ quanh nút Giảng Võ – Cát Linh). Quãng đường "theo đường phố" của những chặng đó lớn hơn thực tế.
- **Phạm vi đi bộ:** 300 m / 500 m / 1 km, tính theo đường chim bay. Quãng đường đi bộ theo đường phố hiển thị có thể lớn hơn giới hạn đã chọn.
- **Tìm đường:** tối đa 3 lần chuyển tuyến và tối đa 2 điểm trung gian.
- **Lịch sử tìm kiếm:** lưu trong Redis, giữ 5 mục và hết hạn sau 2 giờ.
- **Giới hạn tốc độ:** tìm đường 10 lần/phút với khách, 30 lần/phút khi đã đăng nhập.
- **Triển khai:** chỉ cấu hình cho localhost (HTTP, không HTTPS, không tên miền).
- **Dịch vụ ngoài:** bản đồ nền, gợi ý địa điểm và đường ORS cần Internet và chịu giới hạn của dịch vụ bên ngoài.
- **Leaflet 1.9.4:** người dùng tự zoom bản đồ rồi chuyển trang ngay trong khoảng 0,25 giây có thể làm trình duyệt ghi một lỗi trong console. Lỗi này không ảnh hưởng chức năng.
- **Build Frontend:** có cảnh báo file JavaScript lớn hơn 500 kB; không ảnh hưởng chức năng.
