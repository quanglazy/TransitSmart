require('dotenv').config();
const express = require('express');
const cors = require('cors');
const morgan = require('morgan');

const routeRoutes = require('./routes/routeRoutes');
const searchRoutes = require('./routes/searchRoutes');
const authRoutes = require('./routes/authRoutes');
const userRoutes = require('./routes/userRoutes');
const stopRoutes = require('./routes/stops.routes');
const adminRoutes = require('./routes/adminRoutes');
const reviewRoutes = require('./routes/reviewRoutes');
const busRoutes = require('./routes/busRoutes.routes');
const pathRoutes = require('./routes/path.routes');
const orsRoutes = require('./routes/ors.routes');
const uploadRoutes = require('./routes/uploadRoutes');
const { getNearbyStops } = require('./controllers/routeController');
const { reloadRoutingData } = require('./services/routingData.service');
const authMiddleware = require('./middleware/authMiddleware');
const adminMiddleware = require('./middleware/adminMiddleware');
const { AVATAR_DIR } = require('./utils/avatarStorage');

const app = express();
const PORT = process.env.PORT || 4000;

// Nếu chạy sau proxy / Docker, cần để trust proxy
app.set('trust proxy', 1);

app.use(cors());
app.use(express.json());
// Log truy cập không ghi query string để tránh lộ tọa độ và từ khóa tìm kiếm của người dùng
morgan.token('path-only', (req) => req.originalUrl.split('?')[0]);
app.use(morgan(':method :path-only :status :response-time ms'));

app.use('/assets/avatar', express.static(AVATAR_DIR, { index: false }));

// Health check
app.get('/health', (req, res) =>
  res.json({ status: 'ok', timestamp: Date.now() })
);

// Reload GTFS cache endpoint
app.post('/api/reload', authMiddleware, adminMiddleware, async (req, res) => {
  const routingReloaded = await reloadRoutingData();
  res.json({ message: 'Cache cleared. Data will be reloaded on next request.', routingReloaded });
});

// Các route
app.use('/api/route', routeRoutes);
app.get('/api/nearby', getNearbyStops);
app.use('/api/search', searchRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/user', userRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/reviews', reviewRoutes);
app.use('/api/stop', stopRoutes);
app.use('/api/bus-lines', busRoutes);
app.use('/api/path', pathRoutes);
app.use('/api/ors', orsRoutes);
app.use('/api/upload', uploadRoutes);

// 404 handler
app.use((req, res) => {
  res.status(404).json({ message: 'Endpoint không tồn tại' });
});

// Error handler
app.use((err, req, res, next) => {
  console.error('Server error:', err);
  res.status(500).json({ message: 'Đã xảy ra lỗi nội bộ.' });
});

// Start server
app.listen(PORT, () => {
  console.log(`TransitSmart API running on port ${PORT}`);
});
