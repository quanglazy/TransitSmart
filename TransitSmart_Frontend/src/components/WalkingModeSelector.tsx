import { useState } from 'react';
import { Footprints, Info } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { WALKING_MODES, formatWalkingLimit, type WalkingMode } from '@/utils/walkingMode';

interface WalkingModeSelectorProps {
    value: WalkingMode;
    onChange: (mode: WalkingMode) => void;
    disabled?: boolean;
}

export default function WalkingModeSelector({ value, onChange, disabled = false }: WalkingModeSelectorProps) {
    const { t } = useTranslation();
    const [showInfo, setShowInfo] = useState(false);

    return (
        <div data-testid="walking-mode">
            <div className="flex items-center gap-1.5 mb-2">
                <Footprints className="h-4 w-4 text-navy" strokeWidth={1.75} />
                <span id="walking-mode-label" className="text-xs font-bold text-gray-600">{t('walkingMode.title')}</span>
                <button
                    type="button"
                    onClick={() => setShowInfo((open) => !open)}
                    aria-expanded={showInfo}
                    aria-controls="walking-mode-info"
                    aria-label={t('walkingMode.infoLabel')}
                    title={t('walkingMode.infoLabel')}
                    className="rounded-full p-0.5 text-gray-400 hover:text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange cursor-pointer"
                >
                    <Info className="h-4 w-4" strokeWidth={1.75} />
                </button>
            </div>

            <div role="radiogroup" aria-labelledby="walking-mode-label" className="grid grid-cols-3 gap-2">
                {WALKING_MODES.map((mode) => {
                    const selected = mode === value;
                    return (
                        <button
                            key={mode}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            disabled={disabled}
                            onClick={() => onChange(mode)}
                            className={`rounded-lg border px-2 py-2 text-center transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange ${selected
                                ? 'border-navy bg-navy text-white shadow-sm'
                                : 'border-gray-200 bg-white text-navy hover:border-navy/40 hover:bg-gray-50'
                                }`}
                        >
                            <span className="block text-sm font-semibold">{t(`walkingMode.${mode}`)}</span>
                            <span className={`block text-xs ${selected ? 'text-orange-300' : 'text-gray-500'}`}>{formatWalkingLimit(mode)}</span>
                        </button>
                    );
                })}
            </div>

            <p className="mt-2 text-xs text-gray-500">{t(`walkingMode.hint.${value}`)}</p>

            {showInfo && (
                <p id="walking-mode-info" className="mt-2 rounded-lg border border-navy/10 bg-navy/5 p-2.5 text-xs leading-relaxed text-gray-600">
                    {t('walkingMode.info')}
                </p>
            )}
        </div>
    );
}
