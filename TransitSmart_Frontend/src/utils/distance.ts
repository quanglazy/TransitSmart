type LatLng = [number, number];

const EARTH_RADIUS_M = 6371000;
const toRad = (deg: number) => (deg * Math.PI) / 180;

export function haversineMeters(a: LatLng, b: LatLng): number {
    const dLat = toRad(b[0] - a[0]);
    const dLng = toRad(b[1] - a[1]);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLng / 2) ** 2;
    return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

interface DistanceSegment {
    mode?: string;
    path?: unknown;
    distance?: unknown;
}

const isPoint = (p: unknown): p is LatLng => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]);

// Độ dài một đường gấp khúc: cộng khoảng cách giữa các điểm liên tiếp
export function polylineMeters(points: unknown): number | null {
    if (!Array.isArray(points) || points.length < 2 || !points.every(isPoint)) return null;
    let total = 0;
    for (let i = 1; i < points.length; i += 1) {
        total += haversineMeters(points[i - 1], points[i]);
    }
    return total;
}

// Chặng xe buýt: cộng khoảng cách giữa các trạm liên tiếp mà xe đi qua (segment.path từ dữ liệu GTFS)
export function busSegmentMeters(segment: DistanceSegment | null | undefined): number | null {
    return polylineMeters(segment?.path);
}

// Đoạn đi bộ: khoảng cách đường thẳng do dịch vụ tìm đường trả về (cùng giá trị dùng để kiểm tra phạm vi đi bộ)
function walkSegmentMeters(segment: DistanceSegment): number | null {
    return typeof segment.distance === 'number' && Number.isFinite(segment.distance) ? segment.distance : null;
}

// source: 'stops' – ước tính theo điểm dừng (đi bộ đường chim bay, xe buýt nối thẳng các trạm)
//         'street' – ước tính theo đường phố (khoảng cách ORS của từng đoạn)
export type DistanceSource = 'stops' | 'street';

export interface RouteDistance {
    totalM: number;
    walkM: number;
    busM: number;
    source: DistanceSource;
    // Quãng đường của từng đoạn theo cùng thứ tự với route.segments (null với phần "dừng")
    segmentM: (number | null)[];
}

export interface DistanceRoute {
    segments?: DistanceSegment[];
}

const isMeters = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;

function sumSegments(segments: DistanceSegment[], meterOf: (segment: DistanceSegment, index: number) => number | null, source: DistanceSource): RouteDistance | null {
    let walkM = 0;
    let busM = 0;
    const segmentM: (number | null)[] = [];
    for (let i = 0; i < segments.length; i += 1) {
        const segment = segments[i];
        if (segment?.mode === 'stop') {
            segmentM.push(null);
            continue;
        }
        if (segment?.mode !== 'bus' && segment?.mode !== 'walk') return null;
        const meters = meterOf(segment, i);
        if (meters === null) return null;
        if (segment.mode === 'bus') busM += meters;
        else walkM += meters;
        segmentM.push(meters);
    }
    return { totalM: walkM + busM, walkM, busM, source, segmentM };
}

// Thiếu dữ liệu của bất kỳ đoạn nào thì trả về null, không cộng một phần.
// streetMeters: khoảng cách ORS của từng đoạn (từ useRouteGeometries); chỉ dùng khi MỌI đoạn đều có giá trị hợp lệ,
// nếu không thì giữ ước tính theo điểm dừng.
export function routeDistance(route: DistanceRoute | null | undefined, streetMeters?: (number | null)[]): RouteDistance | null {
    const segments = route?.segments;
    if (!Array.isArray(segments) || segments.length === 0) return null;

    if (streetMeters && streetMeters.length === segments.length) {
        const street = sumSegments(segments, (_segment, i) => {
            const meters = streetMeters[i];
            return isMeters(meters) ? meters : null;
        }, 'street');
        if (street) return street;
    }
    return sumSegments(segments, (segment) => (segment.mode === 'bus' ? busSegmentMeters(segment) : walkSegmentMeters(segment)), 'stops');
}

// Dưới 1 km ghi theo mét, từ 1 km ghi theo km (tối đa 1 chữ số thập phân, định dạng số theo ngôn ngữ).
// preferKm: tổng quãng đường luôn ghi theo km, trừ khi quá ngắn.
export function formatDistance(meters: number, language: string, preferKm = false): string {
    const roundedMeters = Math.round(meters);
    if (roundedMeters < 1000 && !(preferKm && roundedMeters >= 100)) {
        return `${new Intl.NumberFormat(language).format(roundedMeters)} m`;
    }
    return `${new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(meters / 1000)} km`;
}
