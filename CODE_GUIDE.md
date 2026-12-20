# Hướng dẫn đọc mã nguồn TransitSmart

Tài liệu này giúp bạn hiểu toàn bộ mã nguồn TransitSmart để chuẩn bị bảo vệ bài tập lớn môn Công nghệ Web. Mọi tên file, tên hàm và endpoint dưới đây đều lấy từ mã nguồn hiện tại. Đường dẫn được viết tương đối so với thư mục gốc `TransitSmart/`.

Cách đọc gợi ý: đọc mục 1–3 để nắm bức tranh chung, đọc mục 14 để biết thứ tự mở file, rồi vừa mở file vừa đọc các luồng ở mục 4–12.

---

## 1. Cấu trúc thư mục thực tế

```
TransitSmart/
├── docker-compose.yml          # Chạy toàn bộ hệ thống bằng Docker
├── docker-compose.dev.yml      # Bổ sung: mở cổng PostgreSQL/Redis để chạy chế độ dev
├── .env.example                # Mẫu biến môi trường cho Docker Compose
├── README.md                   # Hướng dẫn triển khai, sao lưu, giới hạn
├── CODE_GUIDE.md               # Tài liệu này
│
├── TransitSmart_Frontend/      # Giao diện: React + TypeScript + Vite
│   ├── Dockerfile              # Build bằng Node, phục vụ bằng Nginx
│   ├── nginx/default.conf      # Cấu hình Nginx (reverse proxy + SPA)
│   ├── vite.config.ts          # Cấu hình Vite, alias "@", proxy chế độ dev
│   ├── index.html              # File HTML duy nhất (Single Page Application)
│   ├── public/locales/{vi,en,ja}/translation.json   # Bản dịch 3 ngôn ngữ
│   └── src/
│       ├── main.tsx            # Điểm khởi đầu: gắn React vào #root
│       ├── App.tsx             # Khai báo các route (trang)
│       ├── i18n.ts             # Cấu hình đa ngôn ngữ i18next
│       ├── index.css           # Tailwind CSS
│       ├── contexts/AuthContext.tsx   # Trạng thái đăng nhập dùng chung
│       ├── services/api.ts     # Mọi lời gọi API tới Backend (axios)
│       ├── services/geocoding.ts      # Gọi Nominatim để gợi ý địa điểm
│       ├── layouts/            # Khung trang: MainLayout, AuthLayout, AdminLayout
│       ├── pages/              # Mỗi file là một trang
│       ├── pages/admin/        # Các trang quản trị
│       ├── components/         # Thành phần giao diện dùng lại
│       ├── components/admin/   # Form và danh sách tuyến cho admin
│       ├── components/ui/      # Nút (button.tsx), ô nhập (input.tsx)
│       ├── hooks/              # useRouteGeometries (hình dạng đường trên bản đồ), useGeolocation
│       └── utils/              # Hàm xử lý dữ liệu: routeTransform, distance, walkingMode, lineName, errorTranslator
│
├── TransitSmart_Backend/       # Web API: Node.js + Express + Prisma
│   ├── Dockerfile
│   ├── server.js               # Khởi tạo Express, gắn middleware và các router
│   ├── prisma/schema.prisma    # Mô tả 7 bảng của cơ sở dữ liệu
│   ├── config/                 # prisma.js, redis.js, env.config.js
│   ├── middleware/             # Xác thực JWT, phân quyền, giới hạn tốc độ
│   ├── routes/                 # Khai báo URL → hàm xử lý
│   ├── controllers/            # Hàm xử lý request/response
│   ├── services/               # Nghiệp vụ dùng lại (tuyến xe, reload dữ liệu, ors.service gọi OpenRouteService…)
│   ├── repositories/           # Truy vấn Prisma theo từng bảng
│   ├── utils/                  # avatarStorage, gtfsLoader, geo, vietnamTime…
│   ├── scripts/create-admin.js # Tạo/cập nhật tài khoản admin
│   └── db_migration/           # SQL tạo bảng (db_table) và dữ liệu GTFS (db_data/)
│
└── TransitSmart_Routing/       # Dịch vụ tìm đường: Python + FastAPI
    ├── Dockerfile
    ├── requirements.txt
    └── app/
        ├── main.py             # Các endpoint /health, /find_route, /reload
        ├── config.py           # Hằng số: bán kính đi bộ, tốc độ, số chuyển tuyến
        ├── data.py             # Đọc dữ liệu từ PostgreSQL vào bộ nhớ (TransitData)
        └── raptor.py           # Thuật toán RAPTOR (RaptorRouter)
```

Ở bản chốt, các mã cũ không dùng đã được gỡ: `utils/polyline.util.js` (giải mã polyline của API ORS cũ, nay ORS trả GeoJSON), ba component `ErrorBoundary`, `SearchForm`, `StepList` và hàm `findRoutes` (kèm `randomWaitTime`, `randomStatus` sinh thời gian chờ ngẫu nhiên) trong `controllers/routeController.js`. Route `/api/route/find` dùng `findPaths` của `path.find.controller.js`.

Đợt dọn mã cuối (20/12/2026) gỡ tiếp các mã không còn được gọi:
- Backend: `utils/graph.js` (thuật toán Dijkstra cũ, đã được FastAPI/RAPTOR thay thế) cùng `buildGraphFromGtfs`, `initializeData`, `loadTrips`, `loadStopTimes` trong `utils/gtfsLoader.js`; `utils/findpathUtils.js`, `utils/dataLoader.js` (file rỗng), `services/routingService.js`, `services/busArrival.service.js`, `data/store.js` (kho người dùng giả trong bộ nhớ); `findNearestStop` trong `utils/geo.js`; `getCachedGeometry`/`cacheGeometry` trong `utils/routeStore.js`.
- Backend: endpoint kiểm tra kết nối `GET /api/db/test` (`routes/dbRoutes.js`, `controllers/templateController.js`) vì không xác thực và có thể trả thông báo lỗi nội bộ. Kiểm tra sức khoẻ dùng `GET /health`.
- Frontend: hook `useRouteSearch`; các hàm gọi API không dùng trong `services/api.ts` (`getRouteDetails`, `getLineDetails`, `addHistory`, `saveSearchHistory`, `saveSearchHistoryToRedis`, `getAllStops`, `getStopById`, `getStopWithTimes`, `createStop`, `healthCheck`); nút "Tìm tuyến từ đây" trong cửa sổ chi tiết điểm dừng (chưa có chức năng, trước đây chỉ đóng cửa sổ).
- Log: Backend không ghi `userId`, tên địa điểm, tọa độ hay nội dung lịch sử tìm kiếm; log truy cập (morgan) chỉ ghi phương thức, đường dẫn không kèm query string, mã trạng thái và thời gian xử lý.

---

## 2. Vai trò của từng công nghệ

| Công nghệ | Dùng ở đâu | Vai trò |
|---|---|---|
| HTML | `TransitSmart_Frontend/index.html` | Trang HTML duy nhất; React vẽ toàn bộ nội dung vào `<div id="root">` |
| CSS / Tailwind CSS 4 | `src/index.css`, thuộc tính `className` trong các component | Định dạng giao diện bằng các lớp tiện ích (`flex`, `bg-white`, `md:...` cho responsive) |
| TypeScript | Toàn bộ `src/` của Frontend | JavaScript có kiểu, phát hiện lỗi khi build (`tsc -b`) |
| React 19 | `src/pages`, `src/components` | Xây giao diện theo component, quản lý state bằng `useState`, `useEffect`, Context |
| React Router 7 | `src/App.tsx` | Điều hướng giữa các trang mà không tải lại trang |
| axios | `src/services/api.ts` | Gửi HTTP request tới Backend, tự gắn token, tự làm mới token |
| Leaflet | `components/SimpleMapViewer.tsx`, `BusRouteMap.tsx`, `WalkingRouteMap.tsx` | Hiển thị bản đồ OpenStreetMap, marker, đường đi |
| i18next | `src/i18n.ts`, `public/locales` | Đa ngôn ngữ VI/EN/JA; component gọi `t('key')` |
| Vite | `vite.config.ts` | Chạy dev server và đóng gói file production vào `dist/` |
| Node.js + Express 5 | `TransitSmart_Backend/server.js` | Web server cung cấp REST API dạng JSON |
| Prisma 5 | `prisma/schema.prisma`, `config/prisma.js`, `repositories/` | ORM: thao tác PostgreSQL bằng JavaScript thay vì viết SQL tay |
| PostgreSQL 16 | container `postgres` | Lưu người dùng, tuyến, điểm dừng, chuyến, giờ dừng, yêu thích, đánh giá |
| Redis 7 | `config/redis.js` | Lưu refresh token và lịch sử tìm kiếm (dữ liệu tạm, có hạn) |
| jsonwebtoken (JWT) | `controllers/authController.js`, `middleware/authMiddleware.js` | Cấp và kiểm tra token đăng nhập |
| bcryptjs | `authController.js`, `scripts/create-admin.js` | Băm mật khẩu trước khi lưu |
| multer | `controllers/uploadController.js` | Nhận file ảnh đại diện từ form `multipart/form-data` |
| express-rate-limit | `routes/authRoutes.js`, `middleware/findPathsLimiter.js`, `routes/uploadRoutes.js` | Chống gửi quá nhiều request |
| Python + FastAPI | `TransitSmart_Routing/app/main.py` | Dịch vụ tìm đường riêng, Backend gọi qua HTTP |
| psycopg | `TransitSmart_Routing/app/data.py` | Đọc dữ liệu lịch trình từ PostgreSQL |
| Docker, Docker Compose | `Dockerfile` ×3, `docker-compose.yml` | Đóng gói và chạy 5 container bằng một lệnh |
| Nginx | `TransitSmart_Frontend/nginx/default.conf` | Phục vụ file tĩnh React và chuyển tiếp `/api` tới Backend |

---

## 3. Các file quan trọng cần đọc

**Frontend**
- `src/App.tsx`: danh sách trang và bảo vệ trang (`ProtectedRoute`, `AdminRoute`).
- `src/contexts/AuthContext.tsx`: `login`, `register`, `logout`, `refreshUser`; lưu token vào `localStorage`.
- `src/services/api.ts`: `apiClient` (axios), `setAuthToken`, interceptor làm mới token, toàn bộ hàm gọi API.
- `src/pages/HomePage.tsx`: trang chủ tìm đường A → B và nhiều điểm (`handleSearch`, `handleWalkingModeChange`, `addWaypoint`, `moveWaypoint`).
- `src/components/WalkingModeSelector.tsx`, `src/utils/walkingMode.ts`: chọn phạm vi đi bộ Ngắn / Cân bằng / Mở rộng (mục 7.1).
- `src/components/JourneySummary.tsx`: khung "Hành trình của bạn" khi form tìm kiếm thu gọn (mục 7.2).
- `src/layouts/MainLayout.tsx`, `src/components/Header.tsx`, `src/components/Footer.tsx`: khung trang; ẩn footer ở `/` và `/map`.
- `src/utils/routeTransform.ts`: chuyển dữ liệu từ API thành dạng hiển thị (`transformRoute`, `transformJourney`).
- `src/components/RouteSummaryCard.tsx`, `src/components/SimpleMapViewer.tsx`: thẻ kết quả và bản đồ.
- `src/utils/distance.ts`, `src/components/RouteStats.tsx`: tổng quãng đường ước tính (theo điểm dừng hoặc theo đường phố ORS) và 5 thẻ tổng quan của trang chi tiết (mục 7.3).
- `src/hooks/useRouteGeometries.ts`: tải hình dạng đường (OpenRouteService) cho hành trình đang hiển thị trên bản đồ.
- `src/pages/ProfilePage.tsx`: hồ sơ, ảnh đại diện, yêu thích, lịch sử.

**Backend**
- `server.js`: thứ tự middleware và các router.
- `controllers/authController.js`: `register`, `login`, `refreshToken`, `logout`, `me`, `generateTokens`.
- `middleware/authMiddleware.js`, `middleware/adminMiddleware.js`, `middleware/optionalAuthMiddleware.js`.
- `controllers/path.find.controller.js`: `findPaths` (A → B), `findMultiStopPath` (nhiều điểm).
- `controllers/userController.js`: yêu thích và lịch sử.
- `config/redis.js`: refresh token và lịch sử trong Redis.
- `services/ors.service.js`, `controllers/ors.controller.js`: lấy hình dạng đường từ OpenRouteService, cache Redis, giới hạn lượt gọi.
- `prisma/schema.prisma`: cấu trúc cơ sở dữ liệu.

**Routing (FastAPI)**
- `app/main.py`: các endpoint.
- `app/data.py`: `TransitData.load()`.
- `app/raptor.py`: `RaptorRouter.find_routes()`, `transit_journeys()`.

**Triển khai**
- `docker-compose.yml`, ba `Dockerfile`, `nginx/default.conf`.

---

## 4. Luồng đăng ký và đăng nhập

### Đăng ký
1. **Giao diện:** `src/pages/RegisterPage.tsx` → `handleSubmit` gọi `register(...)` lấy từ `useAuth()`.
2. **Context:** `AuthContext.register` kiểm tra email có ký tự `@`, rồi gọi `registerRequest` (tức `register` trong `services/api.ts`) → `POST /api/auth/register`.
3. **Route:** `routes/authRoutes.js` → `authLimiter` (15 lần/phút) → `authController.register`.
4. **Controller `register`:**
   - kiểm tra đủ trường, email hợp lệ (`isValidEmail`), mật khẩu ≥ 6 ký tự;
   - nếu email đã tồn tại thì trả 409;
   - băm mật khẩu bằng `bcrypt.hash(password, 10)`;
   - tạo bản ghi `users` qua Prisma với `role = 'user'`;
   - gọi `generateTokens(user)` để tạo access token và refresh token;
   - trả `{ token, refreshToken, user }`, trong đó `user` đã bỏ mật khẩu (`toSafeUser`).
5. **Lưu ở trình duyệt:** `AuthContext` lưu refresh token vào `localStorage['transit-auth-refresh']`, gọi `setAuthToken(token)` và `setAuthState({ user, token })`. Một `useEffect` lưu `{ user, token }` vào `localStorage['transit-auth']`.

### Đăng nhập
- `LoginPage.handleSubmit` → `AuthContext.login` → `POST /api/auth/login` → `authController.login`.
- Controller tìm user theo email, so sánh mật khẩu bằng `bcrypt.compare`. Sai thì trả 401 "Email hoặc mật khẩu không chính xác", đúng thì gọi `generateTokens`.
- Kết quả được lưu giống như khi đăng ký. Admin được chuyển tới trang `/admin`.

### Đăng xuất
- `AuthContext.logout` → `logoutApi()` → `POST /api/auth/logout` với refresh token → `authController.logout` gọi `deleteRefreshToken` để xóa token khỏi Redis.
- Frontend xóa hai khóa trong `localStorage` và đặt lại state.

---

## 5. Luồng JWT và phân quyền

### Hai loại token (`authController.generateTokens`)

| Loại | Nội dung (payload) | Khóa ký | Hạn | Lưu ở đâu |
|---|---|---|---|---|
| Access token | `sub` (id), `email`, `name`, `role`, `isAdmin` | `JWT_SECRET` | 15 phút | `localStorage['transit-auth']`, header `Authorization` |
| Refresh token | `sub`, `type: 'refresh'`, `jti` (ngẫu nhiên) | `JWT_REFRESH_SECRET` | 7 ngày | `localStorage['transit-auth-refresh']` và Redis (`saveRefreshToken`) |

### Gửi token
`services/api.ts` → `setAuthToken(token)` gán `apiClient.defaults.headers.common.Authorization = 'Bearer <token>'`. Mọi request sau đó đều mang token.

### Kiểm tra token ở Backend
- `middleware/authMiddleware.js`: thiếu header thì trả 401 "Yêu cầu đăng nhập."; token sai hoặc hết hạn thì trả 401. Hợp lệ thì gán `req.user`.
- `middleware/optionalAuthMiddleware.js`: dùng cho tìm đường. Có token hợp lệ thì gán `req.user` (để lưu lịch sử); không có thì vẫn cho đi tiếp như khách.
- `middleware/adminMiddleware.js`: đặt sau `authMiddleware`; nếu `req.user.isAdmin` sai thì trả 403.

Ví dụ trong `routes/stops.routes.js`:
```js
router.post("/", authMiddleware, adminMiddleware, stopsController.createStop);
```
Thứ tự middleware chính là thứ tự kiểm tra: xác thực trước, phân quyền sau.

### Làm mới token tự động
Interceptor response trong `services/api.ts`:
1. Request nhận 401 (không phải các URL `/auth/`) → lấy refresh token từ `localStorage` → `POST /api/auth/refresh`.
2. `authController.refreshToken`: kiểm tra chữ ký → kiểm tra token còn trong Redis (`getUserIdFromToken`) → xóa token cũ (`deleteRefreshToken`) → cấp cặp token mới (xoay vòng refresh token).
3. Frontend lưu token mới, gọi `setAuthToken` và `onTokenRefreshed` (cập nhật state trong `AuthContext`), rồi gửi lại request ban đầu. Các request đến trong lúc đang làm mới được xếp hàng trong `failedQueue`.
4. Nếu làm mới thất bại thì xóa token và chuyển về `/login`.

### Phân quyền ở Frontend
`components/ProtectedRoute.tsx`:
- `ProtectedRoute` chuyển khách về `/login`, dùng cho `/profile`.
- `AdminRoute` chuyển người không phải admin về `/`, dùng cho các trang `/admin/*`.

Đây chỉ là lớp bảo vệ giao diện. Lớp bảo vệ thật nằm ở Backend (`authMiddleware`, `adminMiddleware`).

---

## 6. Luồng tra cứu tuyến xe

1. **Trang:** `src/pages/BusLinesPage.tsx` gồm `BusRouteSearch`, `BusRouteDetail`, `TransitTips`, `ReviewSection`.
2. **Tìm tuyến:** `BusRouteSearch.handleSearch` → `searchBusRoutes(query)` → `GET /api/bus-lines/search?q=...` → `busRoutes.controller.searchBusRoutes` → `busRoutes.service.search` → `routes.repo.searchByName` (Prisma `findMany` theo tên). Service gộp các chiều cùng `long_name` thành một tuyến.
3. **Chi tiết tuyến:** `BusRouteDetail.fetchDetails` → `getBusLineDetails(name)` → `GET /api/bus-lines/details?name=...` → `busRoutes.service.getLineDetails`: lấy các chiều của tuyến (`routesRepo.findByName`), chuyến (`tripsRepo.getByRouteId`) và danh sách điểm dừng theo thứ tự (`stopTimesRepo.getFullSchedule`).
4. **Bản đồ tuyến:** `components/BusRouteMap.tsx` vẽ các điểm dừng và đường nối bằng Leaflet.
5. **Lịch chạy:** `BusRouteSchedule` → `getBusRouteSchedule(routeId)` → `GET /api/bus-lines/schedule?routeId=...` → `busRoutes.service.getSchedule` trả giờ xuất phát từng chuyến (định dạng `HH:MM:SS`, hàm `toTimeString`).
6. **Mã tuyến dễ đọc:** `src/utils/lineName.ts` → `parseLineCode` tách mã như `01_1` thành số tuyến `01` và chiều (`_1` chiều đi, `_2` chiều về); `formatLineName` hiển thị "01 (chiều đi)" với chữ "chiều đi/về" dịch theo ngôn ngữ (`lines.outbound`, `lines.inbound`).

**Tra cứu điểm dừng:**
- `/stops` (`StopSearchPage`) tìm điểm dừng gần một địa điểm qua `GET /api/nearby`; `routeController.getNearbyStops` tính khoảng cách bằng `haversineDistance` trong `utils/geo.js`.
- Đường đi bộ tới điểm dừng: `GET /api/route/walking-route/:stopId`, hàm `getWalkingRoute`.
- `/stops/reviews` (`StopsPage`) gồm `NearbyStops` (`handleFindNearby` gọi `GET /api/nearby`), `StopDetailModal` (hiển thị khoảng cách, thời gian đi bộ và các tuyến đi qua điểm dừng lấy từ kết quả `/api/nearby`) và `ReviewSection` để đánh giá.

---

## 7. Luồng tìm đường A → B

```
HomePage.handleSearch ──POST /api/path/find──► Backend findPaths ──GET /find_route──► FastAPI RaptorRouter
        ▲                                             │                                     │
        └──── transformRoute ◄──── JSON routes ◄──────┴──── assignFilters, lưu lịch sử ◄────┘
```

1. **Chọn điểm:** `PlaceAutocomplete` gọi `searchPlaces` (`services/geocoding.ts`) tới Nominatim, chờ người dùng ngừng gõ (debounce) rồi mới gửi request. Cũng có thể chạm bản đồ (`handleMapClick` → `reverseGeocode`) hoặc dùng vị trí hiện tại (`handleUseCurrentLocation`).
2. **Gửi yêu cầu:** `HomePage.handleSearch(from, to, stops, mode)`; khi không có điểm trung gian thì gọi `findRoutes({ from, to, time, fromLabel, toLabel, walkingMode })` → `POST /api/path/find`.
3. **Backend** (`routes/path.routes.js`): `optionalAuthMiddleware` → `findPathsLimiter` (khách 10, người đăng nhập 30 lần/phút) → `findPaths`.
4. **`findPaths`** (`controllers/path.find.controller.js`):
   - chuẩn hóa dữ liệu: `normalizeCoords`, `normalizeTime` (`HH:MM`), `normalizeMaxTransfers` (0–3), `normalizeWalkingMode` (mục 7.1); sai thì trả 400 kèm `code`;
   - `searchLeg` → `callRoutingService` gửi `GET http://routing:8000/find_route?lat_from=...&max_walk_m=...` bằng axios;
   - FastAPI không trả lời thì trả 503 `ROUTING_SERVICE_UNAVAILABLE`; không có lộ trình thì trả 404 (`noRouteBody` kèm lý do, khung giờ hoạt động, bán kính đi bộ và gợi ý phạm vi rộng hơn);
   - `assignFilters` gắn nhãn ba tiêu chí: `fastest` (đến sớm nhất), `fewest_transfers` (ít đổi xe), `least_walking` (tổng khoảng cách đi bộ ngắn nhất);
   - nếu đã đăng nhập thì `saveSearchHistory` lưu lịch sử vào Redis;
   - trả `{ routes, service_hours, walking_mode, max_walk_m, ... }`.
5. **FastAPI** (`app/main.py` → `find_route`): kiểm tra tham số bằng `Query(...)` (`max_walk_m` từ 100 đến 1.000), gọi `state["router"].find_routes(...)`.
6. **Hiển thị:**
   - `transformRoute` chuyển mỗi route thành dữ liệu cho `RouteSummaryCard` (kèm `walkingMode` đã dùng);
   - khối "Lộ trình đề xuất" ở `HomePage` có nhóm nút "Sắp xếp theo" (Nhanh nhất / Ít đổi xe / Ít đi bộ) sắp xếp lại các phương án ngay trên trình duyệt, không gửi request mới (`sortedRoutes`); trang `/results` dùng `FilterTabs`;
   - `SimpleMapViewer` vẽ marker và đường đi; hình dạng đường lấy từ OpenRouteService (xem mục 8.1);
   - nút "Xem chi tiết" mở `/route-detail` (`RouteDetailPage`, truyền route qua `navigate(..., { state })`).

### Thuật toán RAPTOR ở mức tổng quan (`app/raptor.py`)
RAPTOR (Round-bAsed Public Transit Optimized Router) tìm hành trình đến sớm nhất trên lịch trình xe buýt, xử lý theo **vòng**:
- **Chuẩn bị** (`TransitData.load` trong `data.py`): đọc `stops`, `routes`, `stop_times`, `trips` từ PostgreSQL; gom các chuyến có cùng dãy điểm dừng thành **pattern**; tính sẵn các cặp điểm dừng có thể đi bộ chuyển tuyến (≤ 300 m, `_build_footpaths`).
- **Vòng 0:** từ điểm xuất phát đi bộ tới các điểm dừng trong bán kính `max_walk_m` (300/500/1.000 m theo phạm vi đi bộ, `stops_within`), ghi thời điểm tới mỗi điểm dừng.
- **Vòng k:** với mỗi điểm dừng vừa được cải thiện, xét các pattern đi qua nó, chọn chuyến sớm nhất còn bắt kịp (`earliest_trip`), cập nhật thời điểm đến các điểm dừng phía sau; sau đó cho phép đi bộ chuyển sang điểm dừng gần. Vòng k tương ứng với đi tối đa k chuyến xe (k − 1 lần chuyển tuyến).
- **Kết thúc:** từ các điểm dừng gần đích (cùng bán kính `max_walk_m`), cộng thời gian đi bộ tới đích, dựng lại hành trình bằng các con trỏ cha (`build_journey`), rồi giữ các phương án không bị phương án khác vượt trội (`select_alternatives`).

Kết quả: vài hành trình tốt nhất, khác nhau về thời gian đến, số lần chuyển tuyến và thời gian đi bộ, tương ứng ba tiêu chí ở giao diện. Nếu điểm đi và điểm đến cách nhau không quá `max_walk_m` thì có thêm phương án đi bộ thẳng (`walk_only_journey`).

### 7.1. Phạm vi đi bộ (Ngắn / Cân bằng / Mở rộng)

| Tên hiển thị | `walkingMode` | Giới hạn mỗi đoạn đi bộ |
|---|---|---|
| Ngắn | `strict` | 300 m |
| Cân bằng | `balanced` | 500 m |
| Mở rộng | `flexible` | 1.000 m (bằng giới hạn trước khi có tính năng) |

- **Áp dụng cho:** đoạn từ điểm xuất phát đến trạm đầu tiên, từ trạm cuối đến điểm đến, và đi bộ thẳng tới nơi; với A → B và từng chặng của A → C → B, A → C → D → B. **Đi bộ chuyển tuyến giữa hai trạm luôn tối đa 300 m** (`TRANSFER_RADIUS_M`, danh sách `footpaths` tính sẵn không đổi).
- **Đường chim bay:** khoảng cách tính bằng `haversine_m` như trước; quãng đường thực tế theo phố (đường ORS vẽ trên bản đồ) thường dài hơn. Cách tính thời gian đi bộ, thời gian xe chạy, giá vé, số lần chuyển tuyến không đổi.
- **Mặc định:** giao diện chọn **Cân bằng** cho tìm kiếm mới; API không nhận `walkingMode` thì dùng **flexible** (Express `DEFAULT_WALKING_MODE`, FastAPI `max_walk_m=1000`) để giữ nguyên hành vi cũ.
- **Phạm vi đi bộ khác tiêu chí sắp xếp:** phạm vi đi bộ là **điều kiện khi tìm** (Backend chỉ tìm các phương án thoả giới hạn, đổi phạm vi thì phải tìm lại); "Sắp xếp theo" chỉ **xếp lại các phương án đã tìm được** ngay trên trình duyệt.

```
WalkingModeSelector (props value/onChange) → HomePage state walkingMode
  └─ findRoutes / findMultiStopRoute({ ..., walkingMode })        (axios, services/api.ts)
       └─ POST /api/path/find | /api/path/find-multi
            └─ normalizeWalkingMode → WALKING_MODES = { strict: 300, balanced: 500, flexible: 1000 }
                 └─ searchLeg → GET /find_route?...&max_walk_m=500   (FastAPI)
                      └─ RaptorRouter.find_routes(..., max_walk_m) → transit_journeys: stops_within(..., max_walk_m)
```

- **Kiểm tra đầu vào:** `walkingMode` khác `strict`/`balanced`/`flexible` → 400 `INVALID_WALKING_MODE`; FastAPI tự trả 422 nếu `max_walk_m` ngoài 100–1.000.
- **Không tìm được:** `noRouteBody` trả `params.radius` (thông báo "trong bán kính 300 m" thay cho "1 km" cố định) và `suggested_modes`: Ngắn → gợi ý Cân bằng/Mở rộng, Cân bằng → gợi ý Mở rộng. Chỉ gợi ý khi lý do liên quan tới đi bộ (`NO_STOPS_NEAR_ORIGIN`, `NO_STOPS_NEAR_DESTINATION`, `NO_CONNECTION`); ngoài giờ hoạt động, lỗi hệ thống hay mất kết nối thì không gợi ý. Hệ thống **không tự nới** phạm vi. `getErrorMessage` (`utils/errorTranslator.ts`) ghép câu gợi ý `walkingMode.suggest.*` theo ngôn ngữ; hành trình nhiều điểm vẫn có tiền tố "Chặng n (…)".
- **State ở `HomePage` (và `MapSearchPage`):**
  - đổi phạm vi khi chưa tìm, hoặc khi đã sửa điểm đi/đến/điểm trung gian/giờ mà chưa tìm lại (`searchedKey` khác `searchInputKey(...)`): chỉ cập nhật state, không gửi request;
  - đổi phạm vi khi đầu vào không đổi: xoá ngay kết quả cũ (bản đồ không còn đường của phạm vi cũ), chờ 400 ms rồi tìm lại (`modeTimer`), bấm liên tục chỉ gửi 1 request;
  - mỗi lần tìm có số thứ tự (`searchCounter`); kết quả của request cũ về sau bị bỏ qua, không ghi đè kết quả mới;
  - lần tìm lại do đổi phạm vi gọi `handleSearch(..., mode, false)` nên form vẫn mở để so sánh tiếp (mục 7.2).
- **Lưu lại:** `walkingMode` lưu trong `sessionStorage`, trong mỗi lộ trình (`transformRoute`/`transformJourney`), trong lịch sử Redis và trong `route_data` của yêu thích; trang chi tiết, trang yêu thích và trang cá nhân hiện "Phạm vi đi bộ: … · tối đa … mỗi đoạn (đường chim bay)" (`walkingModeUsedText`).
- **Dữ liệu cũ:** lịch sử, yêu thích và kết quả trong phiên được tạo trước khi có tính năng (không có `walkingMode`) được hiểu là **Mở rộng** (`LEGACY_WALKING_MODE`, `savedWalkingMode`, `userController.listHistory`), vì trước đây giới hạn là 1.000 m. Không migration, không sửa dữ liệu cũ.

### 7.2. Bố cục trang tìm lộ trình và form thu gọn

**Bố cục (chỉ CSS Flexbox + Tailwind):**
- `MainLayout` đọc `useLocation().pathname`; ở `/` và `/map` không render `<Footer />` (điều kiện `isMapPage`).
- Khối bản đồ + sidebar: `flex flex-col md:flex-row md:h-[calc(100dvh-4rem)]` – trên máy tính cao đúng phần màn hình còn lại dưới header 4rem, nên trang không có thanh cuộn chung.
- Sidebar: `md:overflow-y-auto` là **vùng cuộn duy nhất**; danh sách kết quả bên trong không còn `overflow` riêng (trước đây có hai thanh cuộn lồng nhau).
- Bản đồ: `md:flex-1` chiếm phần còn lại; trên điện thoại `order-1 h-[45vh]` nằm trên, sidebar nằm dưới, cả trang cuộn.
- `SimpleMapViewer` và `WalkingRouteMap` tự căn khung bằng `fitBounds(..., { animate: false })`: Leaflet 1.9.4 hẹn giờ 250 ms để kết thúc hiệu ứng zoom và `map.remove()` không hủy hẹn giờ này, nên rời trang ngay sau khi bản đồ tự căn khung từng gây lỗi `_leaflet_pos` (kiểm thử trong `ors_map_ui` chế độ `fallback-mock`). Người dùng tự zoom vẫn có hiệu ứng.
- `SimpleMapViewer` dùng `ResizeObserver` gọi `map.invalidateSize()` khi khung bản đồ đổi kích thước; hàm `onMapClick` mới nhất được giữ trong `useRef` nên trang cha render lại (thu gọn form, gõ chữ) không làm vẽ lại hay đổi khung nhìn bản đồ.

**Thu gọn / mở rộng form (`HomePage`):**
- Thêm một state giao diện `formCollapsed`; dữ liệu nhập vẫn là các state cũ (`fromPlace`, `toPlace`, `waypoints`, `departureTime`, `walkingMode`), không có bản sao.
- `showSummary = formCollapsed && routes.length > 0` → render `<JourneySummary>` (props: điểm, giờ, phạm vi, `inputsChanged`, `onEdit`, `onClear`); form đầy đủ vẫn nằm trong DOM với thuộc tính `hidden={showSummary}` nên chữ đang gõ trong ô địa điểm không mất.
- `handleSearch(..., collapseOnSuccess = true)`: có kết quả → `setFormCollapsed(true)`; không tìm được hoặc lỗi → `setFormCollapsed(false)`. Mở/đóng form chỉ đổi `formCollapsed`, không gọi API.
- `inputsChanged = searchedKey !== searchInputKey(...)`: đã sửa thông tin mà chưa tìm lại thì khung tóm tắt hiện lời nhắc.
- Đầu `handleSearch` (khi dữ liệu hợp lệ) gọi `setActiveField(null)`: thoát chế độ chọn điểm trên bản đồ, bỏ viền cam và lời nhắc, chạm bản đồ không còn đổi địa điểm. `MapSearchPage` làm tương tự (trang này không có form thu gọn vì chỉ có 2 ô).

**Thanh điều hướng:** menu giữa trước đây đặt `absolute` giữa trang nên bị phần bên phải đè khi tên dài; nay nằm trong hàng flex (`flex-1 justify-center`), tên tài khoản `max-w-48 truncate` kèm `title` đầy đủ.

**Tổng thời gian hành trình:** `summary.totalDuration = minutesBetween(departure_time, arrival_time)` (`routeTransform.ts`) – gồm đi bộ, chờ xe, đi xe và thời gian dừng ở điểm trung gian; nhãn `routeDetail.duration` = "Tổng thời gian hành trình" ở trang chi tiết, trang yêu thích và `title` của ô thời gian trên thẻ kết quả.

### 7.3. Tổng quãng đường ước tính

```
Tìm đường xong → segments (đã có sẵn)
  routeDistance(route)                      → source 'stops' (theo điểm dừng), hiển thị ngay cho mọi phương án
    ├─ xe buýt: busSegmentMeters = polylineMeters(segment.path)   (Haversine giữa các trạm liên tiếp)
    ├─ đi bộ:   segment.distance = distance_meters                (đường chim bay, cùng giá trị dùng cho walkingMode)
    └─ "stop":  bỏ qua (dừng ở điểm trung gian không có quãng đường)

useRouteGeometries(activeRoute)             (chỉ phương án đang vẽ trên bản đồ, như trước)
  └─ loadSegmentGeometries → POST /api/ors/directions từng đoạn (cache trong trình duyệt + Redis ors:*)
        response { geometry, distance }     → distances[i] = distance (thiếu thì polylineMeters(geometry))
        đoạn lỗi / nối thẳng                → distances[i] = null
  state ghi kèm route đã tải; route đổi thì không trả distances của route cũ

routeDistance(route, distances)             → source 'street' khi MỌI đoạn (trừ "stop") có distances[i] > 0,
                                              nếu không thì quay về 'stops' (không cộng một phần)
formatDistance(m, i18n.language, preferKm)  → "650 m" / "4,6 km" (Intl.NumberFormat theo ngôn ngữ)
```

- Code: `src/utils/distance.ts` (hàm thuần, không gọi API); `utils/routeTransform.ts` (`loadSegmentGeometries` giữ lại `distance` ORS cùng hình dạng trong cache sẵn có); `hooks/useRouteGeometries.ts` (trả thêm `distances`). Hiển thị: `RouteSummaryCard` (prop `streetDistances` chỉ truyền cho thẻ của `activeRoute` ở `HomePage`/`MapSearchPage`; `title` và `data-source` cho biết nguồn), `components/RouteStats.tsx` (5 thẻ tổng quan, dòng nguồn dưới số km) và từng đoạn ở `RouteDetailPage`/`SavedRouteDetailPage` (dùng `distance.segmentM[idx]`, cùng nguồn với tổng).
- Backend không đổi: `ors.service.getRouteGeometry` vốn đã trả `distance` (mét) và lưu nó trong cache Redis; khi một đoạn > 50 điểm bị chia nhiều request, các phần chỉ chung điểm nối nên `distance` được cộng mỗi phần một lần (có kiểm thử trong `ors_mock`).
- **Không dùng nhầm dữ liệu:** `useRouteGeometries` lưu `route` (đối tượng) cùng kết quả; khi `route` đổi (đổi tiêu chí sắp xếp, tìm mới, đảo điểm trung gian), lần render đầu chưa chạy effect sẽ trả đường nối thẳng và `distances` rỗng thay vì dữ liệu cũ; request cũ bị huỷ bằng `AbortController`. `HomePage` chỉ truyền `streetDistances` khi `route === activeRoute`.
- Lộ trình yêu thích: tính lúc hiển thị, không lưu trường mới; mở trang yêu thích → tải ORS (thường trúng cache Redis) → cùng số với danh sách và trang chi tiết.
- Ba loại khoảng cách trong dự án: (1) theo điểm dừng – Haversine; (2) theo đường phố – `distance` ORS, chỉ để hiển thị; (3) khoảng cách đi bộ đường chim bay – dùng cho `walkingMode`, thời gian đi bộ và "Ít đi bộ". Loại (2) không được dùng ở bất kỳ nghiệp vụ nào.

**Mở lại từ lịch sử:** khi URL có `fromLabel`/`toLabel`, lần render đầu của `HomePage` không lấy `routes` cũ trong sessionStorage và lấy ngay phạm vi đi bộ của mục lịch sử (`openingHistory`). Trước đây lần render đầu vẫn hiện kết quả của lần tìm trước (khác phạm vi) trong khoảng vài chục mili giây trước khi tìm lại; đó cũng là nguyên nhân lỗi chập chờn của bộ kiểm thử `walking_history_favorites`.

---

## 8. Luồng tìm đường nhiều điểm trung gian (A → C → B, A → C → D → B)

1. **Giao diện** (`HomePage.tsx`):
   - state `waypoints` (tối đa 2);
   - các hàm `addWaypoint`, `updateWaypoint`, `removeWaypoint`, `moveWaypoint` (đổi thứ tự);
   - mỗi điểm có `stopMinutes` (thời gian dừng 0/15/30 phút).
2. `handleSearch` thấy có điểm trung gian thì gọi `findMultiStopRoute(...)` → `POST /api/path/find-multi`.
3. **Backend** (`findMultiStopPath` trong `path.find.controller.js`):
   - `readMultiStopInput`: kiểm tra số điểm (`MAX_WAYPOINTS = 2`), toạ độ, thời gian dừng (`STOP_MINUTES_OPTIONS = [0, 15, 30]`); sai thì trả 400 với mã như `INVALID_WAYPOINTS`, `INVALID_STOP_MINUTES`;
   - `findLegsInOrder`: tìm lần lượt từng chặng bằng `searchLeg` (cùng FastAPI và cùng phạm vi đi bộ như mục 7, 7.1), mỗi chặng lấy phương án **đến sớm nhất**; giờ xuất phát chặng sau = giờ đến chặng trước + thời gian dừng;
   - một chặng thất bại thì `legFailure` trả lỗi kèm `failed_leg { index, from, to }` để giao diện báo đúng chặng;
   - `summarizeJourney` cộng tổng thời gian, đi bộ, chuyển tuyến, giá vé;
   - lưu lịch sử kèm danh sách `waypoints`.
4. **Hiển thị:**
   - `transformJourney` (`utils/routeTransform.ts`) ghép các chặng;
   - `RouteSummaryCard` hiện từng chặng;
   - `JourneySteps.tsx` (`LegTitle`, `StopoverStep`) hiện các bước ở trang chi tiết;
   - `SimpleMapViewer` vẽ marker cam đánh số cho điểm trung gian (`journeyMapPoints`).
5. **Báo lỗi theo chặng:** `utils/errorTranslator.ts` → `getErrorMessage` thêm tiền tố "Chặng n (…)".

### 8.1. Vẽ đường trên bản đồ bằng OpenRouteService (dùng cho cả mục 7 và 8)

Dữ liệu GTFS của dự án **không có `shapes.txt`** (cột `shape_id` trong `trips.txt` để trống, database không có bảng hình dạng tuyến), nên không có hình dạng tuyến chính thức. Trước đây bản đồ chỉ nối thẳng toạ độ các điểm dừng. Nay Backend hỏi OpenRouteService (ORS) của HeiGIT để lấy **đường ước tính bám theo mạng lưới giao thông**. ORS chỉ phục vụ phần hiển thị: thời gian, giá vé, tuyến, điểm chuyển tuyến vẫn do RAPTOR quyết định.

```
useRouteGeometries(route)                       (React, src/hooks)
  └─ loadSegmentGeometries(segments, signal)     (utils/routeTransform.ts, cache trong bộ nhớ trình duyệt)
       └─ getORSDirections(points, profile)      (services/api.ts)  ──POST /api/ors/directions──►
            routes/ors.routes.js (rateLimiter 30 lần/phút/IP) → controllers/ors.controller.js (kiểm tra đầu vào)
              └─ services/ors.service.js getRouteGeometry: cache Redis "ors:<sha1>" → nếu chưa có:
                   POST https://api.heigit.org/openrouteservice/v2/directions/{profile}/geojson
                   header Authorization: <ORS_API_KEY>   (chỉ Backend biết key)
```

- **Điểm gửi cho ORS:** đoạn đi bộ gửi 2 điểm với profile `foot-walking`; đoạn xe buýt gửi **mọi điểm dừng hành khách đi qua** theo đúng thứ tự (`segment.path` do `bus_leg` trong `raptor.py` trả về) với profile `driving-car`. Toạ độ gửi theo thứ tự ORS `[lng, lat]`; Backend trả `geometry` theo `[lat, lng]` để Leaflet vẽ trực tiếp.
- **Quá 50 waypoint** (giới hạn của ORS): `splitWaypoints` chia thành nhiều nhóm ≤ 50 điểm, nhóm sau bắt đầu bằng điểm cuối của nhóm trước, rồi ghép lại thành một đường.
- **Tiết kiệm hạn mức** (tài khoản Basic: 2.000 lượt/chu kỳ, 40 lượt/phút):
  - chỉ tải đường cho hành trình **đang hiển thị** (trang chủ: `sortedRoutes[0]`; trang chi tiết: hành trình đang mở), không tải cho mọi phương án;
  - `useRouteGeometries` chỉ chạy lại khi đối tượng `route` đổi, không chạy theo mỗi lần render;
  - cache 2 tầng: `geometryCache` (Map trong trình duyệt, mất khi tải lại trang) và Redis ở Backend (giữ 30 ngày; "không tìm được đường" giữ 1 ngày);
  - các request trùng nhau đang chạy dùng chung một lượt gọi (`inFlight`);
  - Backend tự chặn ở 35 lượt gọi ORS thật/phút (`MAX_CALLS_PER_MINUTE`), thấp hơn 40;
  - Frontend gọi lần lượt từng đoạn; khi ORS lỗi thì tạm ngừng gọi 60 giây (`orsPausedUntil`).
- **Xử lý lỗi:** `toOrsError` đổi lỗi thành mã: `ORS_NOT_CONFIGURED` (503), `ORS_AUTH_FAILED` (502, cố ý không dùng 401 để interceptor của Frontend không tưởng là hết hạn đăng nhập), `ORS_QUOTA_EXCEEDED`/`ORS_RATE_LIMITED` (429), `ORS_TIMEOUT` (504, timeout 10 giây), `ORS_UNAVAILABLE` (502), `ORS_NO_ROUTE` (404), `ORS_BAD_GEOMETRY` (502). Khi lỗi, `loadSegmentGeometries` dùng `fallbackGeometry` (nối thẳng các điểm dừng như trước).
- **Ghi chú trên bản đồ:** mỗi đoạn có nguồn `'ors'` hoặc `'straight'`; `geometryNoticeKeys` chọn dòng chú thích `map.orsPath` (đường ước tính theo mạng lưới giao thông, không phải lộ trình xe buýt chính xác) và/hoặc `map.estimatedPath` (đoạn nối thẳng ước tính), có đủ VI/EN/JA.
- **Rời trang khi đang tải:** hook tạo `AbortController`, hủy request khi component bị gỡ hoặc đổi hành trình, và không `setState` sau khi đã hủy, nên Leaflet không vẽ lên bản đồ đã bị xoá.
- **Trang tra cứu điểm dừng:** `GET /api/route/walking-route/:stopId` (`routeController.getWalkingRoute`) cũng dùng `getRouteGeometry('foot-walking', ...)`; lỗi thì trả đường thẳng kèm `estimated: true`.

---

## 9. Luồng lưu yêu thích và lịch sử

### Yêu thích (PostgreSQL, bảng `saved_routes`)
- **Lưu:** nút "Lưu" trên `RouteSummaryCard` (prop `onSaveFavorite` ở `HomePage`) hoặc `RouteDetailPage.handleSave` → `saveFavorite({ routeId, route })` → `POST /api/user/favorites` → `userController.saveFavorite`:
  - lấy route từ bộ nhớ tạm (`utils/routeStore.getRoute`) hoặc từ dữ liệu gửi lên;
  - `prisma.saved_routes.upsert` theo cặp duy nhất `(user_id, route_id)` nên lưu lại cùng lộ trình chỉ cập nhật, không nhân bản;
  - toàn bộ lộ trình lưu ở cột JSON `route_data` (kèm `walkingMode`; mở lại yêu thích chỉ đọc `route_data`, không tìm lại).
- **Xem lại:** `ProfilePage` liệt kê (`getFavorites` → `listFavorites`); `/saved-route/:id` (`SavedRouteDetailPage.fetchRoute` → `getFavoriteById`) chỉ trả bản ghi của chính user.
- **Xóa:** `ProfilePage.handleRemoveFavorite` → `DELETE /api/user/favorites/:id` → `removeFavorite`.

### Lịch sử tìm kiếm (Redis)
- **Lưu:** tự động trong `findPaths` / `findMultiStopPath` khi đã đăng nhập, gọi `config/redis.js` → `saveSearchHistory`:
  - key `search_history:<userId>` là **sorted set**, điểm số là thời điểm tìm;
  - chỉ giữ 5 mục mới nhất, hết hạn sau 2 giờ (`SEARCH_HISTORY_TTL`);
  - mỗi mục có `walkingMode` đã dùng.
- **Xem:** `GET /api/user/history` → `userController.listHistory` → `getSearchHistory` (mục cũ chưa có `walkingMode` trả về `flexible`).
- **Tìm lại:** `ProfilePage.handleHistoryClick` điều hướng tới `/?fromLabel=...&fromLat=...&fromHistory=1&waypoints=...&walkingMode=...`; `HomePage` đọc query bằng `useSearchParams`, điền ô nhập, đặt lại phạm vi đi bộ và gọi `handleSearch`.
- **Xóa:** `handleDeleteHistory` → `DELETE /api/user/history/:id` → `removeHistory` → `deleteSearchHistoryItem`.
- **Xóa theo tài khoản:** admin xóa người dùng → `deleteSearchHistory(userId)` xóa đúng key `search_history:<userId>`; Redis chưa sẵn sàng thì bỏ qua (ghi log), key tự hết hạn theo TTL.
- **API cũ còn giữ:** `POST /api/user/history` (`userController.saveHistory`) và `POST /api/path/save-history` (`saveSearchToHistory`) vẫn hoạt động nhưng Frontend không gọi (hàm gọi tương ứng trong `services/api.ts` đã được gỡ). Lịch sử thật được lưu tự động trong `findPaths`/`findMultiStopPath`. Hai API này không gửi `walkingMode` nên mục tạo từ đó hiển thị là Mở rộng; giữ nguyên để không đổi hợp đồng API.

### Ảnh đại diện
- `ProfilePage.handleAvatarUpload` → `uploadAvatar(file)` → `POST /api/upload/avatar` (`authMiddleware` → `avatarUploadLimiter` → `uploadController.uploadAvatar`).
- Multer lưu file vào `AVATAR_DIR` (`utils/avatarStorage.js`) với tên `<userId>-<thời gian>.<đuôi>`; `hasImageSignature` kiểm tra byte đầu file đúng là ảnh; cập nhật `users.path_url`; xóa ảnh cũ bằng `removeAvatarFile`.
- Ảnh được phục vụ tại `/assets/avatar/...` bằng `express.static` trong `server.js`.

### Đánh giá điểm dừng (bảng `reviews`)
- `ReviewSection.loadReviews` → `GET /api/reviews?targetType=stop&targetId=...` → `reviewController.listReviews` (kèm `buildSummary`: tổng số và điểm trung bình).
- Gửi: `POST /api/reviews` → `upsertReview` (mỗi người một đánh giá cho mỗi đối tượng, gửi lại thì cập nhật; điểm 1–5).
- Xóa: `DELETE /api/reviews/:id`; chỉ chủ đánh giá hoặc admin được xóa.

---

## 10. Luồng quản trị và CRUD

Mọi trang admin nằm dưới `AdminRoute` + `AdminLayout`. Mọi API ghi dữ liệu đều đi qua `authMiddleware` → `adminMiddleware`.

| Chức năng | Frontend | API | Backend |
|---|---|---|---|
| Thống kê | `AdminDashboardPage.fetchStats` | `GET /api/admin/stats` | `adminController.getStats` |
| Danh sách người dùng | `AdminUsersPage.loadUsers` | `GET /api/admin/users` | `adminController.listUsers` (kèm số yêu thích, lịch sử, đánh giá) |
| Xóa người dùng | `AdminUsersPage.handleDelete` | `DELETE /api/admin/users/:id` | `adminController.deleteUser`: chặn tự xóa, xóa user (Prisma xóa dây chuyền yêu thích/đánh giá), xóa ảnh bằng `removeAvatarFile`, xóa lịch sử Redis bằng `deleteSearchHistory` |
| Tuyến xe: thêm/sửa/xóa | `components/admin/AdminBusRouteList.tsx`, `AdminBusRouteForm.tsx` | `POST/PUT/DELETE /api/bus-lines` | `busRoutes.controller.createBusRoute`, `updateBusRoute`, `deleteBusRoute` (kiểm tra dữ liệu bằng `readRouteInput`) |
| Điểm dừng: thêm/sửa/xóa | `AdminStopsPage.handleCreateStop`, `handleUpdateStop`, `handleDeleteStop` | `POST/PUT/DELETE /api/stop` | `stops.controller.createStop`, `updateStop`, `deleteStop` (kiểm tra bằng `readStopInput`) |

**Reload dữ liệu tìm đường:** sau khi thêm, sửa hoặc xóa thành công, controller gọi `reloadRoutingData()` (`services/routingData.service.js`). Hàm này:
1. `reloadGtfs()` xóa bộ nhớ tạm dữ liệu của Backend (`utils/gtfsLoader.js`);
2. gửi `POST http://routing:8000/reload` để FastAPI đọc lại PostgreSQL và tạo `RaptorRouter` mới.

Admin cũng có thể gọi thủ công `POST /api/reload`. Endpoint `/reload` của FastAPI không mở ra ngoài; chỉ Backend gọi được trong mạng Docker.

---

## 11. Cấu trúc cơ sở dữ liệu

Định nghĩa trong `TransitSmart_Backend/prisma/schema.prisma` (SQL tương ứng: `db_migration/db_table`).

```
users 1 ──── n saved_routes        (saved_routes.user_id → users.id, xóa dây chuyền)
users 1 ──── n reviews             (reviews.user_id → users.id, xóa dây chuyền)
routes 1 ─── n trips               (trips.route_id → routes.id)
trips 1 ──── n stop_times          (stop_times.trip_id → trips.trip_id)
stops 1 ──── n stop_times          (stop_times.stop_id → stops.id)
```

| Bảng | Cột chính | Ý nghĩa |
|---|---|---|
| `users` | `id` (UUID), `name`, `email` (duy nhất), `password` (bcrypt), `role` (`user`/`admin`), `path_url` (ảnh), `created_at` | Tài khoản |
| `saved_routes` | `id`, `user_id`, `route_id`, `title`, `route_data` (JSON), `saved_at`; duy nhất `(user_id, route_id)` | Lộ trình yêu thích |
| `reviews` | `id`, `user_id`, `target_type` (`stop`/`route`), `target_id`, `rating` 1–5, `comment` | Đánh giá |
| `routes` | `id` (vd. `01_1` = tuyến 01 chiều đi), `short_name`, `long_name` (vd. "Tuyến 01"), `type`, `fare`, `forward_direction` | Tuyến theo từng chiều (224 bản ghi = 112 tuyến × 2 chiều) |
| `trips` | `trip_id`, `route_id` | Một chuyến xe cụ thể của tuyến |
| `stop_times` | khóa chính `(trip_id, stop_sequence)`, `stop_id`, `arrival_time`, `departure_time` | Giờ xe tới từng điểm dừng |
| `stops` | `id`, `name`, `lat`, `lng`, `type` | Điểm dừng |

Bốn bảng `routes`, `trips`, `stop_times`, `stops` theo mô hình **GTFS** (General Transit Feed Specification), chuẩn dữ liệu lịch trình giao thông công cộng.

Dữ liệu **không** nằm trong PostgreSQL:
- refresh token (`refresh_token:<token>`, `user_tokens:<userId>`) và lịch sử tìm kiếm (`search_history:<userId>`) nằm trong Redis;
- ảnh đại diện nằm trong thư mục/volume `avatar`.

---

## 12. Docker và Nginx trong dự án

```
Trình duyệt ─► 127.0.0.1:8080 ─► [frontend: Nginx]
                                   ├─ /api/*, /assets/avatar/* ─► [backend:4000]
                                   └─ còn lại ─► file trong /usr/share/nginx/html (React đã build)
[backend] ─► [postgres:5432], [redis:6379], [routing:8000]
[routing] ─► [postgres:5432]
```

- **Dockerfile Frontend** (multi-stage):
  - giai đoạn 1 `node:22-alpine` chạy `npm ci` và `npm run build` ra `dist/`;
  - giai đoạn 2 `nginx:1.27-alpine` chỉ chép `dist/` và `nginx/default.conf`, nên image nhẹ và không chứa mã nguồn hay `node_modules`.
- **Dockerfile Backend:** `npm ci`, `npx prisma generate` (sinh Prisma Client), chạy `node server.js` bằng user `node` (không phải root), có `HEALTHCHECK` gọi `/health`.
- **Dockerfile Routing:** `pip install -r requirements.txt`, chạy `uvicorn app.main:app --host 0.0.0.0 --port 8000`.
- **`nginx/default.conf`:**
  - `location /api/` → `proxy_pass http://backend:4000`: trình duyệt chỉ nói chuyện với một địa chỉ (`localhost:8080`) nên không phát sinh CORS, và Frontend gọi API bằng đường dẫn tương đối (`API_BASE = ''` trong `api.ts`);
  - `location /` → `try_files $uri $uri/ /index.html`: mọi đường dẫn như `/profile` đều trả `index.html` để React Router xử lý (SPA fallback);
  - `client_max_body_size 5m` cho phép upload ảnh.
- **`docker-compose.yml`:**
  - 5 service cùng mạng `transitsmart_default`, gọi nhau bằng **tên service** (DNS nội bộ của Docker), ví dụ `DATABASE_URL=...@postgres:5432/...`;
  - chỉ `frontend` có `ports` ra host; các service khác chỉ `expose` hoặc không mở cổng;
  - `volumes`: `postgres_data`, `redis_data`, `avatar_data` giữ dữ liệu khi xóa/tạo lại container;
  - `depends_on: condition: service_healthy` cùng `healthcheck` bảo đảm thứ tự khởi động;
  - biến môi trường lấy từ file `.env` ở thư mục gốc (`${JWT_SECRET:?...}` bắt buộc phải có).
- **`docker-compose.dev.yml`:** chỉ thêm cổng `127.0.0.1:5432` và `6379` để chạy Backend/Vite/FastAPI trực tiếp trên máy. Khi đó Vite chuyển tiếp `/api` tới `localhost:4000` (`server.proxy` trong `vite.config.ts`).

---

## 13. Liên hệ với kiến thức môn Công nghệ Web

| Kiến thức | Thể hiện trong mã nguồn |
|---|---|
| **HTML** | `index.html` với `<div id="root">`; JSX trong component sinh ra thẻ HTML ngữ nghĩa: `<form>`, `<input>`, `<label>`, `<button type="submit">`, `<table>` ở trang admin, `<article>` cho thẻ kết quả, thuộc tính `alt` cho ảnh |
| **CSS** | Tailwind trong `className`: flexbox/grid (`flex`, `grid`, `flex-1`, `order-*`), khoảng cách, màu; viewport (`h-[calc(100dvh-4rem)]`), `overflow-y-auto` cho một vùng cuộn, `truncate` (dấu "…" cho tên dài), thuộc tính `hidden`; responsive bằng tiền tố `md:`, `lg:` (vd. `HomePage` đổi bố cục bản đồ/sidebar theo `isDesktop`); biến CSS `--sidebar-width` ở `MapSearchPage`; hiệu ứng `transition`, `animate-spin` |
| **JavaScript** | `async/await`, `fetch`/axios, Promise (`Promise.all` trong `ProfilePage.loadProfile`), xử lý sự kiện, `localStorage`/`sessionStorage`, `setTimeout` (debounce trong `PlaceAutocomplete`), thao tác mảng `map/filter/reduce`, hàm thuần tính toán (`routeDistance` cộng quãng đường bằng công thức Haversine hoặc từ `distance` ORS trong JSON), xử lý bất đồng bộ có huỷ (`AbortController` trong `useRouteGeometries`) (vd. `assignFilters`) |
| **React** | Component hàm, props (vd. `RouteSummaryCard`, `WalkingModeSelector` nhận `value`/`onChange`, `JourneySummary` nhận `onEdit`), state `useState` (vd. `walkingMode`, `formCollapsed`), render có điều kiện (khung tóm tắt / form, footer theo trang), "nâng state lên" component cha (`HomePage` giữ phạm vi đi bộ, component con chỉ hiển thị), hiệu ứng phụ `useEffect`, `useRef`, `useCallback`/`useMemo` (`AuthContext`), Context API (`AuthContext`, `useAuth`), React Router (`Routes`, `useNavigate`, `useSearchParams`, `Navigate`), danh sách có `key` |
| **Web API / REST** | Endpoint theo tài nguyên: `GET /api/stop`, `POST /api/stop`, `PUT /api/stop/:id`, `DELETE /api/stop/:id`; mã trạng thái 200/201/204/400/401/403/404/409/429/503; dữ liệu JSON (vd. `walkingMode` trong body `POST /api/path/find`, `max_walk_m` trong query của FastAPI, giá trị mặc định để tương thích client cũ); `multipart/form-data` khi upload |
| **Backend** | Express: router, middleware nối chuỗi (`authMiddleware → adminMiddleware → controller`); tách lớp route → controller → service → repository; ORM Prisma; Redis làm bộ nhớ tạm; gọi dịch vụ khác qua HTTP (Backend → FastAPI) |
| **Security** | Băm mật khẩu bcrypt; JWT access/refresh, refresh token lưu Redis và xoay vòng; phân quyền admin ở server; giới hạn tốc độ; kiểm tra đầu vào (toạ độ, giờ, email, file ảnh bằng chữ ký byte); chống path traversal khi xóa ảnh (`removeAvatarFile`); secret qua biến môi trường, `.env` không đưa lên Git; khóa OpenRouteService chỉ nằm ở Backend (Frontend gọi qua `/api/ors/directions`, không có biến `VITE_*` chứa key, log không ghi key); container không chạy bằng root; database không mở cổng ra ngoài |
| **Deployment** | Dockerfile, multi-stage build, `.dockerignore`, Docker Compose, volume, healthcheck, reverse proxy Nginx, biến môi trường, sao lưu `pg_dump` |
| **Đa ngôn ngữ (i18n)** | `i18n.ts` nạp `public/locales/<lng>/translation.json` qua HTTP; `t('key')`; ngôn ngữ lưu ở `localStorage['i18nextLng']`; `LanguageSwitcher.tsx`; định dạng số theo ngôn ngữ bằng `Intl.NumberFormat` (quãng đường `4,6 km` / `4.6 km`, `utils/distance.ts`) |

---

## 14. Thứ tự nên đọc các file

1. `README.md` (thư mục gốc): cách chạy, kiến trúc, giới hạn.
2. `docker-compose.yml`, `TransitSmart_Frontend/nginx/default.conf`: hệ thống gồm những phần nào, nói chuyện với nhau ra sao.
3. `TransitSmart_Backend/prisma/schema.prisma`: dữ liệu có những bảng nào.
4. `TransitSmart_Backend/server.js`: danh sách API.
5. `routes/authRoutes.js` → `controllers/authController.js` → `middleware/authMiddleware.js`, `adminMiddleware.js` → `config/redis.js` (phần refresh token).
6. `TransitSmart_Frontend/src/main.tsx` → `App.tsx` → `contexts/AuthContext.tsx` → `services/api.ts`.
7. `pages/LoginPage.tsx`, `pages/RegisterPage.tsx`, `components/Header.tsx`, `components/ProtectedRoute.tsx`.
8. `pages/HomePage.tsx` → `components/JourneySummary.tsx` → `components/WalkingModeSelector.tsx` → `utils/walkingMode.ts` → `utils/routeTransform.ts` → `utils/distance.ts` → `components/RouteSummaryCard.tsx` → `components/RouteStats.tsx` → `components/SimpleMapViewer.tsx` → `hooks/useRouteGeometries.ts` → Backend `services/ors.service.js`.
9. `routes/path.routes.js` → `controllers/path.find.controller.js` (`findPaths`, rồi `findMultiStopPath`).
10. `TransitSmart_Routing/app/main.py` → `config.py` → `data.py` → `raptor.py` (chỉ cần nắm ý tưởng ở mục 7).
11. `pages/ProfilePage.tsx` → `controllers/userController.js` → `controllers/uploadController.js` → `utils/avatarStorage.js`.
12. `pages/BusLinesPage.tsx` → `components/BusRouteSearch.tsx`, `BusRouteDetail.tsx`, `BusRouteSchedule.tsx` → `services/busRoutes.service.js` → `repositories/`.
13. `pages/StopsPage.tsx`, `components/NearbyStops.tsx`, `StopDetailModal.tsx`, `ReviewSection.tsx` → `controllers/reviewController.js`, `controllers/stops.controller.js`.
14. `pages/admin/*` → `controllers/adminController.js`, `busRoutes.controller.js`, `stops.controller.js` → `services/routingData.service.js`.
15. `src/i18n.ts`, `public/locales/vi/translation.json`, `components/LanguageSwitcher.tsx`.
16. Ba `Dockerfile` và `.dockerignore`.

### Gợi ý tự thực hành
- Đặt `console.log` trong `findPaths` rồi tìm đường để thấy dữ liệu đi qua Backend (`docker compose logs -f backend`).
- Mở DevTools → tab Network: quan sát `POST /api/path/find`, header `Authorization`, và request `/auth/refresh` khi access token hết hạn.
- Mở DevTools → Application → Local Storage để xem `transit-auth`, `transit-auth-refresh`, `i18nextLng`.
- Thử gọi API admin bằng tài khoản user để thấy lỗi 403.
- Xem dữ liệu Redis: `docker compose exec redis redis-cli --scan --pattern 'search_history:*'`.
- Xem cache đường ORS và số lượt gọi ORS thật: `docker compose exec redis redis-cli --scan --pattern 'ors:*'`, `docker compose logs backend | grep "\[ORS\] call"`.
