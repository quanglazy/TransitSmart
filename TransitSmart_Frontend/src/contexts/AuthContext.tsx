import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useState,
    ReactNode,
} from 'react';
import {
    login as loginRequest,
    register as registerRequest,
    getCurrentUser,
    setAuthToken,
    setTokenRefreshedHandler,
} from '../services/api';
import i18n from '../i18n';

const STORAGE_KEY = 'transit-auth';
const REFRESH_TOKEN_KEY = 'transit-auth-refresh';

export interface User {
    id: string;
    name?: string;
    email: string;
    role?: string;
    isAdmin?: boolean;
    path_url?: string; // Avatar URL
}

interface AuthState {
    user: User | null;
    token: string | null;
}

interface AuthContextType extends AuthState {
    login: (credentials: any) => Promise<any>;
    register: (payload: any) => Promise<any>;
    logout: () => void;
    refreshUser: () => Promise<void>;
    refresh: () => Promise<void>;
    isAuthenticated: boolean;
    isAdmin: boolean;
}

const AuthContext = createContext<AuthContextType>({
    user: null,
    token: null,
    login: async () => { },
    register: async () => { },
    logout: () => { },
    refreshUser: async () => { },
    refresh: async () => { },
    isAuthenticated: false,
    isAdmin: false,
});

function getInitialAuth(): AuthState {
    try {
        const stored = localStorage.getItem(STORAGE_KEY);
        if (!stored) return { user: null, token: null };
        const parsed: AuthState = JSON.parse(stored);
        setAuthToken(parsed.token);
        return parsed;
    } catch {
        return { user: null, token: null };
    }
}

export function AuthProvider({ children }: { children: ReactNode }) {
    const [authState, setAuthState] = useState<AuthState>(getInitialAuth);

    useEffect(() => {
        setTokenRefreshedHandler((token) => setAuthState((prev) => ({ ...prev, token })));
        return () => setTokenRefreshedHandler(null);
    }, []);

    const refreshUser = useCallback(async () => {
        try {
            const response = await getCurrentUser() as any;
            const userData = response?.user || response;
            if (userData) {
                // Ensure role is set properly from isAdmin flag
                const user = {
                    ...userData,
                    role: userData.role || (userData.isAdmin ? 'admin' : 'user')
                };
                setAuthState(prev => ({
                    ...prev,
                    user: user,
                }));
            }
        } catch (error) {
            console.error('Failed to refresh user:', error);
            // Không tự đăng xuất ở đây: logout có thể kích hoạt refresh và gây vòng lặp
        }
    }, []);

    const logout = useCallback(async () => {
        try {
            // Call logout API to invalidate refresh token
            const { logoutApi } = await import('../services/api');
            await logoutApi();
        } catch (error) {
            console.error('Logout error:', error);
        } finally {
            // Clear all tokens
            localStorage.removeItem(STORAGE_KEY);
            localStorage.removeItem(REFRESH_TOKEN_KEY);
            setAuthState({ user: null, token: null });
        }
    }, []);

    useEffect(() => {
        if (authState.token) {
            setAuthToken(authState.token);
            localStorage.setItem(STORAGE_KEY, JSON.stringify(authState));
        } else {
            setAuthToken(null);
            localStorage.removeItem(STORAGE_KEY);
        }
    }, [authState]);

    const login = useCallback(async (credentials: any) => {
        const { email } = credentials;

        if (!email.includes('@')) {
            throw new Error(i18n.t('errors.emailMustContainAt'));
        }

        // All logins go through backend
        const response = await loginRequest(credentials) as any;

        // Add role from backend response or default to 'user'
        const user = {
            ...response.user,
            role: response.user.role || (response.user.isAdmin ? 'admin' : 'user')
        };

        // Store refresh token separately
        if (response.refreshToken) {
            localStorage.setItem(REFRESH_TOKEN_KEY, response.refreshToken);
        }

        setAuthToken(response.token);
        setAuthState({
            user,
            token: response.token,
        });
        return { user, token: response.token };
    }, []);

    const register = useCallback(async (payload: any) => {
        // Validate email for regular users
        if (!payload.email.includes('@')) {
            throw new Error(i18n.t('errors.emailMustContainAt'));
        }

        const response = await registerRequest(payload) as any;

        // Store refresh token separately
        if (response.refreshToken) {
            localStorage.setItem(REFRESH_TOKEN_KEY, response.refreshToken);
        }

        setAuthToken(response.token);
        setAuthState({
            user: response.user,
            token: response.token,
        });
        return response;
    }, []);

    const refresh = useCallback(async () => {
        if (!authState.token) return;
        try {
            const response = await getCurrentUser() as any;
            const userData = response?.user || response;
            if (userData) {
                // Ensure role is set properly from isAdmin flag
                const user = {
                    ...userData,
                    role: userData.role || (userData.isAdmin ? 'admin' : 'user')
                };
                setAuthState((prev) => ({ ...prev, user }));
            }
        } catch {
            logout();
        }
    }, [authState.token, logout]);

    useEffect(() => {
        if (authState.token && !authState.user) {
            refresh();
        }
    }, [authState.token, authState.user, refresh]);

    const value = useMemo(
        () => ({
            user: authState.user,
            token: authState.token,
            login,
            register,
            logout,
            refreshUser,
            refresh,
            isAuthenticated: Boolean(authState.token),
            isAdmin: authState.user?.role === 'admin',
        }),
        [authState, login, register, logout, refresh, refreshUser]
    );

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
