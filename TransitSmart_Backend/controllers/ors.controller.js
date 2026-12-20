const { PROFILES, getRouteGeometry } = require('../services/ors.service');

const MAX_POINTS = 200; // Một đoạn xe buýt dài nhất cũng ít hơn số này; chặn request bất thường

const isLngLat = (point) =>
    Array.isArray(point) && point.length === 2 &&
    Number.isFinite(point[0]) && Number.isFinite(point[1]) &&
    Math.abs(point[0]) <= 180 && Math.abs(point[1]) <= 90;

/**
 * POST /api/ors/directions
 * Body: { profile: 'foot-walking' | 'driving-car', coordinates: [[lng, lat], ...] }
 * Trả về: { success: true, geometry: [[lat, lng], ...], distance, duration, cached }
 * Lỗi:    { success: false, code: 'ORS_...' } – Frontend tự chuyển sang đường nối thẳng.
 */
const getDirections = async (req, res) => {
    const { coordinates, profile = 'foot-walking' } = req.body || {};

    if (!Array.isArray(coordinates) || coordinates.length < 2 || coordinates.length > MAX_POINTS
        || !coordinates.every(isLngLat)) {
        return res.status(400).json({ success: false, code: 'ORS_INVALID_INPUT', message: 'At least 2 coordinates are required' });
    }
    if (!PROFILES.includes(profile)) {
        return res.status(400).json({ success: false, code: 'ORS_INVALID_INPUT', message: `Invalid profile. Must be one of: ${PROFILES.join(', ')}` });
    }

    try {
        const result = await getRouteGeometry(profile, coordinates);
        return res.json({ success: true, ...result });
    } catch (error) {
        if (!error.code?.startsWith('ORS_')) {
            console.error('[ORS] unexpected error:', error.message);
        }
        // Không dùng HTTP 401 để Frontend không nhầm với hết hạn đăng nhập
        return res.status(error.status || 500).json({ success: false, code: error.code || 'ORS_FAILED' });
    }
};

module.exports = {
    getDirections
};
