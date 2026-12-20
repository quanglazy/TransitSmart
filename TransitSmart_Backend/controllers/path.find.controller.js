const crypto = require('crypto');
const axios = require('axios');
const config = require('../config/env.config');
const { saveSearchHistory } = require('../config/redis');
const { getVietnamTimeString } = require('../utils/vietnamTime');

const DEFAULT_MAX_TRANSFERS = 2;
const MAX_TRANSFERS_LIMIT = 3;
const MAX_WAYPOINTS = 2;
const STOP_MINUTES_OPTIONS = [0, 15, 30];
const SECONDS_PER_DAY = 24 * 3600;
const WALKING_MODES = { strict: 300, balanced: 500, flexible: 1000 };
const DEFAULT_WALKING_MODE = 'flexible';
const WIDER_WALKING_MODES = { strict: ['balanced', 'flexible'], balanced: ['flexible'], flexible: [] };
const WALK_RELATED_REASONS = ['no_stops_near_origin', 'no_stops_near_destination', 'no_connection'];

const NO_ROUTE_MESSAGES = {
    outside_service_hours: {
        code: 'OUTSIDE_SERVICE_HOURS',
        message: 'Không tìm thấy lộ trình: không còn chuyến xe buýt phù hợp sau giờ khởi hành đã chọn.',
    },
    no_stops_near_origin: {
        code: 'NO_STOPS_NEAR_ORIGIN',
        message: 'Không tìm thấy lộ trình: không có trạm xe buýt nào trong bán kính {radius} m quanh điểm đi.',
    },
    no_stops_near_destination: {
        code: 'NO_STOPS_NEAR_DESTINATION',
        message: 'Không tìm thấy lộ trình: không có trạm xe buýt nào trong bán kính {radius} m quanh điểm đến.',
    },
    no_connection: {
        code: 'NO_CONNECTION',
        message: 'Không tìm thấy lộ trình xe buýt phù hợp với số lần chuyển tuyến cho phép.',
    },
};

function normalizeCoords(coords) {
    let lat;
    let lng;
    if (Array.isArray(coords)) {
        [lat, lng] = coords;
    } else if (coords && typeof coords === 'object') {
        lat = coords.lat;
        lng = coords.lng ?? coords.lon;
    }
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
    return { lat, lng };
}

function normalizeTime(time) {
    if (time === undefined || time === null || time === '') {
        return getVietnamTimeString();
    }
    if (typeof time !== 'string') return null;
    const match = time.match(/^(\d{2}):(\d{2})(?::(\d{2}))?$/);
    if (!match) return null;
    const [, hours, minutes, seconds = '00'] = match;
    if (Number(hours) > 23 || Number(minutes) > 59 || Number(seconds) > 59) return null;
    return `${hours}:${minutes}:${seconds}`;
}

function normalizeMaxTransfers(value) {
    if (value === undefined || value === null || value === '') return DEFAULT_MAX_TRANSFERS;
    const number = Number(value);
    if (!Number.isInteger(number) || number < 0 || number > MAX_TRANSFERS_LIMIT) return null;
    return number;
}

function normalizeWalkingMode(value) {
    if (value === undefined || value === null || value === '') return DEFAULT_WALKING_MODE;
    return Object.keys(WALKING_MODES).includes(value) ? value : null;
}

const INVALID_WALKING_MODE = {
    code: 'INVALID_WALKING_MODE',
    message: 'Phạm vi đi bộ không hợp lệ. Chỉ chấp nhận strict, balanced hoặc flexible.',
};

function buildRouteId(fromCoords, toCoords, route) {
    const signature = route.segments
        .filter((segment) => segment.mode === 'bus')
        .map((segment) => `${segment.trip_id}:${segment.from_stop}:${segment.to_stop}`)
        .join('|');
    const raw = `${fromCoords.lat},${fromCoords.lng}|${toCoords.lat},${toCoords.lng}|${signature}`;
    return `route_${crypto.createHash('sha1').update(raw).digest('hex').slice(0, 16)}`;
}

function compareByArrival(a, b) {
    return a.details.arrival_sec - b.details.arrival_sec || a.details.total_time_sec - b.details.total_time_sec;
}

function pickBest(routes, compare) {
    return routes.reduce((best, route) => (compare(route, best) < 0 ? route : best));
}

function assignFilters(routes) {
    const tags = [
        ['fastest', compareByArrival],
        ['fewest_transfers', (a, b) => a.details.transfers_count - b.details.transfers_count || compareByArrival(a, b)],
        ['least_walking', (a, b) => a.details.walking_distance_m - b.details.walking_distance_m || compareByArrival(a, b)],
    ];
    routes.forEach((route) => { route.filters = []; });
    tags.forEach(([tag, compare]) => {
        pickBest(routes, compare).filters.push(tag);
    });
}

function toClientRoute(route, fromCoords, toCoords) {
    const firstBus = route.segments.find((segment) => segment.mode === 'bus');
    return {
        route_id: buildRouteId(fromCoords, toCoords, route),
        summary: route.summary,
        details: route.details,
        segments: route.segments,
        origin_stop: firstBus ? {
            id: firstBus.from_stop,
            name: firstBus.fromStopName,
            lat: firstBus.from_coordinates.lat,
            lon: firstBus.from_coordinates.lng,
        } : null,
        destination_coordinates: { lat: toCoords.lat, lng: toCoords.lng },
    };
}

function timeToSeconds(time) {
    const [hours, minutes, seconds = 0] = time.split(':').map(Number);
    return hours * 3600 + minutes * 60 + seconds;
}

function secondsToTime(totalSeconds) {
    const pad = (value) => String(value).padStart(2, '0');
    return `${pad(Math.floor(totalSeconds / 3600))}:${pad(Math.floor((totalSeconds % 3600) / 60))}:${pad(totalSeconds % 60)}`;
}

function readLabel(label, fallback) {
    return (typeof label === 'string' && label.trim().slice(0, 200)) || fallback;
}

function noRouteBody(reason, serviceHours, departureTime, walkingMode) {
    const info = NO_ROUTE_MESSAGES[reason] || NO_ROUTE_MESSAGES.no_connection;
    const radius = WALKING_MODES[walkingMode];
    return {
        code: info.code,
        message: info.message.replace('{radius}', radius),
        params: {
            start: serviceHours.start?.slice(0, 5),
            end: serviceHours.end?.slice(0, 5),
            time: departureTime.slice(0, 5),
            radius,
        },
        departure_time: departureTime,
        service_hours: serviceHours,
        walking_mode: walkingMode,
        suggested_modes: WALK_RELATED_REASONS.includes(reason) ? WIDER_WALKING_MODES[walkingMode] : [],
    };
}

async function callRoutingService(params) {
    const url = config.getRoutingApiUrl(config.externalApis.routingService.endpoints.findRoute);
    const response = await axios.get(url, {
        params,
        timeout: config.externalApis.routingService.timeout,
    });
    return response.data;
}

async function searchLeg(fromCoords, toCoords, departureTime, maxTransfers, walkingMode) {
    const result = await callRoutingService({
        lat_from: fromCoords.lat,
        lon_from: fromCoords.lng,
        lat_to: toCoords.lat,
        lon_to: toCoords.lng,
        time: departureTime,
        max_transfers: maxTransfers,
        max_walk_m: WALKING_MODES[walkingMode],
    });
    return {
        serviceHours: result.service_hours || {},
        reason: result.reason,
        routes: (result.routes || []).map((route) => toClientRoute(route, fromCoords, toCoords)),
    };
}

async function findPaths(req, res) {
    const { from, to, time, maxTransfers, fromLabel, toLabel, walkingMode } = req.body || {};

    if (!from || !to) {
        return res.status(400).json({
            code: 'INVALID_COORDINATES',
            message: 'Vui lòng cung cấp điểm đi và điểm đến hợp lệ.',
        });
    }

    const fromCoords = normalizeCoords(from);
    const toCoords = normalizeCoords(to);
    if (!fromCoords || !toCoords) {
        return res.status(400).json({
            code: 'INVALID_COORDINATES',
            message: 'Vui lòng cung cấp toạ độ điểm đi và điểm đến hợp lệ.',
        });
    }

    const departureTime = normalizeTime(time);
    if (!departureTime) {
        return res.status(400).json({
            code: 'INVALID_TIME',
            message: 'Giờ khởi hành không hợp lệ. Định dạng đúng là HH:MM.',
        });
    }

    const maxTransfersValue = normalizeMaxTransfers(maxTransfers);
    if (maxTransfersValue === null) {
        return res.status(400).json({
            code: 'INVALID_MAX_TRANSFERS',
            message: `Số lần chuyển tuyến tối đa phải từ 0 đến ${MAX_TRANSFERS_LIMIT}.`,
        });
    }

    const walkingModeValue = normalizeWalkingMode(walkingMode);
    if (!walkingModeValue) {
        return res.status(400).json(INVALID_WALKING_MODE);
    }

    let result;
    try {
        result = await searchLeg(fromCoords, toCoords, departureTime, maxTransfersValue, walkingModeValue);
    } catch (error) {
        console.error('Routing service error:', error.code || error.message);
        return res.status(503).json({
            code: 'ROUTING_SERVICE_UNAVAILABLE',
            message: 'Dịch vụ tìm đường hiện không khả dụng. Vui lòng thử lại sau.',
        });
    }

    const { serviceHours, routes } = result;

    if (routes.length === 0) {
        return res.status(404).json(noRouteBody(result.reason, serviceHours, departureTime, walkingModeValue));
    }

    assignFilters(routes);
    routes.sort(compareByArrival);

    const userId = req.user?.sub || req.user?.id;
    if (userId) {
        saveSearchHistory(userId.toString(), {
            from: {
                label: (typeof fromLabel === 'string' && fromLabel.slice(0, 200)) || `${fromCoords.lat.toFixed(4)}, ${fromCoords.lng.toFixed(4)}`,
                coords: fromCoords,
            },
            to: {
                label: (typeof toLabel === 'string' && toLabel.slice(0, 200)) || `${toCoords.lat.toFixed(4)}, ${toCoords.lng.toFixed(4)}`,
                coords: toCoords,
            },
            walkingMode: walkingModeValue,
        }).catch((err) => console.error('Failed to save search history:', err));
    }

    return res.json({
        from: fromCoords,
        to: toCoords,
        departure_time: departureTime,
        max_transfers: maxTransfersValue,
        walking_mode: walkingModeValue,
        max_walk_m: WALKING_MODES[walkingModeValue],
        service_hours: serviceHours,
        total_routes_found: routes.length,
        routes,
    });
}

function readMultiStopInput(body) {
    const { from, to, waypoints, time, maxTransfers, fromLabel, toLabel, walkingMode } = body || {};
    const fromCoords = normalizeCoords(from);
    const toCoords = normalizeCoords(to);
    if (!fromCoords || !toCoords) {
        return { error: { code: 'INVALID_COORDINATES', message: 'Vui lòng cung cấp toạ độ điểm đi và điểm đến hợp lệ.' } };
    }
    if (!Array.isArray(waypoints) || waypoints.length < 1 || waypoints.length > MAX_WAYPOINTS) {
        return { error: { code: 'INVALID_WAYPOINTS', message: `Cần từ 1 đến ${MAX_WAYPOINTS} điểm trung gian.`, params: { max: MAX_WAYPOINTS } } };
    }

    const points = [{ label: readLabel(fromLabel, 'Điểm đi'), coords: fromCoords, stopMinutes: 0 }];
    for (let i = 0; i < waypoints.length; i += 1) {
        const waypoint = waypoints[i] || {};
        const coords = normalizeCoords(waypoint.coords);
        if (!coords) {
            return { error: { code: 'INVALID_WAYPOINT', message: `Toạ độ điểm trung gian ${i + 1} không hợp lệ.`, params: { index: i + 1 } } };
        }
        const stopMinutes = waypoint.stopMinutes === undefined ? 0 : Number(waypoint.stopMinutes);
        if (!STOP_MINUTES_OPTIONS.includes(stopMinutes)) {
            return { error: { code: 'INVALID_STOP_MINUTES', message: 'Thời gian dừng chỉ được chọn 0, 15 hoặc 30 phút.', params: { index: i + 1 } } };
        }
        points.push({ label: readLabel(waypoint.label, `Điểm trung gian ${i + 1}`), coords, stopMinutes });
    }
    points.push({ label: readLabel(toLabel, 'Điểm đến'), coords: toCoords, stopMinutes: 0 });

    const departureTime = normalizeTime(time);
    if (!departureTime) {
        return { error: { code: 'INVALID_TIME', message: 'Giờ khởi hành không hợp lệ. Định dạng đúng là HH:MM.' } };
    }
    const maxTransfersValue = normalizeMaxTransfers(maxTransfers);
    if (maxTransfersValue === null) {
        return { error: { code: 'INVALID_MAX_TRANSFERS', message: `Số lần chuyển tuyến tối đa phải từ 0 đến ${MAX_TRANSFERS_LIMIT}.` } };
    }
    const walkingModeValue = normalizeWalkingMode(walkingMode);
    if (!walkingModeValue) {
        return { error: INVALID_WALKING_MODE };
    }
    return { points, departureTime, maxTransfers: maxTransfersValue, walkingMode: walkingModeValue };
}

function legFailure(status, body, leg) {
    return {
        status,
        body: {
            ...body,
            message: `Chặng ${leg.index} (${leg.from.label} → ${leg.to.label}): ${body.message}`,
            failed_leg: { index: leg.index, from: leg.from.label, to: leg.to.label },
        },
    };
}

async function findLegsInOrder(points, departureTime, maxTransfers, walkingMode) {
    const legs = [];
    let legStart = departureTime;
    let serviceHours = {};

    for (let i = 0; i < points.length - 1; i += 1) {
        const leg = { index: i + 1, from: points[i], to: points[i + 1], requested_time: legStart };
        let result;
        try {
            result = await searchLeg(leg.from.coords, leg.to.coords, legStart, maxTransfers, walkingMode);
        } catch (error) {
            console.error('Routing service error:', error.code || error.message);
            return legFailure(503, {
                code: 'ROUTING_SERVICE_UNAVAILABLE',
                message: 'Dịch vụ tìm đường hiện không khả dụng. Vui lòng thử lại sau.',
            }, leg);
        }

        serviceHours = result.serviceHours;
        if (result.routes.length === 0) {
            return legFailure(404, noRouteBody(result.reason, serviceHours, legStart, walkingMode), leg);
        }

        leg.route = result.routes.reduce((best, route) => (compareByArrival(route, best) < 0 ? route : best));
        legs.push(leg);

        if (i < points.length - 2) {
            const nextStart = leg.route.details.arrival_sec + leg.to.stopMinutes * 60;
            if (nextStart >= SECONDS_PER_DAY) {
                const nextLeg = { index: i + 2, from: points[i + 1], to: points[i + 2] };
                return legFailure(404, noRouteBody('outside_service_hours', serviceHours, '23:59:59', walkingMode), nextLeg);
            }
            legStart = secondsToTime(nextStart);
        }
    }
    return { legs, serviceHours };
}

function summarizeJourney(legs, points, departureTime) {
    const sum = (key) => legs.reduce((total, leg) => total + (leg.route.details[key] || 0), 0);
    const first = legs[0].route.details;
    const last = legs[legs.length - 1].route.details;
    const stopTimeSec = points.reduce((total, point) => total + point.stopMinutes * 60, 0);
    const waitAfterStopsSec = legs.slice(1).reduce((total, leg) => total + (leg.route.details.initial_wait_sec || 0), 0);

    return {
        requested_time: departureTime,
        departure_time: first.departure_time,
        initial_wait_sec: first.initial_wait_sec || 0,
        arrival_time: last.arrival_time,
        arrival_sec: last.arrival_sec,
        total_time_sec: last.arrival_sec - timeToSeconds(first.departure_time),
        walking_time_sec: sum('walking_time_sec'),
        walking_distance_m: sum('walking_distance_m'),
        transit_time_sec: sum('transit_time_sec'),
        waiting_time_sec: sum('waiting_time_sec') + waitAfterStopsSec,
        stop_time_sec: stopTimeSec,
        transfers_count: sum('transfers_count'),
        total_fare: sum('total_fare'),
    };
}

async function findMultiStopPath(req, res) {
    const input = readMultiStopInput(req.body);
    if (input.error) {
        return res.status(400).json(input.error);
    }
    const { points, departureTime, maxTransfers, walkingMode } = input;

    const found = await findLegsInOrder(points, departureTime, maxTransfers, walkingMode);
    if (found.status) {
        return res.status(found.status).json(found.body);
    }

    const { legs, serviceHours } = found;
    const signature = legs.map((leg) => `${leg.route.route_id}:${leg.to.stopMinutes}`).join('|');
    const journeyId = `journey_${crypto.createHash('sha1').update(signature).digest('hex').slice(0, 16)}`;

    const userId = req.user?.sub || req.user?.id;
    if (userId) {
        const toHistoryPoint = (point) => ({ label: point.label, coords: point.coords });
        saveSearchHistory(userId.toString(), {
            from: toHistoryPoint(points[0]),
            to: toHistoryPoint(points[points.length - 1]),
            waypoints: points.slice(1, -1).map((point) => ({ ...toHistoryPoint(point), stopMinutes: point.stopMinutes })),
            walkingMode,
        }).catch((err) => console.error('Failed to save search history:', err));
    }

    return res.json({
        journey_id: journeyId,
        departure_time: departureTime,
        max_transfers: maxTransfers,
        walking_mode: walkingMode,
        max_walk_m: WALKING_MODES[walkingMode],
        service_hours: serviceHours,
        points,
        legs,
        details: summarizeJourney(legs, points, departureTime),
    });
}

/**
 * Save search history to Redis
 * POST /api/path/save-history
 * Body: {
 *   fromLabel: string,
 *   toLabel: string,
 *   fromCoords: { lat, lng },
 *   toCoords: { lat, lng }
 * }
 */
async function saveSearchToHistory(req, res) {
    try {
        const userId = req.user?.sub || req.user?.id;

        if (!userId) {
            return res.status(401).json({ message: 'Yêu cầu đăng nhập để lưu lịch sử.' });
        }

        const { fromLabel, toLabel, fromCoords, toCoords } = req.body;

        if (!fromLabel || !toLabel || !fromCoords || !toCoords) {
            return res.status(400).json({
                message: 'Thiếu thông tin: fromLabel, toLabel, fromCoords, toCoords'
            });
        }

        const success = await saveSearchHistory(userId.toString(), {
            from: {
                label: fromLabel,
                coords: fromCoords
            },
            to: {
                label: toLabel,
                coords: toCoords
            }
        });

        if (success) {
            return res.status(201).json({
                message: 'Đã lưu lịch sử tìm kiếm.',
                success: true
            });
        } else {
            return res.status(500).json({
                message: 'Không thể lưu lịch sử tìm kiếm.',
                success: false
            });
        }
    } catch (error) {
        console.error('Error in saveSearchToHistory:', error);
        return res.status(500).json({
            error: 'Internal server error',
            message: error.message
        });
    }
}

module.exports = {
    findPaths,
    findMultiStopPath,
    saveSearchToHistory
};
