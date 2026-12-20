import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Clock, Heart, Zap, Repeat, PersonStanding } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { journeyPointNames, minutesText, shortTime, waitMinutesOf } from '@/utils/routeTransform';
import { getErrorMessage } from '@/utils/errorTranslator';
import { formatDistance, routeDistance } from '@/utils/distance';

interface RouteSummaryCardProps {
    route: any;
    highlight?: boolean;
    onSaveFavorite?: (route: any) => Promise<unknown> | void;
    // Khoảng cách ORS của từng đoạn, chỉ có với phương án đang hiển thị trên bản đồ
    streetDistances?: (number | null)[];
}

export default function RouteSummaryCard({
    route,
    highlight,
    onSaveFavorite,
    streetDistances,
}: RouteSummaryCardProps) {
    const navigate = useNavigate();
    const { t, i18n } = useTranslation();
    const distance = routeDistance(route, streetDistances);
    const [saved, setSaved] = useState(false);
    const [saveError, setSaveError] = useState<string | null>(null);

    const handleSave = async () => {
        if (!onSaveFavorite) return;
        setSaveError(null);
        try {
            await onSaveFavorite(route);
            setSaved(true);
        } catch (err) {
            setSaveError(getErrorMessage(err, t, 'errors.failedToSaveFavorite'));
        }
    };

    const handleViewDetails = () => {
        navigate('/route-detail', { state: { route } });
    };

    return (
        <article className={`bg-white rounded-xl p-5 shadow-sm border transition-all hover:shadow-md ${highlight ? 'border-orange ring-1 ring-orange/20' : 'border-gray-100'
            }`}>
            <header className="flex justify-between items-start mb-4">
                <div>
                    <h3 className="text-lg font-bold text-navy flex items-center gap-2">
                        {route.isMultiStop ? journeyPointNames(route).join(' → ') : route.from.name}
                    </h3>
                </div>
                <span className="flex items-center gap-1 text-lg font-bold text-navy bg-gray-50 px-3 py-1 rounded-lg" title={t('routeDetail.duration')} data-testid="total-duration">
                    <Clock className="h-4 w-4 text-orange" />
                    {route.summary.totalDuration}{t('time.minsShort')}
                </span>
            </header>

            {/* Filter Tags */}
            {route.filters && route.filters.length > 0 && (
                <div className="flex flex-wrap gap-2 mb-3">
                    {route.filters.map((filter: string) => {
                        const filterConfig: Record<string, { label: string; icon: any; color: string }> = {
                            fastest: { label: t('home.fastest'), icon: Zap, color: 'bg-blue-100 text-blue-700 border-blue-200' },
                            fewest_transfers: { label: t('home.fewestTransfers'), icon: Repeat, color: 'bg-green-100 text-green-700 border-green-200' },
                            least_walking: { label: t('home.leastWalking'), icon: PersonStanding, color: 'bg-purple-100 text-purple-700 border-purple-200' },
                        };
                        const config = filterConfig[filter] || { label: filter, icon: null, color: 'bg-gray-100 text-gray-700' };
                        const Icon = config.icon;
                        return (
                            <span key={filter} className={`px-2 py-1 rounded-md text-xs font-semibold border flex items-center gap-1 ${config.color}`}>
                                {Icon && <Icon className="h-3 w-3" />}
                                {config.label}
                            </span>
                        );
                    })}
                </div>
            )}

            {/* Route info - hide fare and waiting time for walking-only routes */}
            {route.segments.length > 1 ? (
                <div className="flex flex-wrap gap-4 text-sm text-gray-600 mb-4 pb-4 border-b border-gray-50">
                    {route.summary.departureTime && (
                        <span className="w-full font-semibold text-navy">
                            {t('routeCard.departArrive', { from: shortTime(route.summary.departureTime), to: shortTime(route.summary.arrivalTime) })}
                        </span>
                    )}
                    <span className="font-semibold text-navy" data-testid="total-distance" data-source={distance?.source}
                        title={distance ? t(distance.source === 'street' ? 'distance.sourceStreet' : 'distance.sourceStops') : undefined}>
                        {distance ? formatDistance(distance.totalM, i18n.language, true) : t('distance.unavailable')}
                    </span>
                    <span>•</span>
                    <span>
                        {t('routeCard.cost', { cost: (route.details?.total_fare || route.summary.totalCost || 0).toLocaleString() })}
                    </span>
                    {(route.summary.waitMinutes ?? Math.ceil((route.details?.waiting_time_sec || 0) / 60)) > 0 && (
                        <>
                            <span>•</span>
                            <span>{t('routeCard.waiting', { time: route.summary.waitMinutes ?? Math.ceil((route.details?.waiting_time_sec || 0) / 60) })}</span>
                        </>
                    )}
                    {route.summary.initialWaitMinutes > 0 && (
                        <span className="w-full text-xs text-gray-500">
                            {t('routeCard.initialWait', { time: shortTime(route.summary.requestedTime), minutes: route.summary.initialWaitMinutes })}
                        </span>
                    )}
                </div>
            ) : (
                <div className="flex flex-wrap gap-4 text-sm text-gray-600 mb-4 pb-4 border-b border-gray-50">
                    <span className="text-gray-500 italic">{t('routeCard.walkOnly')}</span>
                </div>
            )}

            {route.legs && (
                <ol className="space-y-1 mb-4 text-xs text-gray-600">
                    {route.legs.map((leg: any) => (
                        <li key={leg.index}>
                            <span className="font-semibold text-navy">
                                {t('multiStop.legTitle', { index: leg.index, from: leg.fromName, to: leg.toName })}
                            </span>
                            {` · ${shortTime(leg.departureTime)} → ${shortTime(leg.arrivalTime)}`}
                            {leg.stopMinutes > 0 && ` · ${t('multiStop.stopDuration', { minutes: leg.stopMinutes })}`}
                        </li>
                    ))}
                    <li className="text-gray-400">{t('multiStop.journeyNote')}</li>
                </ol>
            )}

            <ul className="flex flex-wrap gap-2 mb-4">
                {route.segments.map((segment: any, idx: number) => (
                    <li key={`${segment.lineId}-${segment.from}-${segment.to}-${idx}`} className="flex items-center gap-2">
                        <span className={`px-2 py-1 rounded text-xs font-bold ${segment.mode === 'walk'
                            ? 'bg-gray-100 text-gray-600'
                            : segment.mode === 'stop'
                                ? 'bg-orange/10 text-orange'
                                : 'bg-blue-100 text-blue-700'
                            }`}>
                            {segment.mode === 'walk'
                                ? t('routeCard.walk')
                                : segment.mode === 'stop'
                                    ? t('multiStop.stopShort', { minutes: segment.stopMinutes })
                                    : segment.lineName}
                        </span>
                        <span className="text-xs text-gray-500">
                            {segment.mode !== 'stop' && `${minutesText(segment.duration)}${t('time.minsShort')}`}
                            {waitMinutesOf(segment) > 0 && (
                                <span className="text-orange ml-1">
                                    + {t('routeCard.waitShort', { time: waitMinutesOf(segment) })}
                                </span>
                            )}
                        </span>
                        {idx < route.segments.length - 1 && <span className="text-gray-300">→</span>}
                    </li>
                ))}
            </ul>

            <footer className="flex justify-between items-center pt-3 mt-2">
                <Button
                    variant="outline"
                    size="sm"
                    onClick={handleViewDetails}
                    className="text-navy hover:text-white hover:bg-orange hover:border-orange transition-colors"
                >
                    {t('routeCard.viewDetails')}
                </Button>
                <div className="flex items-center gap-2">
                    {saveError && <span className="text-xs text-red-600">{saveError}</span>}
                    {onSaveFavorite && (
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={handleSave}
                            disabled={saved}
                            className={saved ? 'text-red-500' : 'text-gray-400 hover:text-red-500 hover:bg-red-50'}
                        >
                            <Heart className={`h-4 w-4 mr-1 ${saved ? 'fill-current' : ''}`} />
                            {saved ? t('routeDetail.saved') : t('routeCard.save')}
                        </Button>
                    )}
                </div>
            </footer>
        </article>
    );
}
