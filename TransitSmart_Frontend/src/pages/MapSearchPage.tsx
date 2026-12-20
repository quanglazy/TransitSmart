import { useState, useMemo, useEffect, useRef, useCallback, type CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import SimpleMapViewer from '@/components/SimpleMapViewer';
import PlaceAutocomplete from '@/components/PlaceAutocomplete';
import RouteSummaryCard from '@/components/RouteSummaryCard';
import WalkingModeSelector from '@/components/WalkingModeSelector';
import { Button } from '@/components/ui/button';
import { findRoutes, saveFavorite } from '@/services/api';
import { reverseGeocode } from '@/services/geocoding';
import { useAuth } from '@/contexts/AuthContext';
import { ArrowLeft, Search, MapPin, Loader2, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { transformRoute, geometryNoticeKeys } from '@/utils/routeTransform';
import { useRouteGeometries } from '@/hooks/useRouteGeometries';
import { getErrorMessage } from '@/utils/errorTranslator';
import { DEFAULT_WALKING_MODE, isWalkingMode, walkingModeUsedText, type WalkingMode } from '@/utils/walkingMode';

// Key dùng để lưu trữ trong Session Storage
const STORAGE_KEY = 'map-search-state';
// Giới hạn kích thước Sidebar
const MIN_WIDTH = 320;
const MAX_WIDTH = 600;
const MODE_SEARCH_DELAY_MS = 400;

const searchInputKey = (from: any, to: any) => JSON.stringify([from?.coords, to?.coords]);

export default function MapSearchPage() {
    const navigate = useNavigate();
    const { isAuthenticated } = useAuth();
    const { t } = useTranslation();

    // --- State Initialization ---
    const getSavedState = () => {
        try {
            const saved = sessionStorage.getItem(STORAGE_KEY);
            return saved ? JSON.parse(saved) : {};
        } catch {
            return {};
        }
    };

    const savedState = getSavedState();

    // --- State: Layout Resizing ---
    const [sidebarWidth, setSidebarWidth] = useState(400); // Mặc định 400px
    const isResizing = useRef(false);

    // --- State: Input & Selection ---
    const [fromPlace, setFromPlace] = useState<any>(savedState.from || null);
    const [toPlace, setToPlace] = useState<any>(savedState.to || null);
    const [activeField, setActiveField] = useState<'from' | 'to' | null>(null);

    // --- State: Data & UI ---
    const [routes, setRoutes] = useState<any[]>(savedState.routes || []);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [walkingMode, setWalkingMode] = useState<WalkingMode>(
        isWalkingMode(savedState.walkingMode) ? savedState.walkingMode : DEFAULT_WALKING_MODE
    );
    const [searchedKey, setSearchedKey] = useState<string | null>(savedState.searchedKey ?? null);
    const searchCounter = useRef(0);
    const modeTimer = useRef<number | undefined>(undefined);

    useEffect(() => () => window.clearTimeout(modeTimer.current), []);

    // --- Effect: Auto-save ---
    useEffect(() => {
        const stateToSave = {
            from: fromPlace,
            to: toPlace,
            routes: routes,
            walkingMode,
            searchedKey,
        };
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify(stateToSave));
    }, [fromPlace, toPlace, routes, walkingMode, searchedKey]);

    // --- Logic: Resizing Sidebar ---
    const startResizing = useCallback(() => {
        isResizing.current = true;
        document.body.style.cursor = 'col-resize'; // Đổi con trỏ chuột toàn trang
        document.body.style.userSelect = 'none';     // Chặn bôi đen văn bản khi kéo

        document.addEventListener('mousemove', handleMouseMove);
        document.addEventListener('mouseup', stopResizing);
    }, []);

    const handleMouseMove = useCallback((e: MouseEvent) => {
        if (!isResizing.current) return;

        // Tính toán chiều rộng mới dựa trên vị trí chuột (e.clientX)
        // Giới hạn trong khoảng MIN_WIDTH và MAX_WIDTH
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


    // --- Logic: Map & Search ---
    const handleMapClick = async (lat: number, lng: number) => {
        if (!activeField) return;

        try {
            const tempPlace = {
                label: `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
                coords: { lat, lng }
            };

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
            console.error('Error fetching address:', err);
        }
    };

    const handleSearch = async (mode: WalkingMode = walkingMode) => {
        if (!fromPlace?.coords || !toPlace?.coords) return;

        window.clearTimeout(modeTimer.current);
        const requestId = ++searchCounter.current;
        const isLatest = () => requestId === searchCounter.current;
        const inputKey = searchInputKey(fromPlace, toPlace);
        setActiveField(null);
        setLoading(true);
        setError(null);
        setRoutes([]);

        try {
            const response = await findRoutes({
                from: fromPlace.coords,
                to: toPlace.coords,
                fromLabel: fromPlace.label,
                toLabel: toPlace.label,
                walkingMode: mode,
            }) as any;
            if (!isLatest()) return;

            if (response.routes && response.routes.length > 0) {
                setRoutes(response.routes.map((route: any) => transformRoute(route, fromPlace, toPlace, t, response.walking_mode)));
            } else {
                setError(t('home.noRouteFound'));
            }
            setSearchedKey(inputKey);
        } catch (err: any) {
            if (!isLatest()) return;
            setError(getErrorMessage(err, t, 'home.noRouteFound'));
            setSearchedKey(inputKey);
        } finally {
            if (isLatest()) setLoading(false);
        }
    };

    const handleWalkingModeChange = (mode: WalkingMode) => {
        if (mode === walkingMode) return;
        setWalkingMode(mode);
        if (searchedKey === null || searchedKey !== searchInputKey(fromPlace, toPlace)) return;

        searchCounter.current += 1;
        setRoutes([]);
        setError(null);
        setLoading(true);
        window.clearTimeout(modeTimer.current);
        modeTimer.current = window.setTimeout(() => handleSearch(mode), MODE_SEARCH_DELAY_MS);
    };

    const handleClear = () => {
        window.clearTimeout(modeTimer.current);
        searchCounter.current += 1;
        setLoading(false);
        setSearchedKey(null);
        setActiveField(null);
        setFromPlace(null);
        setToPlace(null);
        setRoutes([]);
        sessionStorage.removeItem(STORAGE_KEY);
    };

    const mapCoordinates = useMemo(() => {
        const coords = [];
        if (fromPlace?.coords) coords.push({ ...fromPlace, name: t('home.from') });
        if (toPlace?.coords) coords.push({ ...toPlace, name: t('home.to') });
        return coords;
    }, [fromPlace, toPlace, t]);

    const activeRoute = routes[0];
    // Chỉ tải hình dạng đường (ORS) cho hành trình đang hiển thị trên bản đồ
    const { geometries: activeGeometries, sources: geometrySources, distances: activeStreetDistances, loading: loadingGeometries } = useRouteGeometries(activeRoute);
    const geometryNotices = loadingGeometries ? [] : geometryNoticeKeys(geometrySources);

    const getInputContainerClass = (field: 'from' | 'to') => {
        const isActive = activeField === field;
        return `relative p-2 rounded-lg border-2 transition-colors cursor-pointer ${isActive
                ? 'border-orange bg-orange/5 ring-1 ring-orange'
                : 'border-transparent bg-gray-50 hover:bg-gray-100'
            }`;
    };

    return (
        // Desktop: chiếm đúng phần màn hình còn lại sau header (4rem), chỉ sidebar cuộn.
        // Mobile: bản đồ ở trên, form và kết quả bên dưới, cả trang cuộn.
        <div className="flex flex-col md:h-[calc(100dvh-4rem)] md:overflow-hidden">
            <div className="flex flex-col md:flex-row flex-1 md:overflow-hidden relative">

                {/* --- LEFT SIDEBAR (RESIZABLE) --- */}
                <div
                    className="bg-white border-r border-gray-200 flex flex-col z-10 shadow-xl flex-shrink-0 order-2 md:order-1 w-full md:w-(--sidebar-width) md:overflow-y-auto scrollbar-thin"
                    style={{ '--sidebar-width': `${sidebarWidth}px` } as CSSProperties}
                >
                    {/* Input Section */}
                    <div className="p-4 border-b border-gray-100 bg-white">
                        <div className="flex justify-between items-center mb-4">
                            <Button variant="ghost" size="sm" onClick={() => navigate('/')} className="text-gray-500 pl-0 cursor-pointer">
                                <ArrowLeft className="h-4 w-4 mr-1" /> {t('authLayout.home')}
                            </Button>
                            {(fromPlace || toPlace) && (
                                <Button variant="ghost" size="sm" onClick={handleClear} className="text-red-500 hover:text-red-600 hover:bg-red-50 h-8 px-2 cursor-pointer">
                                    <Trash2 className="h-4 w-4 mr-1" /> {t('home.clear')}
                                </Button>
                            )}
                        </div>

                        <h2 className="text-lg font-bold text-navy mb-4">{t('map.mapTitle')}</h2>

                        <div className="space-y-3">
                            <div className={getInputContainerClass('from')} onClick={() => setActiveField('from')}>
                                <div className="flex items-center gap-2 mb-1">
                                    <div className="w-2 h-2 rounded-full bg-blue-600 shadow-sm"></div>
                                    <span className={`text-xs font-bold ${activeField === 'from' ? 'text-orange' : 'text-gray-500'}`}>
                                        {t('home.from')} {activeField === 'from' && `(${t('home.selecting')})`}
                                    </span>
                                </div>
                                <PlaceAutocomplete
                                    value={fromPlace}
                                    onChange={setFromPlace}
                                    placeholder={t('home.fromPlaceholder')}
                                    className="border-none shadow-none p-0 h-auto bg-transparent placeholder:text-gray-400 focus-visible:ring-0"
                                />
                            </div>

                            <div className={getInputContainerClass('to')} onClick={() => setActiveField('to')}>
                                <div className="flex items-center gap-2 mb-1">
                                    <div className="w-2 h-2 rounded-full bg-red-600 shadow-sm"></div>
                                    <span className={`text-xs font-bold ${activeField === 'to' ? 'text-orange' : 'text-gray-500'}`}>
                                        {t('home.to')} {activeField === 'to' && `(${t('home.selecting')})`}
                                    </span>
                                </div>
                                <PlaceAutocomplete
                                    value={toPlace}
                                    onChange={setToPlace}
                                    placeholder={t('home.toPlaceholder')}
                                    className="border-none shadow-none p-0 h-auto bg-transparent placeholder:text-gray-400 focus-visible:ring-0"
                                />
                            </div>

                            <div className="rounded-lg bg-gray-50 px-2 py-2">
                                <WalkingModeSelector value={walkingMode} onChange={handleWalkingModeChange} />
                            </div>

                            <Button
                                onClick={() => handleSearch()}
                                disabled={loading || !fromPlace || !toPlace}
                                className="w-full bg-navy hover:bg-navy/90 text-white mt-2 cursor-pointer"
                            >
                                {loading ? <Loader2 className="animate-spin h-4 w-4" /> : <Search className="h-4 w-4 mr-2" />}
                                {loading ? t('home.searching') : t('home.searchButton')}
                            </Button>
                        </div>
                    </div>

                    <div className="flex-1 p-4 bg-gray-50/50">
                        {error && (
                            <div className="p-3 bg-red-50 text-red-600 rounded-lg text-sm border border-red-100 mb-4">
                                {error}
                            </div>
                        )}

                        {routes.length > 0 && (
                            <div className="mb-4">
                                <h3 className="text-sm font-bold text-navy">{t('home.suggestedRoutes')}</h3>
                                <p className="text-xs text-gray-500">{walkingModeUsedText(routes[0].walkingMode, t)}</p>
                            </div>
                        )}

                        <div className="space-y-4">
                            {routes.map((route, idx) => (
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

                {/* Resizer & Map */}
                <div
                    className="hidden md:flex w-1.5 bg-gray-200 hover:bg-orange cursor-col-resize z-20 items-center justify-center transition-colors group order-2"
                    onMouseDown={startResizing}
                >
                    <div className="h-8 w-1 rounded-full bg-gray-400 group-hover:bg-white/80"></div>
                </div>

                <div className="relative min-w-0 order-1 md:order-3 w-full h-[45vh] min-h-[280px] md:h-auto md:min-h-0 md:flex-1">
                    <SimpleMapViewer
                        coordinates={mapCoordinates}
                        geometries={activeGeometries}
                        segments={activeRoute?.segments}
                        onMapClick={handleMapClick}
                    />

                    {geometryNotices.length > 0 && (
                        <div className="absolute bottom-3 left-3 bg-white/90 backdrop-blur px-3 py-1.5 rounded-lg shadow border border-gray-200 z-[1000] text-xs text-gray-600">
                            {geometryNotices.map((key) => <p key={key}>{t(key)}</p>)}
                        </div>
                    )}

                    {activeField && (
                        <div className="absolute top-4 left-1/2 -translate-x-1/2 bg-white/90 backdrop-blur px-4 py-2 rounded-full shadow-lg border border-orange z-[1000] text-sm font-medium text-orange flex items-center animate-bounce whitespace-nowrap">
                            <MapPin className="h-4 w-4 mr-2" />
                            {activeField === 'from' ? t('map.selectFromOnMapShort') : t('map.selectToOnMapShort')}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}