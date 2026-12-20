import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Clock, Coins, Repeat, PersonStanding, Route as RouteIcon } from 'lucide-react';
import { formatDistance, type DistanceRoute, type RouteDistance } from '@/utils/distance';

interface StatsRoute extends DistanceRoute {
    summary: { totalDuration: number; totalCost?: number; transfers: number; walkMinutes?: number };
    details?: { total_fare?: number; walking_time_sec?: number };
}

function StatCard({ icon, title, children, testId }: { icon: ReactNode; title: string; children: ReactNode; testId?: string }) {
    return (
        <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100" data-testid={testId}>
            <div className="flex items-center gap-2 mb-1">
                {icon}
                <h3 className="text-xs font-semibold text-gray-500 uppercase">{title}</h3>
            </div>
            {children}
        </div>
    );
}

// Năm thẻ tổng quan ở trang chi tiết lộ trình và trang lộ trình đã lưu
export default function RouteStats({ route, distance }: { route: StatsRoute; distance: RouteDistance | null }) {
    const { t, i18n } = useTranslation();
    const iconClass = 'h-4 w-4 text-orange';
    const walkMinutes = route.summary.walkMinutes ?? Math.ceil((route.details?.walking_time_sec || 0) / 60);

    return (
        <>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
                <StatCard icon={<Clock className={iconClass} />} title={t('routeDetail.duration')}>
                    <p className="text-2xl font-bold text-navy">{route.summary.totalDuration} {t('routeDetail.mins')}</p>
                </StatCard>
                <StatCard icon={<RouteIcon className={iconClass} />} title={t('distance.total')} testId="total-distance-card">
                    {distance ? (
                        <>
                            <p className="text-2xl font-bold text-navy" data-testid="total-distance" data-source={distance.source}>{formatDistance(distance.totalM, i18n.language, true)}</p>
                            <p className="text-xs text-orange mt-1" data-testid="distance-source">
                                {t(distance.source === 'street' ? 'distance.sourceStreet' : 'distance.sourceStops')}
                            </p>
                            <p className="text-xs text-gray-500" data-testid="bus-distance">
                                {t('distance.bus')}: {formatDistance(distance.busM, i18n.language)}
                            </p>
                        </>
                    ) : (
                        <p className="text-sm font-semibold text-gray-500 mt-2" data-testid="total-distance">{t('distance.unavailable')}</p>
                    )}
                </StatCard>
                <StatCard icon={<Coins className={iconClass} />} title={t('routeDetail.cost')}>
                    <p className="text-2xl font-bold text-navy">{(route.details?.total_fare || route.summary.totalCost || 0).toLocaleString()}₫</p>
                </StatCard>
                <StatCard icon={<Repeat className={iconClass} />} title={t('routeDetail.transfers')}>
                    <p className="text-2xl font-bold text-navy">{route.summary.transfers} {t('routeDetail.times')}</p>
                </StatCard>
                <StatCard icon={<PersonStanding className={iconClass} />} title={t('routeDetail.walking')}>
                    <p className="text-2xl font-bold text-navy">
                        {walkMinutes} {t('routeDetail.mins')}
                        {distance && (
                            <span className="text-base font-semibold text-gray-500" data-testid="walk-distance" title={t('distance.walk')}>
                                {' · '}{formatDistance(distance.walkM, i18n.language)}
                            </span>
                        )}
                    </p>
                </StatCard>
            </div>
            <p className="text-xs text-gray-400 mt-2">{t('distance.note')}</p>
        </>
    );
}
