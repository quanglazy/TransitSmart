const express = require('express');
const rateLimit = require('express-rate-limit');
const { findPaths, findMultiStopPath, saveSearchToHistory } = require('../controllers/path.find.controller');
const optionalAuthMiddleware = require('../middleware/optionalAuthMiddleware');
const authMiddleware = require('../middleware/authMiddleware');
const findPathsLimiter = require('../middleware/findPathsLimiter');

const router = express.Router();

/**
 * Rate limiter for save history
 * 20 req/min per authenticated user
 */
const saveHistoryLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => `save-history-${req.user.sub}`,
    handler: (req, res) => {
        return res.status(429).json({
            message: 'Quá nhiều yêu cầu lưu lịch sử. Vui lòng thử lại sau một phút.',
            retryAfter: req.rateLimit?.resetTime
        });
    }
});

/**
 * POST /api/path/find
 * Optional authentication
 */
// codeql:ignore MissingRateLimiting "Rate limiter applied via findPathsLimiter"
router.post(
    '/find',
    optionalAuthMiddleware,
    findPathsLimiter,
    findPaths
);

/**
 * POST /api/path/find-multi
 * Optional authentication
 */
// codeql:ignore MissingRateLimiting "Rate limiter applied via findPathsLimiter"
router.post(
    '/find-multi',
    optionalAuthMiddleware,
    findPathsLimiter,
    findMultiStopPath
);

/**
 * POST /api/path/save-history
 * Requires authentication
 */
// codeql:ignore MissingRateLimiting "Rate limiter applied via saveHistoryLimiter"
router.post(
    '/save-history',
    authMiddleware,
    saveHistoryLimiter,
    saveSearchToHistory
);

module.exports = router;
