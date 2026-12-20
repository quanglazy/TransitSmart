import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import FilterTabs from '@/components/FilterTabs';
import RouteSummaryCard from '@/components/RouteSummaryCard';
import { findRoutes, saveFavorite } from '@/services/api';
import { useAuth } from '@/contexts/AuthContext';
import { Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getErrorMessage } from '@/utils/errorTranslator';
import { transformRoute } from '@/utils/routeTransform';
import { DEFAULT_WALKING_MODE, isWalkingMode, walkingModeUsedText } from '@/utils/walkingMode';

export default function SearchResultsPage() {
    const { t } = useTranslation();
    const location = useLocation();
    const { isAuthenticated } = useAuth();
    const [activeFilter, setActiveFilter] = useState('fastest');
    const [routes, setRoutes] = useState<any[]>([]);
    const [summary, setSummary] = useState<any>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const searchPayload = useMemo(
        () => location.state || JSON.parse(sessionStorage.getItem('last-search') || 'null'),
        [location.state]
    );

    useEffect(() => {
        if (location.state) {
            sessionStorage.setItem('last-search', JSON.stringify(location.state));
        }
    }, [location.state]);

    useEffect(() => {
        const runSearch = async () => {
            if (!searchPayload?.from || !searchPayload?.to) return;
            try {
                setLoading(true);
                const response = await findRoutes({
                    from: searchPayload.from.coords,
                    to: searchPayload.to.coords,
                    time: searchPayload.time || undefined,
                    fromLabel: searchPayload.from.label,
                    toLabel: searchPayload.to.label,
                    walkingMode: isWalkingMode(searchPayload.walkingMode) ? searchPayload.walkingMode : DEFAULT_WALKING_MODE,
                }) as any;

                setRoutes((response.routes || []).map((route: any) =>
                    transformRoute(route, searchPayload.from, searchPayload.to, t, response.walking_mode)
                ));
                setSummary({
                    from: { name: searchPayload.from.label },
                    to: { name: searchPayload.to.label },
                });
            } catch (err: any) {
                setError(getErrorMessage(err, t, 'searchResults.noRouteFound'));
            } finally {
                setLoading(false);
            }
        };

        runSearch();
    }, [searchPayload]); // eslint-disable-line react-hooks/exhaustive-deps

    const sortedRoutes = useMemo(() => {
        if (!routes.length) return [];
        const target = routes.find((route) => route.filters?.includes(activeFilter));
        if (!target) return routes;
        const others = routes.filter((route) => route.id !== target.id);
        return [target, ...others];
    }, [routes, activeFilter]);

    if (!searchPayload) {
        return (
            <div className="container mx-auto px-4 py-8 text-center">
                <p className="text-gray-600">{t('searchResults.noRouteEntered')}</p>
            </div>
        );
    }

    return (
        <div className="container mx-auto px-4 py-8 max-w-4xl">
            <header className="mb-8">
                <div className="mb-4">
                    <p className="text-sm font-semibold text-orange uppercase tracking-wider">
                        {t('searchResults.fromTo', { from: summary?.from?.name, to: summary?.to?.name })}
                    </p>
                    <h1 className="text-3xl font-bold text-navy">{t('searchResults.title')}</h1>
                    {routes.length > 0 && (
                        <p className="text-sm text-gray-500 mt-1">{walkingModeUsedText(routes[0].walkingMode, t)}</p>
                    )}
                </div>
                {!summary?.walkingRoute && <FilterTabs activeFilter={activeFilter} onChange={setActiveFilter} />}
            </header>

            {loading && (
                <div className="flex items-center justify-center py-12">
                    <Loader2 className="h-8 w-8 animate-spin text-orange" />
                    <span className="ml-2 text-gray-600">{t('searchResults.searchingOptimal')}</span>
                </div>
            )}

            {error && (
                <div className="bg-red-50 text-red-600 p-4 rounded-lg mb-6 border border-red-100">
                    {error}
                </div>
            )}

            {/* Show walking proposal if close */}
            {summary?.walkingRoute && (
                <div className="bg-green-50 border border-green-100 rounded-xl p-6 mb-6">
                    <h2 className="text-xl font-bold text-green-800 mb-2">🚶 {t('searchResults.walkingProposal')}</h2>
                    <p className="text-lg text-green-900 mb-4">
                        {summary.walkingRoute.message}
                    </p>
                    <div className="grid grid-cols-2 gap-4 text-sm text-green-800">
                        <p><strong>{t('searchResults.distance')}</strong> {(summary.walkingRoute.distance * 1000).toFixed(0)} {t('searchResults.meters')}</p>
                        <p><strong>{t('searchResults.expectedTime')}</strong> {summary.walkingRoute.duration} {t('searchResults.minutes')}</p>
                    </div>
                    <p className="mt-4 text-green-700 text-sm italic">
                        {t('searchResults.walkingTip')}
                    </p>
                </div>
            )}

            <div className="grid gap-6">
                {sortedRoutes.map((route, index) => (
                    <RouteSummaryCard
                        key={route.id}
                        route={route}
                        highlight={index === 0}
                        onSaveFavorite={isAuthenticated ? (r) => saveFavorite({ routeId: r.id, route: r }) : undefined}
                    />
                ))}
            </div>

            {!loading && !error && !summary?.walkingRoute && sortedRoutes.length === 0 && (
                <p className="bg-gray-50 text-gray-600 p-8 rounded-xl text-center">
                    {t('searchResults.noRouteFound')}
                </p>
            )}

        </div>
    );
}
