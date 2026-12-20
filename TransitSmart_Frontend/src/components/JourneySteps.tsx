import { Clock, MapPin } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { shortTime } from '@/utils/routeTransform';

export function LegTitle({ route, index }: { route: any; index: number }) {
    const { t } = useTranslation();
    const segment = route.segments[index];
    const previous = route.segments[index - 1];
    if (!route.legs || !segment?.legIndex || segment.mode === 'stop') return null;
    if (previous && previous.mode !== 'stop') return null;

    const leg = route.legs[segment.legIndex - 1];
    return (
        <p className="text-xs font-semibold text-orange uppercase tracking-wide mb-2">
            {t('multiStop.legTitle', { index: leg.index, from: leg.fromName, to: leg.toName })}
        </p>
    );
}

export function StopoverStep({ segment }: { segment: any }) {
    const { t } = useTranslation();
    return (
        <div>
            <h3 className="font-bold text-navy mb-2 flex items-center gap-2">
                <MapPin className="h-4 w-4 text-orange" />
                {t('multiStop.stopAt', { name: segment.stopName })}
            </h3>
            <p className="text-xs text-gray-500 flex items-center gap-1">
                <Clock className="h-3 w-3" />
                {segment.stopMinutes > 0 ? t('multiStop.stopDuration', { minutes: segment.stopMinutes }) : t('multiStop.noStop')}
                {` · ${shortTime(segment.arrivalTime)} → ${shortTime(segment.departureTime)}`}
            </p>
            {segment.waitMinutes > 0 && (
                <p className="text-xs text-orange mt-1">{t('routeCard.waitShort', { time: segment.waitMinutes })}</p>
            )}
        </div>
    );
}
