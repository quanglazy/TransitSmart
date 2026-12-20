import { getORSDirections } from '@/services/api';
import type { WalkingMode } from '@/utils/walkingMode';
import { polylineMeters } from '@/utils/distance';

type TFunction = (key: string, options?: any) => string;
type LatLng = [number, number];

interface PlaceLabel {
    label?: string;
    coords?: { lat: number; lng: number };
}

export const shortTime = (time?: string) => (time ? time.slice(0, 5) : '');

const clockMinutes = (time?: string) => {
    if (!time) return 0;
    const [h, m] = time.split(':').map(Number);
    return h * 60 + m;
};

export const waitMinutesOf = (item: any) =>
    item?.waitMinutes ?? Math.ceil((item?.waiting_time_sec || 0) / 60);

export const minutesText = (minutes: number) => (minutes > 0 ? String(minutes) : '<1');

const minutesBetween = (from?: string, to?: string) => Math.max(0, clockMinutes(to) - clockMinutes(from));

export function fallbackGeometry(segment: any): LatLng[] | null {
    if (Array.isArray(segment?.path) && segment.path.length >= 2) {
        return segment.path;
    }
    if (segment?.from_coordinates && segment?.to_coordinates) {
        return [
            [segment.from_coordinates.lat, segment.from_coordinates.lng],
            [segment.to_coordinates.lat, segment.to_coordinates.lng],
        ];
    }
    return null;
}

export function transformRoute(route: any, from: PlaceLabel | null, to: PlaceLabel | null, t: TFunction, walkingMode?: WalkingMode) {
    const segments = (route.segments || []).map((seg: any, idx: number, all: any[]) => ({
        lineId: seg.lineId || 'walk',
        lineName: seg.mode === 'walk' ? t('routeCard.walk') : seg.lineName || t('routeCard.bus'),
        mode: seg.mode,
        headsign: seg.headsign,
        tripId: seg.trip_id,
        duration: minutesBetween(seg.departure_time, seg.arrival_time),
        distance: seg.distance_meters,
        numStops: seg.num_stops,
        cost: seg.fare || 0,
        from: seg.from_stop || 'origin',
        to: seg.to_stop || 'destination',
        fromStopName: seg.fromStopName || from?.label || t('home.from'),
        toStopName: seg.toStopName || to?.label || t('home.to'),
        departureTime: seg.departure_time,
        arrivalTime: seg.arrival_time,
        from_coordinates: seg.from_coordinates,
        to_coordinates: seg.to_coordinates,
        waiting_time_sec: seg.waiting_time_sec || 0,
        waitMinutes: seg.mode === 'bus' && idx > 0 ? minutesBetween(all[idx - 1].arrival_time, seg.departure_time) : 0,
        path: seg.path,
    }));

    const walkMinutes = segments
        .filter((seg: any) => seg.mode === 'walk')
        .reduce((sum: number, seg: any) => sum + seg.duration, 0);

    return {
        id: route.route_id,
        title: route.summary || '',
        filters: route.filters || [],
        walkingMode,
        from: {
            id: route.origin_stop?.id,
            name: route.origin_stop?.name || from?.label || t('home.from'),
            coords: from?.coords || { lat: route.origin_stop?.lat, lng: route.origin_stop?.lon },
        },
        to: {
            name: to?.label || t('home.to'),
            coords: to?.coords || route.destination_coordinates,
        },
        segments,
        summary: {
            totalDuration: minutesBetween(route.details?.departure_time, route.details?.arrival_time),
            totalCost: route.details?.total_fare || 0,
            transfers: route.details?.transfers_count || 0,
            startWalkTime: walkMinutes,
            walkMinutes,
            waitMinutes: segments.reduce((sum: number, seg: any) => sum + seg.waitMinutes, 0),
            requestedTime: route.details?.requested_time,
            initialWaitMinutes: minutesBetween(route.details?.requested_time, route.details?.departure_time),
            departureTime: route.details?.departure_time,
            arrivalTime: route.details?.arrival_time,
        },
        details: route.details,
    };
}

// Nguồn của hình dạng từng đoạn trên bản đồ:
// 'ors'      – đường ước tính bám theo mạng lưới giao thông (OpenRouteService)
// 'straight' – đường nối thẳng ước tính giữa các toạ độ
// (Dữ liệu GTFS hiện tại không có shapes.txt nên chưa có nguồn hình dạng tuyến chính thức)
export type GeometrySource = 'ors' | 'straight';

// Cache trong bộ nhớ trình duyệt: cùng một đoạn đường chỉ hỏi Backend một lần mỗi phiên
// (giá trị null = ORS báo không tìm được đường, không hỏi lại)
const geometryCache = new Map<string, { geometry: LatLng[]; distance: number } | null>();
// Khi ORS lỗi (chưa cấu hình, sai key, hết hạn mức, mất kết nối) thì tạm ngừng gọi 60 giây
let orsPausedUntil = 0;

// Các điểm cần đi qua của một đoạn: xe buýt dùng mọi điểm dừng hành khách đi qua (segment.path)
function segmentPoints(segment: any): LatLng[] | null {
    if (segment?.mode === 'bus' && Array.isArray(segment.path) && segment.path.length >= 2) {
        return segment.path;
    }
    if (segment?.from_coordinates && segment?.to_coordinates) {
        const from: LatLng = [segment.from_coordinates.lat, segment.from_coordinates.lng];
        const to: LatLng = [segment.to_coordinates.lat, segment.to_coordinates.lng];
        // Hai điểm trùng nhau thì không cần hỏi ORS
        if (Math.abs(from[0] - to[0]) < 1e-5 && Math.abs(from[1] - to[1]) < 1e-5) return null;
        return [from, to];
    }
    return null;
}

const isLine = (value: any): value is LatLng[] =>
    Array.isArray(value) && value.length >= 2 &&
    value.every((p: any) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]));

export async function loadSegmentGeometries(segments: any[], signal?: AbortSignal) {
    const geometries: (LatLng[] | null)[] = [];
    const sources: (GeometrySource | null)[] = [];
    // Quãng đường theo đường phố của từng đoạn (mét); null khi đoạn đó không có hình dạng ORS
    const distances: (number | null)[] = [];

    // Gọi lần lượt từng đoạn (không gọi song song) để không dồn nhiều request cùng lúc
    for (const segment of segments) {
        const points = segmentPoints(segment);
        let geometry: LatLng[] | null = null;
        let distance: number | null = null;

        if (points && (segment.mode === 'walk' || segment.mode === 'bus')) {
            const profile = segment.mode === 'walk' ? 'foot-walking' : 'driving-car';
            const key = profile + '|' + points.map((p) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`).join(';');

            if (geometryCache.has(key)) {
                const cached = geometryCache.get(key);
                geometry = cached?.geometry ?? null;
                distance = cached?.distance ?? null;
            } else if (Date.now() >= orsPausedUntil) {
                try {
                    const result = await getORSDirections(points, profile, signal);
                    if (isLine(result.geometry)) {
                        geometry = result.geometry;
                        // Dùng distance ORS trả về; thiếu thì cộng độ dài polyline ORS
                        const meters = typeof result.distance === 'number' && result.distance > 0 ? result.distance : polylineMeters(result.geometry);
                        distance = meters;
                        geometryCache.set(key, { geometry, distance: meters ?? 0 });
                    } else {
                        geometryCache.set(key, null);
                    }
                } catch (err: any) {
                    if (signal?.aborted) throw err; // Người dùng đã rời trang
                    if (err?.response?.data?.code === 'ORS_NO_ROUTE') {
                        geometryCache.set(key, null);
                    } else {
                        orsPausedUntil = Date.now() + 60_000;
                    }
                }
            }
        }

        if (geometry) {
            geometries.push(geometry);
            sources.push('ors');
            distances.push(distance);
        } else {
            const fallback = fallbackGeometry(segment);
            geometries.push(fallback);
            sources.push(fallback ? 'straight' : null);
            distances.push(null);
        }
    }

    return { geometries, sources, distances };
}

// Khoá i18n của các dòng chú thích dưới bản đồ, tuỳ theo nguồn hình dạng đang hiển thị
export function geometryNoticeKeys(sources: (GeometrySource | null)[]): string[] {
    const keys: string[] = [];
    if (sources.includes('ors')) keys.push('map.orsPath');
    if (sources.includes('straight')) keys.push('map.estimatedPath');
    return keys;
}

export function transformJourney(journey: any, t: TFunction) {
    const points = journey.points || [];
    const legRoutes = (journey.legs || []).map((leg: any) => transformRoute(leg.route, leg.from, leg.to, t));

    const segments: any[] = [];
    legRoutes.forEach((route: any, idx: number) => {
        const leg = journey.legs[idx];
        route.segments.forEach((segment: any) => segments.push({ ...segment, legIndex: leg.index }));
        const nextRoute = legRoutes[idx + 1];
        if (nextRoute) {
            const duration = minutesBetween(route.summary.arrivalTime, nextRoute.summary.departureTime);
            segments.push({
                mode: 'stop',
                lineId: 'stop',
                legIndex: leg.index,
                from: `stop-${leg.index}`,
                to: `stop-${leg.index}`,
                stopName: leg.to.label,
                stopMinutes: leg.to.stopMinutes,
                arrivalTime: route.summary.arrivalTime,
                departureTime: nextRoute.summary.departureTime,
                duration,
                waitMinutes: Math.max(0, duration - leg.to.stopMinutes),
            });
        }
    });

    const details = journey.details || {};
    const walkMinutes = segments
        .filter((segment) => segment.mode === 'walk')
        .reduce((sum, segment) => sum + segment.duration, 0);
    const first = points[0] || {};
    const last = points[points.length - 1] || {};

    return {
        id: journey.journey_id,
        title: points.map((point: any) => point.label).join(' → '),
        isMultiStop: true,
        filters: [],
        walkingMode: journey.walking_mode,
        from: { name: first.label, coords: first.coords },
        to: { name: last.label, coords: last.coords },
        waypoints: points.slice(1, -1).map((point: any) => ({ name: point.label, coords: point.coords, stopMinutes: point.stopMinutes })),
        legs: legRoutes.map((route: any, idx: number) => {
            const leg = journey.legs[idx];
            return {
                index: leg.index,
                fromName: leg.from.label,
                toName: leg.to.label,
                stopMinutes: idx < legRoutes.length - 1 ? leg.to.stopMinutes : 0,
                departureTime: route.summary.departureTime,
                arrivalTime: route.summary.arrivalTime,
                lineNames: route.segments.filter((segment: any) => segment.mode === 'bus').map((segment: any) => segment.lineName),
            };
        }),
        segments,
        summary: {
            totalDuration: minutesBetween(details.departure_time, details.arrival_time),
            totalCost: details.total_fare || 0,
            transfers: details.transfers_count || 0,
            startWalkTime: walkMinutes,
            walkMinutes,
            waitMinutes: segments.reduce((sum, segment) => sum + (segment.waitMinutes || 0), 0),
            stopMinutes: Math.round((details.stop_time_sec || 0) / 60),
            requestedTime: details.requested_time,
            initialWaitMinutes: minutesBetween(details.requested_time, details.departure_time),
            departureTime: details.departure_time,
            arrivalTime: details.arrival_time,
        },
        details,
    };
}

export function journeyPointNames(route: any): string[] {
    return [route.from?.name, ...(route.waypoints || []).map((point: any) => point.name), route.to?.name];
}

export function journeyMapPoints(route: any, t: TFunction) {
    return [
        { ...route.from, name: t('home.from') },
        ...(route.waypoints || []).map((point: any, idx: number) => ({
            coords: point.coords,
            name: t('multiStop.waypoint', { index: idx + 1 }),
        })),
        { ...route.to, name: t('home.to') },
    ];
}
