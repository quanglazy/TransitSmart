import { useEffect, useState } from 'react';
import { fallbackGeometry, loadSegmentGeometries, type GeometrySource } from '@/utils/routeTransform';

type LatLng = [number, number];
type RouteLike = { segments?: unknown } | null | undefined;

interface GeometryState {
    geometries: (LatLng[] | null)[];
    sources: (GeometrySource | null)[];
    // Quãng đường theo đường phố (ORS) của từng đoạn; null khi đoạn đó dùng đường nối thẳng
    distances: (number | null)[];
    loading: boolean;
}

const EMPTY: GeometryState = { geometries: [], sources: [], distances: [], loading: false };

const straightLines = (segments: unknown[]): GeometryState => {
    const geometries = segments.map(fallbackGeometry);
    return { geometries, sources: geometries.map((g) => (g ? 'straight' : null)), distances: segments.map(() => null), loading: true };
};

/**
 * Hình dạng đường của hành trình đang hiển thị trên bản đồ.
 * - Vẽ ngay đường nối thẳng, sau đó thay bằng đường từ ORS khi tải xong.
 * - Chỉ tải lại khi đối tượng route thay đổi (không gọi lại mỗi lần render).
 * - Huỷ request khi rời trang hoặc đổi hành trình để không cập nhật bản đồ đã bị gỡ.
 */
export function useRouteGeometries(route: RouteLike): GeometryState {
    // Ghi kèm route mà dữ liệu thuộc về: khi route đổi, lần render đầu tiên chưa chạy effect
    // vẫn còn dữ liệu của route cũ, không được trả ra
    const [state, setState] = useState<GeometryState & { route: RouteLike }>({ ...EMPTY, route: null });

    useEffect(() => {
        const segments = route?.segments;
        if (!Array.isArray(segments) || segments.length === 0) {
            setState({ ...EMPTY, route });
            return;
        }

        const controller = new AbortController();
        setState({ ...straightLines(segments), route });

        loadSegmentGeometries(segments, controller.signal)
            .then((result) => {
                if (!controller.signal.aborted) setState({ ...result, loading: false, route });
            })
            .catch(() => {
                if (!controller.signal.aborted) setState((prev) => ({ ...prev, loading: false }));
            });

        return () => controller.abort();
    }, [route]);

    if (state.route !== route) {
        return Array.isArray(route?.segments) ? straightLines(route.segments) : EMPTY;
    }
    return state;
}
