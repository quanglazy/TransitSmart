import type { TFunction } from 'i18next';

export type WalkingMode = 'strict' | 'balanced' | 'flexible';

export const WALKING_MODES: WalkingMode[] = ['strict', 'balanced', 'flexible'];

// Giới hạn mỗi đoạn đi bộ (mét, đường chim bay) – khớp với WALKING_MODES ở Backend
export const WALKING_LIMITS: Record<WalkingMode, number> = { strict: 300, balanced: 500, flexible: 1000 };

// Tìm kiếm mới mặc định "Cân bằng"
export const DEFAULT_WALKING_MODE: WalkingMode = 'balanced';

// Lịch sử và lộ trình yêu thích cũ chưa có walkingMode được tìm với giới hạn 1.000 m
export const LEGACY_WALKING_MODE: WalkingMode = 'flexible';

export const isWalkingMode = (value: unknown): value is WalkingMode =>
    WALKING_MODES.includes(value as WalkingMode);

export const savedWalkingMode = (value: unknown): WalkingMode =>
    (isWalkingMode(value) ? value : LEGACY_WALKING_MODE);

export const formatWalkingLimit = (mode: WalkingMode) => {
    const meters = WALKING_LIMITS[mode];
    return meters >= 1000 ? `${meters / 1000} km` : `${meters} m`;
};

// "Phạm vi đi bộ: Cân bằng · tối đa 500 m mỗi đoạn (đường chim bay)"
export const walkingModeUsedText = (value: unknown, t: TFunction) => {
    const mode = savedWalkingMode(value);
    return t('walkingMode.used', { mode: t(`walkingMode.${mode}`), limit: formatWalkingLimit(mode) });
};
