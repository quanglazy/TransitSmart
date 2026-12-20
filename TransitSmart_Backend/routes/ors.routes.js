const express = require('express');
const router = express.Router();
const orsController = require('../controllers/ors.controller');
const rateLimiter = require('../middleware/rateLimiter');

// Mỗi IP tối đa 30 request/phút; ors.service còn giới hạn chung 35 lượt gọi ORS thật/phút
const orsLimiter = rateLimiter({ windowMs: 60_000, max: 30 });

// POST /api/ors/directions - Lấy hình dạng đường hiển thị trên bản đồ
router.post('/directions', orsLimiter, orsController.getDirections);

module.exports = router;
