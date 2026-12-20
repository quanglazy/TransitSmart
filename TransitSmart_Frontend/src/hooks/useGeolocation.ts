import { useCallback, useState } from 'react';
import i18n from '@/i18n';

interface Position {
    lat: number;
    lng: number;
}

interface UseGeolocationReturn {
    position: Position | null;
    error: string | null;
    loading: boolean;
    requestPosition: () => Promise<Position>;
}

export default function useGeolocation(): UseGeolocationReturn {
    const [position, setPosition] = useState<Position | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);

    const requestPosition = useCallback(() => {
        if (!navigator.geolocation) {
            const message = i18n.t('geo.notSupported');
            setError(message);
            return Promise.reject(new Error(message));
        }

        setLoading(true);
        setError(null);

        return new Promise<Position>((resolve, reject) => {
            navigator.geolocation.getCurrentPosition(
                (coords) => {
                    const payload = {
                        lat: coords.coords.latitude,
                        lng: coords.coords.longitude,
                    };
                    setPosition(payload);
                    setLoading(false);
                    resolve(payload);
                },
                (err) => {
                    const message =
                        err.code === err.PERMISSION_DENIED
                            ? i18n.t('geo.permissionDenied')
                            : i18n.t('geo.unavailable');
                    setError(message);
                    setLoading(false);
                    reject(new Error(message));
                },
                { enableHighAccuracy: true, timeout: 10000 }
            );
        });
    }, []);

    return {
        position,
        error,
        loading,
        requestPosition,
    };
}
