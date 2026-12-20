import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import SimpleMapViewer from '@/components/SimpleMapViewer';
import { saveFavorite, removeFavorite, getFavorites } from '@/services/api';
import { Button } from '@/components/ui/button';
import { ArrowLeft, Heart, Clock, Coins, Bus, Footprints, CheckCircle } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { journeyMapPoints, journeyPointNames, geometryNoticeKeys, minutesText, shortTime, waitMinutesOf } from '@/utils/routeTransform';
import { LegTitle, StopoverStep } from '@/components/JourneySteps';
import RouteStats from '@/components/RouteStats';
import { formatDistance, routeDistance } from '@/utils/distance';
import { walkingModeUsedText } from '@/utils/walkingMode';
import { useRouteGeometries } from '@/hooks/useRouteGeometries';

export default function RouteDetailPage() {
    const { t, i18n } = useTranslation();
    const location = useLocation();
    const navigate = useNavigate();
    const { isAuthenticated } = useAuth();
    const [toast, setToast] = useState<string | null>(null);
    const [isSaved, setIsSaved] = useState(false);
    const [savedFavoriteId, setSavedFavoriteId] = useState<string | null>(null);
    const [savingRoute, setSavingRoute] = useState(false);

    // Get route from navigation state
    const route = location.state?.route;

    // Redirect back if no route data
    useEffect(() => {
        if (!route) {
            navigate(-1);
        }
    }, [route, navigate]);

    // Check if route is already saved
    useEffect(() => {
        const checkIfSaved = async () => {
            if (!isAuthenticated || !route?.id) return;

            try {
                const response = await getFavorites() as any;
                const favorites = response.favorites || [];
                const existingFavorite = favorites.find((fav: any) => fav.routeId === route.id);

                if (existingFavorite) {
                    setIsSaved(true);
                    setSavedFavoriteId(existingFavorite.id);
                }
            } catch {
                // Silent fail - not critical
            }
        };

        checkIfSaved();
    }, [isAuthenticated, route?.id]);

    const handleSave = async () => {
        if (!isAuthenticated) {
            setToast(t('errors.loginRequiredToSave'));
            setTimeout(() => navigate('/login'), 1500);
            return;
        }

        setSavingRoute(true);

        try {
            if (!route?.id) return;

            if (isSaved && savedFavoriteId) {
                // Unsave the route
                await removeFavorite(savedFavoriteId);
                setIsSaved(false);
                setSavedFavoriteId(null);
                setToast(t('routeDetail.removedFromFavorites'));
            } else {
                // Save the route
                const response = await saveFavorite({
                    routeId: route.id,
                    route: route // Send full route data
                }) as any;
                setIsSaved(true);
                setSavedFavoriteId(response.favorite?.id || null);
                setToast(t('routeDetail.savedToFavorites'));
            }
        } catch (err: any) {
            setToast(err?.response?.data?.message || t('errors.failedToSaveFavorite'));
        } finally {
            setSavingRoute(false);
        }
    };

    useEffect(() => {
        if (toast) {
            const timer = setTimeout(() => setToast(null), 3000);
            return () => clearTimeout(timer);
        }
    }, [toast]);

    // Scroll to top on mount
    useEffect(() => {
        window.scrollTo(0, 0);
    }, []);

    // Hình dạng đường trên bản đồ (ORS hoặc đường nối thẳng khi ORS lỗi)
    const { geometries, sources: geometrySources, distances: streetDistances, loading: loadingGeometries } = useRouteGeometries(route);
    // Theo đường phố khi ORS có đủ mọi đoạn, nếu không thì theo điểm dừng; dùng chung cho thẻ tổng quan và từng đoạn
    const distance = routeDistance(route, streetDistances);
    const segmentMeters = (idx: number): number | null => distance?.segmentM[idx] ?? null;

    if (!route) {
        return null; // Will redirect in useEffect
    }

    // Prepare coordinates for map
    const mapCoordinates = journeyMapPoints(route, t);

    return (
        <div className="container mx-auto px-4 py-6 max-w-7xl">
            {/* Back Button */}
            <Button
                variant="ghost"
                onClick={() => navigate(-1)}
                className="mb-4 pl-0 hover:bg-transparent hover:text-orange"
            >
                <ArrowLeft className="h-4 w-4 mr-2" /> {t('routeDetail.back')}
            </Button>

            {/* Header */}
            <header className="mb-8">
                <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-4">
                    <div>
                        <h1 className="text-3xl font-bold text-navy mb-2">
                            {t('routeDetail.routeDetailsTitle')}
                        </h1>
                        <p className="text-lg text-gray-600">
                            {journeyPointNames(route).map((name, idx) => (
                                <span key={idx}>
                                    {idx > 0 && ' → '}
                                    <span className="font-semibold">{name}</span>
                                </span>
                            ))}
                        </p>
                        {route.summary.departureTime && (
                            <p className="text-sm text-gray-500 mt-1">
                                {t('routeCard.departArrive', { from: shortTime(route.summary.departureTime), to: shortTime(route.summary.arrivalTime) })}
                            </p>
                        )}
                        {route.summary.stopMinutes > 0 && (
                            <p className="text-sm text-gray-500">{t('multiStop.totalStop', { minutes: route.summary.stopMinutes })}</p>
                        )}
                        <p className="text-sm text-gray-500" data-testid="walking-mode-used">{walkingModeUsedText(route.walkingMode, t)}</p>
                        {route.isMultiStop && (
                            <p className="text-xs text-gray-400 mt-1">{t('multiStop.journeyNote')}</p>
                        )}
                        {route.summary.initialWaitMinutes > 0 && (
                            <p className="text-sm text-gray-500">
                                {t('routeCard.initialWait', { time: shortTime(route.summary.requestedTime), minutes: route.summary.initialWaitMinutes })}
                            </p>
                        )}
                    </div>
                    <Button
                        onClick={handleSave}
                        disabled={savingRoute}
                        variant={isSaved ? "default" : "outline"}
                        className={isSaved
                            ? "bg-orange hover:bg-orange/90 text-white"
                            : "border-orange text-orange hover:bg-orange hover:text-white"
                        }
                    >
                        <Heart className={`h-4 w-4 mr-2 ${isSaved ? 'fill-current' : ''}`} />
                        {savingRoute ? t('routeDetail.processing') : (isSaved ? t('routeDetail.saved') : t('routeDetail.saveRoute'))}
                    </Button>
                </div>

                <RouteStats route={route} distance={distance} />
            </header>

            {/* Main Content: Map + Instructions */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                {/* Map Section */}
                <div className="lg:col-span-2">
                    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                        {loadingGeometries && (
                            <div className="absolute top-4 left-1/2 -translate-x-1/2 bg-white/90 backdrop-blur px-4 py-2 rounded-full shadow-lg border border-orange z-10">
                                <p className="text-sm text-orange font-semibold">{t('routeDetail.loadingRoute')}</p>
                            </div>
                        )}
                        <div className="h-[500px]">
                            <SimpleMapViewer
                                coordinates={mapCoordinates}
                                geometries={geometries}
                                segments={route.segments || []}
                            />
                        </div>
                        {!loadingGeometries && geometryNoticeKeys(geometrySources).map((key) => (
                            <p key={key} className="px-4 py-2 text-xs text-gray-500 border-t border-gray-100">{t(key)}</p>
                        ))}
                    </div>
                </div>

                {/* Step-by-Step Instructions */}
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6">
                    <h2 className="text-xl font-bold text-navy mb-6 pb-4 border-b border-gray-100">
                        {t('routeDetail.details')}
                    </h2>
                    <div className="space-y-4">
                        {route.segments.map((segment: any, idx: number) => (
                            <div key={idx} className="relative">
                                {/* Step Number */}
                                <div className="flex gap-4">
                                    <div className="flex flex-col items-center">
                                        <div className="w-8 h-8 rounded-full bg-orange text-white flex items-center justify-center font-bold text-sm flex-shrink-0">
                                            {idx + 1}
                                        </div>
                                        {idx < route.segments.length - 1 && (
                                            <div className="w-0.5 h-full bg-gray-200 mt-2"></div>
                                        )}
                                    </div>

                                    {/* Step Content */}
                                    <div className="flex-1 pb-6">
                                        <LegTitle route={route} index={idx} />
                                        {segment.mode === 'stop' ? (
                                            <StopoverStep segment={segment} />
                                        ) : segment.mode === 'walk' ? (
                                            <div>
                                                <h3 className="font-bold text-navy mb-2 flex items-center gap-2">
                                                    <Footprints className="h-4 w-4" />
                                                    {t('routeDetail.walkInstruction')}
                                                </h3>
                                                <p className="text-sm text-gray-600 mb-1">
                                                    {segment.fromStopName || route.from.name}
                                                    {' → '}
                                                    {segment.toStopName || route.to.name}
                                                </p>
                                                <p className="text-xs text-gray-500 flex items-center gap-1">
                                                    <Clock className="h-3 w-3" />
                                                    {t('routeDetail.aboutDuration', { duration: minutesText(segment.duration) })}
                                                    {(segmentMeters(idx) ?? segment.distance) > 0 && ` · ${formatDistance(segmentMeters(idx) ?? segment.distance, i18n.language)}`}
                                                    {segment.departureTime && ` · ${shortTime(segment.departureTime)} → ${shortTime(segment.arrivalTime)}`}
                                                </p>
                                            </div>
                                        ) : (
                                            <div>
                                                <h3 className="font-bold text-navy mb-2 flex items-center gap-2">
                                                    <Bus className="h-4 w-4" />
                                                    {t('routeDetail.takeBus', { lineName: segment.lineName })}
                                                </h3>
                                                {segment.headsign && (
                                                    <p className="text-xs text-gray-500 mb-2">{t('routeDetail.headsign', { headsign: segment.headsign })}</p>
                                                )}
                                                <div className="space-y-2 text-sm">
                                                    <div className="bg-green-50 border border-green-200 rounded-lg p-2">
                                                        <p className="text-xs text-green-700 font-semibold mb-1">{t('routeDetail.boardAt')}</p>
                                                        <p className="text-green-900">{segment.fromStopName}</p>
                                                        {segment.departureTime && (
                                                            <p className="text-xs text-green-700 mt-1">{t('routeDetail.departAt', { time: shortTime(segment.departureTime) })}</p>
                                                        )}
                                                    </div>
                                                    <div className="bg-red-50 border border-red-200 rounded-lg p-2">
                                                        <p className="text-xs text-red-700 font-semibold mb-1">{t('routeDetail.alightAt')}</p>
                                                        <p className="text-red-900">{segment.toStopName}</p>
                                                        {segment.arrivalTime && (
                                                            <p className="text-xs text-red-700 mt-1">{t('routeDetail.arriveAt', { time: shortTime(segment.arrivalTime) })}</p>
                                                        )}
                                                    </div>
                                                    <div className="flex gap-4 text-xs text-gray-500 pt-1">
                                                        <span className="flex items-center gap-1">
                                                            <Clock className="h-3 w-3" />
                                                            {minutesText(segment.duration)} {t('routeDetail.mins')}
                                                        </span>
                                                        {segmentMeters(idx) !== null && (
                                                            <span data-testid="bus-segment-distance">
                                                                {t('distance.segment', { distance: formatDistance(segmentMeters(idx) as number, i18n.language) })}
                                                            </span>
                                                        )}
                                                        {segment.numStops > 0 && (
                                                            <span>{t('routeDetail.numStops', { count: segment.numStops })}</span>
                                                        )}
                                                        {waitMinutesOf(segment) > 0 && (
                                                            <span className="text-orange">{t('routeCard.waitShort', { time: waitMinutesOf(segment) })}</span>
                                                        )}
                                                        {segment.cost > 0 && (
                                                            <span className="flex items-center gap-1">
                                                                <Coins className="h-3 w-3" />
                                                                {segment.cost.toLocaleString()}₫
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        ))}

                        {/* Final destination marker */}
                        <div className="flex gap-4">
                            <div className="w-8 h-8 rounded-full bg-green-500 text-white flex items-center justify-center flex-shrink-0">
                                <CheckCircle className="h-5 w-5" />
                            </div>
                            <div className="flex-1">
                                <h3 className="font-bold text-green-600">{t('routeDetail.arrived')}</h3>
                                <p className="text-sm text-gray-600">{route.to.name}</p>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* Toast Notification */}
            {toast && (
                <div className="fixed bottom-4 right-4 bg-navy text-white px-4 py-2 rounded-lg shadow-lg z-50 animate-in fade-in slide-in-from-bottom-4">
                    {toast}
                </div>
            )}
        </div>
    );
}
