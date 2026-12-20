import i18n from '@/i18n';

type TFunction = (key: string, options?: any) => string;

const RULES: Array<[string[], string]> = [
    [['Email phải chứa ký tự @', 'Email không hợp lệ'], 'errors.emailMustContainAt'],
    [['Email không đúng định dạng'], 'errors.invalidEmail'],
    [['Vui lòng nhập đầy đủ'], 'errors.missingFields'],
    [['Mật khẩu phải có ít nhất'], 'errors.passwordTooShort'],
    [['Email này đã được đăng ký'], 'errors.emailExists'],
    [['Tài khoản không tồn tại'], 'errors.accountNotFound'],
    [['Email hoặc mật khẩu không chính xác'], 'errors.wrongCredentials'],
    [['Không thể đăng nhập'], 'auth.loginError'],
    [['Không thể đăng ký'], 'auth.registerError'],
    [['Too many', 'Quá nhiều yêu cầu'], 'errors.tooManyRequests'],
    [['Phiên đăng nhập hết hạn'], 'errors.sessionExpired'],
    [['Bạn không có quyền'], 'errors.noPermission'],
    [['Dịch vụ tìm đường'], 'errors.routingServiceUnavailable'],
    [['Giờ khởi hành không hợp lệ'], 'errors.invalidDepartureTime'],
    [['Không tìm thấy lộ trình đã lưu'], 'errors.failedToLoadRoute'],
    [['Không tìm thấy lộ trình', 'no bus connections'], 'errors.noRouteFound'],
    [['Vui lòng cung cấp điểm đi', 'Vui lòng cung cấp toạ độ', 'At least 2 coordinates'], 'errors.invalidCoords'],
    [['Không thể xác định trạm xuất phát'], 'errors.noOriginStop'],
    [['Yêu cầu đăng nhập để lưu lịch sử'], 'errors.loginRequiredToSaveHistory'],
    [['Bạn cần đăng nhập để lưu lộ trình'], 'errors.loginRequiredToSave'],
    [['Yêu cầu đăng nhập'], 'errors.loginRequired'],
    [['Không thể tải thông tin'], 'errors.failedToLoadProfile'],
    [['File ảnh quá lớn', '3MB'], 'errors.avatarTooLarge'],
    [['Chỉ chấp nhận file ảnh'], 'errors.avatarInvalidType'],
    [['Không thể upload ảnh'], 'errors.avatarFailed'],
    [['Không thể xoá lộ trình', 'Không thể xóa lộ trình'], 'errors.failedToRemoveFavorite'],
    [['Không thể xoá lịch sử', 'Không thể xóa lịch sử'], 'errors.failedToDeleteHistory'],
    [['Đã lưu lộ trình vào yêu thích'], 'errors.savedToFavorites'],
    [['Không thể lưu lộ trình', 'Không tìm thấy thông tin lộ trình để lưu'], 'errors.failedToSaveFavorite'],
    [['Không thể tải đánh giá'], 'errors.failedToLoadReviews'],
    [['Không thể lưu đánh giá', 'Không thể gửi đánh giá', 'Điểm đánh giá'], 'errors.failedToSubmitReview'],
    [['Không thể xoá đánh giá', 'Không thể xóa đánh giá'], 'errors.failedToDeleteReview'],
    [['Không thể tải danh sách người dùng'], 'errors.failedToLoadUsers'],
    [['Không thể xoá người dùng', 'Không thể xóa người dùng'], 'errors.failedToDeleteUser'],
    [['Đã xảy ra lỗi nội bộ', 'Internal server error'], 'errors.serverError'],
];

export function translateError(errorMsg: string | undefined | null, t: TFunction, fallbackKey?: string): string {
    if (!errorMsg) return t(fallbackKey || 'errors.networkError');

    const msg = errorMsg.trim();
    for (const [patterns, key] of RULES) {
        if (patterns.some((pattern) => msg.includes(pattern))) {
            return t(key);
        }
    }

    if (fallbackKey && !i18n.language?.startsWith('vi')) {
        return t(fallbackKey);
    }
    return msg;
}

export function getErrorMessage(err: any, t: TFunction, fallbackKey: string): string {
    const data = err?.response?.data;
    if (data?.code && i18n.exists(`errors.codes.${data.code}`)) {
        let message = t(`errors.codes.${data.code}`, data.params || {});
        if (data.suggested_modes?.length && i18n.exists(`walkingMode.suggest.${data.walking_mode}`)) {
            message += ` ${t(`walkingMode.suggest.${data.walking_mode}`)}`;
        }
        return data.failed_leg ? `${t('multiStop.legFailed', data.failed_leg)} ${message}` : message;
    }
    const serverMessage = data?.message;
    if (serverMessage) return translateError(serverMessage, t, fallbackKey);
    if (err?.response?.status === 429) return t('errors.tooManyRequests');
    if (err?.response?.status >= 500) return t('errors.serverError');
    if (err?.request && !err?.response) return t('errors.networkError');
    if (err?.message) return translateError(err.message, t, fallbackKey);
    return t(fallbackKey);
}
