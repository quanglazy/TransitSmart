import { Clock, Footprints, Pencil, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatWalkingLimit, type WalkingMode } from '@/utils/walkingMode';

type Place = { label?: string; fullName?: string } | null;

interface JourneySummaryProps {
    from: Place;
    to: Place;
    waypoints: { id: number; place: Place; stopMinutes: number }[];
    departureTime: string;
    walkingMode: WalkingMode;
    inputsChanged: boolean;
    onEdit: () => void;
    onClear: () => void;
}

const placeName = (place: Place) => place?.label || place?.fullName || '';

export default function JourneySummary({ from, to, waypoints, departureTime, walkingMode, inputsChanged, onEdit, onClear }: JourneySummaryProps) {
    const { t } = useTranslation();

    return (
        <section className="p-4 border-b border-gray-100 bg-white" data-testid="journey-summary">
            <div className="flex items-center justify-between mb-2">
                <h2 className="text-base font-bold text-navy">{t('journeySummary.title')}</h2>
                <button
                    type="button"
                    onClick={onClear}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm text-red-500 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                >
                    <Trash2 className="h-4 w-4" /> {t('home.clear')}
                </button>
            </div>

            <ol className="space-y-1 text-sm">
                <li className="flex items-start gap-2">
                    <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-blue-600" />
                    <p className="min-w-0"><span className="text-gray-500">{t('home.from')}: </span><span className="font-medium text-navy">{placeName(from)}</span></p>
                </li>
                {waypoints.map((waypoint, idx) => (
                    <li key={waypoint.id} className="flex items-start gap-2">
                        <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-orange" />
                        <p className="min-w-0">
                            <span className="text-gray-500">{t('multiStop.waypoint', { index: idx + 1 })}: </span>
                            <span className="font-medium text-navy">{placeName(waypoint.place)}</span>
                            <span className="text-gray-500"> · {waypoint.stopMinutes > 0 ? t('multiStop.stopDuration', { minutes: waypoint.stopMinutes }) : t('multiStop.noStop')}</span>
                        </p>
                    </li>
                ))}
                <li className="flex items-start gap-2">
                    <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-red-600" />
                    <p className="min-w-0"><span className="text-gray-500">{t('home.to')}: </span><span className="font-medium text-navy">{placeName(to)}</span></p>
                </li>
            </ol>

            <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-600">
                <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5" strokeWidth={1.75} />
                    {departureTime || t('home.departNow')}
                </span>
                <span className="inline-flex items-center gap-1">
                    <Footprints className="h-3.5 w-3.5" strokeWidth={1.75} />
                    {t(`walkingMode.${walkingMode}`)} · {formatWalkingLimit(walkingMode)}
                </span>
            </p>

            {inputsChanged && (
                <p className="mt-2 rounded-md bg-orange/10 px-2 py-1 text-xs text-orange-hover">{t('journeySummary.changed')}</p>
            )}

            <button
                type="button"
                onClick={onEdit}
                aria-expanded={false}
                aria-controls="journey-form"
                className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-lg border border-navy px-3 py-2 text-sm font-semibold text-navy hover:bg-navy hover:text-white transition-colors cursor-pointer"
            >
                <Pencil className="h-4 w-4" strokeWidth={1.75} />
                {t('journeySummary.edit')}
            </button>
        </section>
    );
}
