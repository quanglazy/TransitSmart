# TransitSmart Routing

Dịch vụ tìm lộ trình xe buýt (FastAPI + thuật toán RAPTOR) cho TransitSmart. Dịch vụ đọc lịch trình từ PostgreSQL khi khởi động, giữ trong bộ nhớ và trả lời truy vấn tại `http://127.0.0.1:8000`.

## Cài đặt (một lần)

Yêu cầu: Python 3.12, PostgreSQL của dự án đang chạy và publish cổng (`docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres redis` ở thư mục gốc của dự án). Khi chạy bằng Docker đầy đủ, dịch vụ này chạy trong container `transitsmart-routing` (xem `README.md` ở thư mục gốc).

```powershell
cd TransitSmart_Routing   # từ thư mục gốc của dự án
py -3.12 -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
copy .env.example .env
```

Sửa `DATABASE_URL` trong `.env` cho giống `DATABASE_URL` của Backend, nhưng bỏ phần `?schema=public`.

## Chạy

```powershell
cd TransitSmart_Routing   # từ thư mục gốc của dự án
.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Kiểm tra: mở `http://127.0.0.1:8000/health`. Kết quả mong đợi là `"status": "ok"`, kèm số điểm dừng, số chuyến và giờ hoạt động.

Sau khi dữ liệu trong PostgreSQL thay đổi, cần khởi động lại dịch vụ để nạp dữ liệu mới.

## API

`GET /find_route?lat_from=&lon_from=&lat_to=&lon_to=&time=HH:MM&max_transfers=0..3&max_walk_m=100..1000`

`max_walk_m` là khoảng cách đi bộ tối đa (đường chim bay) từ điểm đi tới trạm đầu, từ trạm cuối tới điểm đến và khi đi bộ thẳng; mặc định 1000. Đi bộ chuyển tuyến giữa hai trạm luôn tối đa 300 m.

Kết quả trả về gồm `routes` (tối đa 5 phương án) và `reason`. Khi không có lộ trình, `reason` nhận một trong các giá trị: `no_stops_near_origin`, `no_stops_near_destination`, `outside_service_hours`, `no_connection`.

Frontend không gọi trực tiếp dịch vụ này. Frontend gọi Backend (`POST /api/path/find`), sau đó Backend gọi `/find_route`.

## Khởi chạy toàn bộ hệ thống

Mỗi lệnh chạy trong một cửa sổ terminal riêng:

1. Ở thư mục gốc của dự án → `docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres redis` (PostgreSQL + Redis)
2. `cd TransitSmart_Routing` → lệnh uvicorn ở mục Chạy (cổng 8000)
3. `cd TransitSmart_Backend` → `npm run dev` (cổng 4000)
4. `cd TransitSmart_Frontend` → `npm run dev` (cổng 5173)

Sau đó mở `http://localhost:5173`.
