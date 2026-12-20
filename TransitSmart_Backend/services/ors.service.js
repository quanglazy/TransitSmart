/**
 * OpenRouteService (HeiGIT) – chỉ dùng để lấy HÌNH DẠNG ĐƯỜNG hiển thị trên bản đồ.
 * Không ảnh hưởng tới thời gian, giá vé hay kết quả RAPTOR.
 *
 * Tài liệu: https://giscience.github.io/openrouteservice/api-reference/endpoints/directions/
 * Host cũ api.openrouteservice.org đã bị gỡ (2026-11-24), dùng api.heigit.org.
 */
const crypto = require('crypto');
const axios = require('axios');
const { getRedisClient } = require('../config/redis');

const ORS_DIRECTIONS_URL = 'https://api.heigit.org/openrouteservice/v2/directions';
const PROFILES = ['foot-walking', 'driving-car'];
const MAX_WAYPOINTS = 50;          // Giới hạn waypoint của ORS cho một request Directions
const MAX_CALLS_PER_MINUTE = 35;   // Thấp hơn hạn mức 40 request/phút của tài khoản Basic
const REQUEST_TIMEOUT_MS = 10000;
const CACHE_TTL_SECONDS = 30 * 24 * 60 * 60;   // Đường đi gần như không đổi: giữ 30 ngày
const NO_ROUTE_TTL_SECONDS = 24 * 60 * 60;     // "Không tìm được đường": giữ 1 ngày
const CACHE_PREFIX = 'ors:';

class OrsError extends Error {
    constructor(code, status) {
        super(code);
        this.code = code;     // ORS_NOT_CONFIGURED, ORS_AUTH_FAILED, ORS_QUOTA_EXCEEDED, ...
        this.status = status; // HTTP status trả về cho Frontend
    }
}

// Bộ đếm số request thật đã gửi tới ORS (trong 1 phút gần nhất và từ lúc backend khởi động)
let recentCalls = [];
let totalCalls = 0;

function reserveCall() {
    const now = Date.now();
    recentCalls = recentCalls.filter((ts) => now - ts < 60_000);
    if (recentCalls.length >= MAX_CALLS_PER_MINUTE) {
        throw new OrsError('ORS_RATE_LIMITED', 429);
    }
    recentCalls.push(now);
    totalCalls += 1;
    return totalCalls;
}

/** Chia danh sách điểm thành các nhóm ≤ 50 điểm, nhóm sau bắt đầu bằng điểm cuối của nhóm trước. */
function splitWaypoints(points) {
    const chunks = [];
    for (let start = 0; start < points.length - 1; start += MAX_WAYPOINTS - 1) {
        chunks.push(points.slice(start, start + MAX_WAYPOINTS));
    }
    return chunks;
}

function isValidLine(coords) {
    return Array.isArray(coords) && coords.length >= 2 && coords.every((c) =>
        Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]) &&
        Math.abs(c[0]) <= 180 && Math.abs(c[1]) <= 90);
}

function toOrsError(error) {
    if (error instanceof OrsError) return error;
    if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') return new OrsError('ORS_TIMEOUT', 504);
    if (!error.response) return new OrsError('ORS_UNAVAILABLE', 502);

    const status = error.response.status;
    const orsCode = error.response.data?.error?.code;
    if (status === 401 || status === 403) return new OrsError('ORS_AUTH_FAILED', 502);
    if (status === 429) return new OrsError('ORS_QUOTA_EXCEEDED', 429);
    if (status === 404 || orsCode === 2009 || orsCode === 2010) return new OrsError('ORS_NO_ROUTE', 404);
    return new OrsError('ORS_FAILED', 502);
}

/** Gọi ORS một lần cho tối đa 50 điểm [lng, lat]. Trả về toạ độ GeoJSON [lng, lat]. */
async function requestOrs(profile, points, apiKey) {
    const callNumber = reserveCall();
    // Chỉ ghi profile và số điểm; KHÔNG ghi API key hay header
    console.log(`[ORS] call #${callNumber}: ${profile}, ${points.length} points`);

    try {
        const response = await axios.post(
            `${ORS_DIRECTIONS_URL}/${profile}/geojson`,
            { coordinates: points },
            {
                headers: { Authorization: apiKey, 'Content-Type': 'application/json' },
                timeout: REQUEST_TIMEOUT_MS,
            }
        );
        const feature = response.data?.features?.[0];
        const coords = feature?.geometry?.coordinates;
        if (!isValidLine(coords)) throw new OrsError('ORS_BAD_GEOMETRY', 502);
        return {
            coords,
            distance: feature.properties?.summary?.distance || 0,
            duration: feature.properties?.summary?.duration || 0,
        };
    } catch (error) {
        const orsError = toOrsError(error);
        console.warn(`[ORS] call #${callNumber} failed: ${orsError.code} (HTTP ${error.response?.status || '-'})`);
        throw orsError;
    }
}

async function readCache(key) {
    try {
        const client = getRedisClient();
        const value = client ? await client.get(key) : null;
        return value ? JSON.parse(value) : null;
    } catch {
        return null; // Redis lỗi thì bỏ qua cache
    }
}

async function writeCache(key, value, ttl) {
    try {
        const client = getRedisClient();
        if (client) await client.setex(key, ttl, JSON.stringify(value));
    } catch {
        // Bỏ qua: không cache được thì lần sau gọi lại
    }
}

// Các request đang chạy, để hai người dùng hỏi cùng một đường chỉ tốn một lượt gọi ORS
const inFlight = new Map();

/**
 * Lấy hình dạng đường bám theo mạng lưới giao thông.
 * @param {string} profile 'foot-walking' | 'driving-car'
 * @param {Array<[number, number]>} points Danh sách điểm theo thứ tự [lng, lat]
 * @returns {Promise<{geometry: Array<[number, number]>, distance: number, duration: number, cached: boolean}>}
 *          geometry theo thứ tự [lat, lng] để Leaflet vẽ trực tiếp
 */
async function getRouteGeometry(profile, points) {
    const apiKey = process.env.ORS_API_KEY;
    if (!apiKey) throw new OrsError('ORS_NOT_CONFIGURED', 503);

    const id = points.map(([lng, lat]) => `${lng.toFixed(5)},${lat.toFixed(5)}`).join(';');
    const key = CACHE_PREFIX + crypto.createHash('sha1').update(`${profile}|${id}`).digest('hex');

    const cached = await readCache(key);
    if (cached?.noRoute) throw new OrsError('ORS_NO_ROUTE', 404);
    if (cached) return { ...cached, cached: true };

    if (!inFlight.has(key)) {
        const task = (async () => {
            try {
                const line = [];
                let distance = 0;
                let duration = 0;
                for (const chunk of splitWaypoints(points)) {
                    const part = await requestOrs(profile, chunk, apiKey);
                    // Bỏ điểm đầu của phần sau vì trùng điểm cuối của phần trước
                    line.push(...(line.length ? part.coords.slice(1) : part.coords));
                    distance += part.distance;
                    duration += part.duration;
                }
                const result = {
                    geometry: line.map(([lng, lat]) => [lat, lng]),
                    distance: Math.round(distance),
                    duration: Math.round(duration),
                };
                await writeCache(key, result, CACHE_TTL_SECONDS);
                return result;
            } catch (error) {
                if (error.code === 'ORS_NO_ROUTE') await writeCache(key, { noRoute: true }, NO_ROUTE_TTL_SECONDS);
                throw error;
            } finally {
                inFlight.delete(key);
            }
        })();
        inFlight.set(key, task);
    }

    const result = await inFlight.get(key);
    return { ...result, cached: false };
}

module.exports = {
    PROFILES,
    MAX_WAYPOINTS,
    OrsError,
    getRouteGeometry,
    splitWaypoints,
};
