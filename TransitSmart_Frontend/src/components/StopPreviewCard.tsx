import React from 'react';
import { Info } from 'lucide-react';
import { useTranslation } from 'react-i18next';

interface StopPreviewCardProps {
  stopName: string;
  onClose: () => void;
  style?: React.CSSProperties;
}

export default function StopPreviewCard({ stopName, style }: StopPreviewCardProps) {
  const { t } = useTranslation();

  return (
    <div
      className="absolute z-[100] w-64 bg-white/95 backdrop-blur-md rounded-xl shadow-2xl border border-gray-100 overflow-hidden animate-in fade-in zoom-in-95 duration-200"
      style={style}
    >
      <div className="h-32 bg-gray-200 relative">
        <img
          src="https://images.unsplash.com/photo-1570125909232-eb263c188f7e?auto=format&fit=crop&q=80&w=400&h=200"
          alt={t('stopPreview.illustration')}
          className="w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" />
        <div className="absolute bottom-3 left-3 text-white">
          <h4 className="font-bold text-sm shadow-black drop-shadow-md">{stopName}</h4>
          <p className="text-[10px] opacity-80">{t('stopPreview.illustration')}</p>
        </div>
      </div>

      <div className="p-3">
        <p className="flex items-start gap-1.5 text-xs text-gray-500">
          <Info size={14} className="flex-shrink-0 mt-0.5" />
          <span>{t('stopPreview.noExtraData')}</span>
        </p>
      </div>
    </div>
  );
}
