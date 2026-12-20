import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, MapPin, Loader2, Trash2, Crosshair, Clock, ArrowUp, ArrowDown, X, Plus, Zap, Repeat, PersonStanding, ChevronUp } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import SimpleMapViewer from '@/components/SimpleMapViewer';
import PlaceAutocomplete from '@/components/PlaceAutocomplete';
import RouteSummaryCard from '@/components/RouteSummaryCard';
import WalkingModeSelector from '@/components/WalkingModeSelector';
import JourneySummary from '@/components/JourneySummary';
import { VideoHero } from '@/components/VideoHero';
import { Button } from '@/components/ui/button';

import { findMultiStopRoute, findRoutes, saveFavorite } from '@/services/api';
import { reverseGeocode } from '@/services/geocoding';
import { useAuth } from '@/contexts/AuthContext';
import useGeolocation from '@/hooks/useGeolocation';
import { transformJourney, transformRoute, geometryNoticeKeys } from '@/utils/routeTransform';
import { useRouteGeometries } from '@/hooks/useRouteGeometries';
import { getErrorMessage } from '@/utils/errorTranslator';
import { DEFAULT_WALKING_MODE, isWalkingMode, savedWalkingMode, walkingModeUsedText, type WalkingMode } from '@/utils/walkingMode';

// Key lưu trữ session
const STORAGE_KEY = 'home-map-search-state';
const MIN_WIDTH = 320;
const MAX_WIDTH = 600;
const MAX_WAYPOINTS = 2;
const STOP_MINUTE_OPTIONS = [0, 15, 30];
// Đợi người dùng chọn xong phạm vi đi bộ rồi mới tìm lại (tránh gửi nhiều request khi bấm liên tục)
const MODE_SEARCH_DELAY_MS = 400;

type SortOption = 'fastest' | 'fewest_transfers' | 'least_walking';
const SORT_OPTIONS: { id: SortOption; label: string; icon: typeof Zap }[] = [
    { id: 'fastest', label: 'home.fastest', icon: Zap },
    { id: 'fewest_transfers', label: 'home.fewestTransfers', icon: Repeat },
    { id: 'least_walking', label: 'home.leastWalking', icon: PersonStanding },
];

interface Waypoint {
    id: number;
    place: any;
    stopMinutes: number;
}

// Thông tin đầu vào của một lần tìm kiếm (không gồm phạm vi đi bộ)
const searchInputKey = (from: any, to: any, stops: Waypoint[], time: string) =>
    JSON.stringify([from?.coords, to?.coords, stops.map((stop) => [stop.place?.coords, stop.stopMinutes]), time]);

export default function HomePage() {
    const { isAuthenticated } = useAuth();
    const { requestPosition, loading: locating } = useGeolocation();
    const [searchParams, setSearchParams] = useSearchParams();
    const { t } = useTranslation();

    const [showHero, setShowHero] = useState(false);

    useEffect(() => {
        const visited = localStorage.getItem('has-visited-transit-smart');
        if (!visited) {
            setShowHero(true);
        }
    }, []);

    const handleStart = () => {
        localStorage.setItem('has-visited-transit-smart', 'true');
        setShowHero(false);
    };

    // --- Refs ---
    const mainContentRef = useRef<HTMLDivElement>(null);
    const isResizing = useRef(false);
    const openedFromHistory = useRef(false);

    // --- State Initialization ---
    const getSavedState = () => {
        try {
            if (typeof window === 'undefined') return {};
            const saved = sessionStorage.getItem(STORAGE_KEY);
            return saved ? JSON.parse(saved) : {};
        } catch {
            return {};
        }
    };
    // Mở từ lịch sử: không hiển thị kết quả cũ trong sessionStorage trước khi tìm lại theo mục lịch sử
    const openingHistory = searchParams.has('fromLabel') && searchParams.has('toLabel');
    const savedState = openingHistory
        ? { ...getSavedState(), routes: [], searchedKey: null, walkingMode: savedWalkingMode(searchParams.get('walkingMode')) }
        : getSavedState();

    // Điểm đi/đến mặc định khi mở trang lần đầu
    const defaultFrom = {
        label: "Đại học Bách khoa Hà Nội, Đường Đại Cồ Việt",
        fullName: "Đại học Bách khoa Hà Nội, Đường Đại Cồ Việt",
        coords: { lat: 21.0064, lng: 105.8431 }
    };

    const defaultTo = {
        label: "Lancaster Luminaire, Đường Láng",
        fullName: "Lancaster Luminaire, Đường Láng",
        coords: { lat: 21.018, lng: 105.807 }
    };

    // --- States ---
    const [sidebarWidth, setSidebarWidth] = useState(400);
    // State kiểm tra màn hình Desktop (để xử lý responsive logic trong JS nếu cần)
    const [isDesktop, setIsDesktop] = useState(true);

    const [fromPlace, setFromPlace] = useState<any>(savedState.from || defaultFrom);
    const [toPlace, setToPlace] = useState<any>(savedState.to || defaultTo);
    const [waypoints, setWaypoints] = useState<Waypoint[]>(savedState.waypoints || []);
    const [activeField, setActiveField] = useState<string | null>(null);
    const [routes, setRoutes] = useState<any[]>(savedState.routes || []);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [resetKey, setResetKey] = useState(0);
    const [departureTime, setDepartureTime] = useState<string>(savedState.departureTime || '');
    const [selectedFilter, setSelectedFilter] = useState<SortOption>('fastest');
    const [walkingMode, setWalkingMode] = useState<WalkingMode>(
        isWalkingMode(savedState.walkingMode) ? savedState.walkingMode : DEFAULT_WALKING_MODE
    );
    // Đầu vào của lần tìm gần nhất: dùng để biết có nên tự tìm lại khi đổi phạm vi đi bộ
    const [searchedKey, setSearchedKey] = useState<string | null>(savedState.searchedKey ?? null);
    // Có kết quả thì form thu gọn thành phần tóm tắt; chỉ ẩn form, dữ liệu vẫn nằm trong các state ở trên
    const [formCollapsed, setFormCollapsed] = useState<boolean>((savedState.routes?.length ?? 0) > 0);
    // Mỗi lần tìm có một số thứ tự; kết quả của lần tìm cũ hơn sẽ bị bỏ qua
    const searchCounter = useRef(0);
    const modeTimer = useRef<number | undefined>(undefined);

    useEffect(() => () => window.clearTimeout(modeTimer.current), []);

    // --- Effects ---

    // 1. Check window size cập nhật state isDesktop
    useEffect(() => {
        const checkScreen = () => setIsDesktop(window.innerWidth >= 768);
        checkScreen(); // Check ngay khi mount
        window.addEventListener('resize', checkScreen);
        return () => window.removeEventListener('resize', checkScreen);
    }, []);

    // 2. Save state vào Session Storage
    useEffect(() => {
        const stateToSave = { from: fromPlace, to: toPlace, waypoints, routes: routes, departureTime, walkingMode, searchedKey };
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify(stateToSave));
    }, [fromPlace, toPlace, waypoints, routes, departureTime, walkingMode, searchedKey]);

    // 3. Read URL query parameters and pre-fill fields (from profile history)
    useEffect(() => {
        const fromLabel = searchParams.get('fromLabel');
        const fromLat = searchParams.get('fromLat');
        const fromLng = searchParams.get('fromLng');
        const toLabel = searchParams.get('toLabel');
        const toLat = searchParams.get('toLat');
        const toLng = searchParams.get('toLng');
        const fromHistory = searchParams.get('fromHistory');
        const waypointsParam = searchParams.get('waypoints');

        if (fromLabel && fromLat && fromLng && toLabel && toLat && toLng) {
            const historyFrom = { label: fromLabel, fullName: fromLabel, coords: { lat: parseFloat(fromLat), lng: parseFloat(fromLng) } };
            const historyTo = { label: toLabel, fullName: toLabel, coords: { lat: parseFloat(toLat), lng: parseFloat(toLng) } };
            let historyWaypoints: Waypoint[] = [];
            try {
                historyWaypoints = (waypointsParam ? JSON.parse(waypointsParam) : [])
                    .slice(0, MAX_WAYPOINTS)
                    .map((point: any, idx: number) => ({
                        id: Date.now() + idx,
                        place: { label: point.label, fullName: point.label, coords: point.coords },
                        stopMinutes: STOP_MINUTE_OPTIONS.includes(point.stopMinutes) ? point.stopMinutes : 0,
                    }));
            } catch {
                historyWaypoints = [];
            }
            // Lịch sử cũ chưa có walkingMode được hiểu là "Mở rộng" (giới hạn 1.000 m trước đây)
            const historyMode = savedWalkingMode(searchParams.get('walkingMode'));
            openedFromHistory.current = true;
            setFromPlace(historyFrom);
            setToPlace(historyTo);
            setWaypoints(historyWaypoints);
            setWalkingMode(historyMode);
            setResetKey(prev => prev + 1);
            handleSearch(historyFrom, historyTo, historyWaypoints, historyMode);
        }

        // Scroll to search section if coming from history
        if (fromHistory && mainContentRef.current) {
            setTimeout(() => {
                mainContentRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }, 100);
        }

        // Clear query parameters after applying
        if (fromLabel || toLabel) {
            setSearchParams({});
        }
    }, [searchParams, setSearchParams]);

    // --- Handlers ---
    const handleScrollDown = () => {
        if (mainContentRef.current) {
            mainContentRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    };

    // Logic kéo thả thay đổi kích thước Sidebar (chỉ dùng cho Desktop)
    const startResizing = useCallback(() => {
        isResizing.current = true;
        document.body.style.cursor = 'col-resize';
        document.body.style.userSelect = 'none';
        document.addEventListener('mousemove', handleMouseMove);
        document.addEventListener('mouseup', stopResizing);
    }, []);

    const handleMouseMove = useCallback((e: MouseEvent) => {
        if (!isResizing.current) return;
        let newWidth = e.clientX;
        if (newWidth < MIN_WIDTH) newWidth = MIN_WIDTH;
        if (newWidth > MAX_WIDTH) newWidth = MAX_WIDTH;
        setSidebarWidth(newWidth);
    }, []);

    const stopResizing = useCallback(() => {
        isResizing.current = false;
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        document.removeEventListener('mousemove', handleMouseMove);
        document.removeEventListener('mouseup', stopResizing);
    }, [handleMouseMove]);

    // --- Logic Lấy vị trí hiện tại ---
    const handleUseCurrentLocation = async () => {
        try {
            const coords = await requestPosition();

            let newPlace = {
                label: t('home.yourLocation'),
                fullName: t('home.determiningAddress'),
                coords: coords
            };
            setFromPlace(newPlace);

            try {
                const placeInfo = await reverseGeocode([coords.lat, coords.lng]);
                newPlace = {
                    label: placeInfo.shortName || t('home.yourLocation'),
                    fullName: placeInfo.name,
                    coords: coords
                };
                setFromPlace(newPlace);
            } catch {
                console.warn('Reverse geocode failed');
            }
        } catch (err: any) {
            setError(err.message || t('home.getCurrentLocation') + ' failed');
        }
    };

    const handleMapClick = async (lat: number, lng: number) => {
        if (!activeField) return;

        try {
            const tempPlace = { label: `${lat.toFixed(4)}, ${lng.toFixed(4)}`, coords: { lat, lng } };
            if (activeField.startsWith('wp-')) {
                const id = Number(activeField.slice(3));
                updateWaypoint(id, { place: tempPlace });
                const place = await reverseGeocode([lat, lng]);
                updateWaypoint(id, { place: { label: place.shortName || place.name, fullName: place.name, coords: { lat, lng } } });
                setActiveField(null);
                return;
            }
            if (activeField === 'from') setFromPlace(tempPlace);
            else setToPlace(tempPlace);

            const place = await reverseGeocode([lat, lng]);
            const newPlace = {
                label: place.shortName || place.name,
                fullName: place.name,
                coords: { lat, lng }
            };

            if (activeField === 'from') {
                setFromPlace(newPlace);
                setActiveField('to');
            } else if (activeField === 'to') {
                setToPlace(newPlace);
                setActiveField(null);
            }
        } catch (err) {
            console.error(err);
        }
    };

    const addWaypoint = () => {
        setWaypoints(prev => (prev.length >= MAX_WAYPOINTS ? prev : [...prev, { id: Date.now(), place: null, stopMinutes: 0 }]));
    };

    const updateWaypoint = (id: number, changes: Partial<Waypoint>) => {
        setWaypoints(prev => prev.map(waypoint => (waypoint.id === id ? { ...waypoint, ...changes } : waypoint)));
    };

    const removeWaypoint = (id: number) => {
        setWaypoints(prev => prev.filter(waypoint => waypoint.id !== id));
        setActiveField(null);
    };

    const moveWaypoint = (index: number, offset: number) => {
        setWaypoints(prev => {
            const target = index + offset;
            if (target < 0 || target >= prev.length) return prev;
            const next = [...prev];
            [next[index], next[target]] = [next[target], next[index]];
            return next;
        });
    };

    const handleSearch = async (from: any = fromPlace, to: any = toPlace, stops: Waypoint[] = waypoints, mode: WalkingMode = walkingMode, collapseOnSuccess = true) => {
        if (!from?.coords || !to?.coords || stops.some(stop => !stop.place?.coords)) {
            setError(t('multiStop.missingPlace'));
            return;
        }
        // Đã đủ thông tin: thoát chế độ chọn điểm trên bản đồ để chạm bản đồ không đổi địa điểm
        setActiveField(null);
        window.clearTimeout(modeTimer.current);
        const requestId = ++searchCounter.current;
        const isLatest = () => requestId === searchCounter.current;
        const inputKey = searchInputKey(from, to, stops, departureTime);
        setLoading(true);
        setError(null);
        setRoutes([]);

        try {
            if (stops.length > 0) {
                const journey = await findMultiStopRoute({
                    from: from.coords,
                    to: to.coords,
                    waypoints: stops.map(stop => ({ coords: stop.place.coords, label: stop.place.label, stopMinutes: stop.stopMinutes })),
                    time: departureTime || undefined,
                    fromLabel: from.label,
                    toLabel: to.label,
                    walkingMode: mode,
                });
                if (!isLatest()) return;
                setRoutes([transformJourney(journey, t)]);
                setSearchedKey(inputKey);
                if (collapseOnSuccess) setFormCollapsed(true);
                if (isDesktop) handleScrollDown();
                return;
            }

            const response = await findRoutes({
                from: from.coords,
                to: to.coords,
                time: departureTime || undefined,
                fromLabel: from.label,
                toLabel: to.label,
                walkingMode: mode,
            }) as any;
            if (!isLatest()) return;

            if (response.routes && response.routes.length > 0) {
                setRoutes(response.routes.map((route: any) => transformRoute(route, from, to, t, response.walking_mode)));
                if (collapseOnSuccess) setFormCollapsed(true);
            } else {
                setError(t('home.noRouteFound'));
                setFormCollapsed(false);
            }
            setSearchedKey(inputKey);

            // Nếu là Desktop thì scroll xuống, còn Mobile thì map đã ở trên rồi ko cần scroll
            if (isDesktop) handleScrollDown();
        } catch (err: any) {
            if (!isLatest()) return;
            setError(getErrorMessage(err, t, 'home.noRouteFound'));
            setSearchedKey(inputKey);
            setFormCollapsed(false);
        } finally {
            if (isLatest()) setLoading(false);
        }
    };

    const handleWalkingModeChange = (mode: WalkingMode) => {
        if (mode === walkingMode) return;
        setWalkingMode(mode);

        // Chỉ tự tìm lại khi đã tìm trước đó và người dùng chưa sửa điểm đi/đến/điểm trung gian/giờ
        const inputsUnchanged = searchedKey !== null && searchedKey === searchInputKey(fromPlace, toPlace, waypoints, departureTime);
        if (!inputsUnchanged) return;

        // Bỏ ngay kết quả của phạm vi cũ để bản đồ không hiển thị lộ trình không còn đúng
        searchCounter.current += 1;
        setRoutes([]);
        setError(null);
        setLoading(true);
        window.clearTimeout(modeTimer.current);
        // Người dùng đang so sánh các phạm vi nên giữ form mở sau khi tìm lại
        modeTimer.current = window.setTimeout(() => handleSearch(fromPlace, toPlace, waypoints, mode, false), MODE_SEARCH_DELAY_MS);
    };

    useEffect(() => {
        // Auto-search default route on mount if no routes exist in savedState
        if (!openedFromHistory.current && fromPlace?.coords && toPlace?.coords && routes.length === 0) {
            handleSearch();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const handleClear = () => {
        window.clearTimeout(modeTimer.current);
        searchCounter.current += 1;
        setLoading(false);
        setSearchedKey(null);
        setFormCollapsed(false);
        setActiveField(null);
        setFromPlace(null);
        setToPlace(null);
        setWaypoints([]);
        setRoutes([]);
        setError(null);
        sessionStorage.removeItem(STORAGE_KEY);
        setResetKey(prev => prev + 1);
    };

    // --- Helpers ---
    const mapCoordinates = useMemo(() => {
        const coords = [];
        if (fromPlace?.coords) coords.push({ ...fromPlace, name: t('home.from') });
        waypoints.forEach((waypoint, idx) => {
            if (waypoint.place?.coords) coords.push({ coords: waypoint.place.coords, name: t('multiStop.waypoint', { index: idx + 1 }) });
        });
        if (toPlace?.coords) coords.push({ ...toPlace, name: t('home.to') });
        return coords;
    }, [fromPlace, toPlace, waypoints, t]);

    // Sort routes dynamically based on selected filter
    const sortedRoutes = useMemo(() => {
        return routes
            .slice()
            .sort((a, b) => {
                if (selectedFilter === 'fastest') {
                    const aDuration = a.details?.arrival_sec ?? a.summary?.totalDuration ?? Infinity;
                    const bDuration = b.details?.arrival_sec ?? b.summary?.totalDuration ?? Infinity;
                    if (aDuration !== bDuration) {
                        return aDuration - bDuration;
                    }
                    return (a.summary?.transfers ?? 0) - (b.summary?.transfers ?? 0);
                } else if (selectedFilter === 'fewest_transfers') {
                    const aTransfers = a.summary?.transfers ?? Infinity;
                    const bTransfers = b.summary?.transfers ?? Infinity;
                    if (aTransfers !== bTransfers) {
                        return aTransfers - bTransfers;
                    }
                    return (a.summary?.totalDuration ?? Infinity) - (b.summary?.totalDuration ?? Infinity);
                } else if (selectedFilter === 'least_walking') {
                    // Tổng khoảng cách đi bộ của cả hành trình
                    const aWalkDistance = a.details?.walking_distance_m ?? Infinity;
                    const bWalkDistance = b.details?.walking_distance_m ?? Infinity;
                    if (aWalkDistance !== bWalkDistance) {
                        return aWalkDistance - bWalkDistance;
                    }
                    return (a.summary?.totalDuration ?? Infinity) - (b.summary?.totalDuration ?? Infinity);
                }
                return 0;
            });
    }, [routes, selectedFilter]);

    const inputsChanged = searchedKey !== null && searchedKey !== searchInputKey(fromPlace, toPlace, waypoints, departureTime);
    const showSummary = formCollapsed && routes.length > 0;

    const activeRoute = sortedRoutes[0];
    // Chỉ tải hình dạng đường (ORS) cho hành trình đang hiển thị trên bản đồ
    const { geometries: activeGeometries, sources: geometrySources, distances: activeStreetDistances, loading: loadingGeometries } = useRouteGeometries(activeRoute);
    const geometryNotices = loadingGeometries ? [] : geometryNoticeKeys(geometrySources);

    // Helper tạo class chung cho các ô input
    const getContainerClass = (field: string) => {
        const isActive = activeField === field;
        return `flex items-center rounded-lg border-2 transition-colors relative ${isActive ? 'border-orange bg-orange/5 ring-1 ring-orange' : 'border-transparent bg-gray-50 hover:bg-gray-100'
            }`;
    };

    return (
        <div className="flex flex-col">

            {/* --- VIDEO HERO SECTION --- */}
            {showHero && <VideoHero onStartClick={handleStart} />}

            {/* --- GIAO DIỆN BẢN ĐỒ & TÌM KIẾM --- */}
            <div
                ref={mainContentRef}
                // Mobile: bản đồ ở trên, form và kết quả bên dưới, cả trang cuộn.
                // Desktop: chiếm đúng phần màn hình còn lại sau header (4rem), chỉ sidebar cuộn.
                className="flex flex-col md:flex-row md:h-[calc(100dvh-4rem)] relative bg-white scroll-mt-16"
            >
                {/* --- KHỐI 1: SIDEBAR TÌM KIẾM --- */}
                {/* Mobile: Order 2 (nằm dưới map). Desktop: Order 1 (nằm bên trái) */}
                <div
                    className="bg-white border-r border-gray-200 flex flex-col z-10 shadow-xl flex-shrink-0 order-2 md:order-1 w-full md:w-auto md:overflow-y-auto scrollbar-thin"
                    style={isDesktop ? { width: sidebarWidth } : {}}
                >
                    {showSummary && (
                        <JourneySummary
                            from={fromPlace}
                            to={toPlace}
                            waypoints={waypoints}
                            departureTime={departureTime}
                            walkingMode={walkingMode}
                            inputsChanged={inputsChanged}
                            onEdit={() => setFormCollapsed(false)}
                            onClear={handleClear}
                        />
                    )}

                    <div id="journey-form" hidden={showSummary} className="p-4 border-b border-gray-100 bg-white">
                        <div className="flex justify-between items-center gap-2 mb-4">
                            <h2 className="text-lg font-bold text-navy">{t('home.searchRouteTitle')}</h2>
                            <div className="flex items-center gap-1">
                                {routes.length > 0 && (
                                    <Button variant="ghost" size="sm" onClick={() => setFormCollapsed(true)} aria-expanded={true} aria-controls="journey-form" className="text-navy hover:bg-gray-100 h-8 px-2 cursor-pointer">
                                        <ChevronUp className="h-4 w-4 mr-1" /> {t('journeySummary.collapse')}
                                    </Button>
                                )}
                                {(fromPlace || toPlace || waypoints.length > 0 || routes.length > 0) && (
                                    <Button variant="ghost" size="sm" onClick={handleClear} className="text-red-500 hover:text-red-600 hover:bg-red-50 h-8 px-2 cursor-pointer">
                                        <Trash2 className="h-4 w-4 mr-1" /> {t('home.clear')}
                                    </Button>
                                )}
                            </div>
                        </div>

                        <div className="space-y-3">
                            {/* --- INPUT ĐIỂM ĐI --- */}
                            <div className={getContainerClass('from')}>
                                <div
                                    className="flex-1 p-2 cursor-pointer"
                                    onClick={() => setActiveField('from')}
                                >
                                    <div className="flex items-center gap-2 mb-1">
                                        <div className="w-2 h-2 rounded-full bg-blue-600 shadow-sm"></div>
                                        <span className={`text-xs font-bold ${activeField === 'from' ? 'text-orange' : 'text-gray-500'}`}>
                                            {t('home.from')} {activeField === 'from' && `(${t('home.selecting')})`}
                                        </span>
                                    </div>
                                    <PlaceAutocomplete
                                        key={`from-${resetKey}`}
                                        value={fromPlace}
                                        onChange={setFromPlace}
                                        placeholder={t('home.fromPlaceholder')}
                                        className="border-none shadow-none p-0 h-auto bg-transparent placeholder:text-gray-400 focus-visible:ring-0 w-full"
                                    />
                                </div>
                                <div className="pr-2">
                                    <Button
                                        variant="ghost"
                                        size="icon"
                                        className="h-8 w-8 text-gray-400 hover:text-blue-600 hover:bg-blue-100/50 rounded-full transition-all cursor-pointer"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            handleUseCurrentLocation();
                                        }}
                                        disabled={locating}
                                        title={t('home.getCurrentLocation')}
                                    >
                                        {locating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Crosshair className="h-4 w-4" />}
                                    </Button>
                                </div>
                            </div>

                            {waypoints.map((waypoint, idx) => {
                                const field = `wp-${waypoint.id}`;
                                return (
                                    <div key={waypoint.id} className={getContainerClass(field)} onClick={() => setActiveField(field)}>
                                        <div className="flex-1 min-w-0 p-2 cursor-pointer">
                                            <div className="flex items-center gap-2 mb-1">
                                                <div className="w-2 h-2 rounded-full bg-orange shadow-sm"></div>
                                                <span className={`text-xs font-bold ${activeField === field ? 'text-orange' : 'text-gray-500'}`}>
                                                    {t('multiStop.waypoint', { index: idx + 1 })} {activeField === field && `(${t('home.selecting')})`}
                                                </span>
                                            </div>
                                            <PlaceAutocomplete
                                                key={`${field}-${resetKey}`}
                                                value={waypoint.place}
                                                onChange={(place) => updateWaypoint(waypoint.id, { place })}
                                                placeholder={t('multiStop.waypointPlaceholder')}
                                                className="border-none shadow-none p-0 h-auto bg-transparent placeholder:text-gray-400 focus-visible:ring-0 w-full"
                                            />
                                            <label className="mt-2 flex items-center gap-2 text-xs text-gray-500" onClick={(e) => e.stopPropagation()}>
                                                {t('multiStop.stopTime')}
                                                <select
                                                    value={waypoint.stopMinutes}
                                                    onChange={(e) => updateWaypoint(waypoint.id, { stopMinutes: Number(e.target.value) })}
                                                    className="rounded border border-gray-200 bg-white px-1 py-0.5 text-navy cursor-pointer"
                                                >
                                                    {STOP_MINUTE_OPTIONS.map((minutes) => (
                                                        <option key={minutes} value={minutes}>{t('multiStop.minutesOption', { minutes })}</option>
                                                    ))}
                                                </select>
                                            </label>
                                        </div>
                                        <div className="flex flex-col pr-1" onClick={(e) => e.stopPropagation()}>
                                            <Button variant="ghost" size="icon" className="h-7 w-7 text-gray-400 hover:text-navy cursor-pointer" disabled={idx === 0} onClick={() => moveWaypoint(idx, -1)} title={t('multiStop.moveUp')} aria-label={t('multiStop.moveUp')}>
                                                <ArrowUp className="h-4 w-4" />
                                            </Button>
                                            <Button variant="ghost" size="icon" className="h-7 w-7 text-gray-400 hover:text-navy cursor-pointer" disabled={idx === waypoints.length - 1} onClick={() => moveWaypoint(idx, 1)} title={t('multiStop.moveDown')} aria-label={t('multiStop.moveDown')}>
                                                <ArrowDown className="h-4 w-4" />
                                            </Button>
                                            <Button variant="ghost" size="icon" className="h-7 w-7 text-gray-400 hover:text-red-500 cursor-pointer" onClick={() => removeWaypoint(waypoint.id)} title={t('multiStop.remove')} aria-label={t('multiStop.remove')}>
                                                <X className="h-4 w-4" />
                                            </Button>
                                        </div>
                                    </div>
                                );
                            })}

                            {/* --- INPUT ĐIỂM ĐẾN --- */}
                            <div className={getContainerClass('to')} onClick={() => setActiveField('to')}>
                                <div className="flex-1 p-2 cursor-pointer">
                                    <div className="flex items-center gap-2 mb-1">
                                        <div className="w-2 h-2 rounded-full bg-red-600 shadow-sm"></div>
                                        <span className={`text-xs font-bold ${activeField === 'to' ? 'text-orange' : 'text-gray-500'}`}>
                                            {t('home.to')} {activeField === 'to' && `(${t('home.selecting')})`}
                                        </span>
                                    </div>
                                    <PlaceAutocomplete
                                        key={`to-${resetKey}`}
                                        value={toPlace}
                                        onChange={setToPlace}
                                        placeholder={t('home.toPlaceholder')}
                                        className="border-none shadow-none p-0 h-auto bg-transparent placeholder:text-gray-400 focus-visible:ring-0 w-full"
                                    />
                                </div>
                            </div>

                            <button
                                type="button"
                                onClick={addWaypoint}
                                disabled={waypoints.length >= MAX_WAYPOINTS}
                                className="flex items-center gap-1 text-xs font-semibold text-orange hover:underline cursor-pointer disabled:cursor-not-allowed disabled:text-gray-400 disabled:no-underline"
                            >
                                <Plus className="h-4 w-4" />
                                {waypoints.length >= MAX_WAYPOINTS ? t('multiStop.maxReached', { max: MAX_WAYPOINTS }) : t('multiStop.addWaypoint')}
                            </button>

                            <div className="flex items-center gap-2 rounded-lg bg-gray-50 px-2 py-2">
                                <Clock className="h-4 w-4 text-gray-500" />
                                <span className="text-xs font-bold text-gray-500">{t('home.departureTime')}</span>
                                <input
                                    type="time"
                                    value={departureTime}
                                    onChange={(e) => setDepartureTime(e.target.value)}
                                    className="ml-auto bg-transparent text-sm text-navy outline-none cursor-pointer"
                                    aria-label={t('home.departureTime')}
                                />
                                {departureTime ? (
                                    <button
                                        type="button"
                                        onClick={() => setDepartureTime('')}
                                        className="text-xs font-semibold text-orange hover:underline cursor-pointer"
                                    >
                                        {t('home.departNow')}
                                    </button>
                                ) : (
                                    <span className="text-xs text-gray-400">({t('home.departNow')})</span>
                                )}
                            </div>

                            <div className="rounded-lg bg-gray-50 px-2 py-2">
                                <WalkingModeSelector value={walkingMode} onChange={handleWalkingModeChange} />
                            </div>

                            <Button
                                onClick={() => handleSearch()}
                                disabled={loading || !fromPlace || !toPlace}
                                className="w-full bg-navy hover:bg-navy/90 text-white mt-2 py-3 md:py-6 font-bold text-base shadow-sm cursor-pointer"
                            >
                                {loading ? <Loader2 className="animate-spin h-5 w-5" /> : <Search className="h-5 w-5 mr-2" />}
                                {loading ? t('home.searching') : t('home.searchButton')}
                            </Button>
                        </div>
                    </div>

                    {/* Danh sách kết quả */}
                    <div className="flex-1 p-4 bg-gray-50/50">
                        {error && <div className="p-3 bg-red-50 text-red-600 rounded-lg text-sm border border-red-100 mb-4">{error}</div>}

                        {routes.length > 0 && (
                            <div className="mb-4 space-y-2">
                                <div>
                                    <h3 className="text-sm font-bold text-navy">{t('home.suggestedRoutes')}</h3>
                                    <p className="text-xs text-gray-500">{walkingModeUsedText(routes[0].walkingMode, t)}</p>
                                </div>
                                {/* Sắp xếp chỉ áp dụng cho hành trình A → B */}
                                {!routes[0].isMultiStop && (
                                    <div role="group" aria-label={t('home.sortBy')}>
                                        <p className="mb-1.5 text-xs font-semibold text-gray-500">{t('home.sortBy')}</p>
                                        <div className="flex flex-wrap gap-2">
                                            {SORT_OPTIONS.map(({ id, label, icon: Icon }) => (
                                                <button
                                                    key={id}
                                                    type="button"
                                                    aria-pressed={selectedFilter === id}
                                                    onClick={() => setSelectedFilter(id)}
                                                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange ${selectedFilter === id
                                                        ? 'border-orange bg-orange text-white shadow-sm'
                                                        : 'border-gray-200 bg-white text-gray-600 hover:border-orange hover:text-orange'
                                                        }`}
                                                >
                                                    <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
                                                    {t(label)}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}

                        <div className="space-y-4">
                            {sortedRoutes.map((route, idx) => (
                                <RouteSummaryCard
                                    key={idx}
                                    route={route}
                                    highlight={idx === 0}
                                    streetDistances={route === activeRoute ? activeStreetDistances : undefined}
                                    onSaveFavorite={isAuthenticated ? (route) => saveFavorite({ routeId: route.id, route }) : undefined}
                                />
                            ))}
                        </div>

                        {!loading && routes.length === 0 && !error && (
                            <div className="text-center text-gray-400 py-12 text-sm flex flex-col items-center">
                                <MapPin className="h-10 w-10 mb-3 opacity-20" />
                                <p className="whitespace-pre-line">{t('home.selectOnMapPrompt')}</p>
                            </div>
                        )}
                    </div>
                </div>

                {/* --- KHỐI 2: RESIZER BAR (Chỉ hiện Desktop) --- */}
                <div
                    className="hidden md:flex w-1.5 bg-gray-200 hover:bg-orange cursor-col-resize z-20 items-center justify-center transition-colors group order-2"
                    onMouseDown={startResizing}
                >
                    <div className="h-8 w-1 rounded-full bg-gray-400 group-hover:bg-white/80"></div>
                </div>

                {/* --- KHỐI 3: MAP COMPONENT --- */}
                {/* Mobile: Order 1 (trên cùng), cao 45% màn hình. Desktop: Order 3 (bên phải), tự giãn */}
                <div className="relative min-w-0 bg-gray-100 order-1 md:order-3 w-full h-[45vh] min-h-[280px] md:h-auto md:min-h-0 md:flex-1">
                    {/* Wrapper w-full h-full để map chiếm trọn vẹn div cha */}
                    <div className="w-full h-full">
                        <SimpleMapViewer
                            coordinates={mapCoordinates}
                            geometries={activeGeometries}
                            segments={activeRoute?.segments}
                            onMapClick={handleMapClick}
                        />
                    </div>

                    {geometryNotices.length > 0 && (
                        <div className="absolute bottom-3 left-3 right-3 md:right-auto bg-white/90 backdrop-blur px-3 py-1.5 rounded-lg shadow border border-gray-200 z-[1000] text-xs text-gray-600">
                            {geometryNotices.map((key) => <p key={key}>{t(key)}</p>)}
                        </div>
                    )}

                    {/* Thông báo Floating khi đang chọn điểm */}
                    {activeField && (
                        <div className="absolute top-4 left-1/2 -translate-x-1/2 bg-white/90 backdrop-blur px-3 py-1.5 md:px-4 md:py-2 rounded-full shadow-lg border border-orange z-[1000] text-xs md:text-sm font-medium text-orange flex items-center animate-bounce whitespace-nowrap">
                            <MapPin className="h-3 w-3 md:h-4 md:w-4 mr-2" />
                            {activeField === 'from'
                                ? t('home.selectFromOnMap')
                                : activeField === 'to'
                                    ? t('home.selectToOnMap')
                                    : t('multiStop.selectOnMap', { index: waypoints.findIndex(waypoint => `wp-${waypoint.id}` === activeField) + 1 })}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}