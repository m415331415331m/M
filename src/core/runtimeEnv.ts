export type RuntimeEnvironment = 'DEVELOPMENT' | 'STAGING' | 'PRODUCTION';

export function resolveRuntimeEnvironment(
  env: Record<string, string | undefined> = typeof process !== 'undefined' ? process.env : {},
): RuntimeEnvironment {
  const explicit = String(env['WESAL_ENV'] || env['VITE_WESAL_ENV'] || '')
    .trim()
    .toLowerCase();
  if (explicit === 'production' || explicit === 'prod') return 'PRODUCTION';
  if (explicit === 'staging' || explicit === 'stage') return 'STAGING';
  if (explicit === 'development' || explicit === 'dev') return 'DEVELOPMENT';

  const nodeEnv = String(env['NODE_ENV'] || '')
    .trim()
    .toLowerCase();
  if (nodeEnv === 'production') return 'PRODUCTION';
  if (nodeEnv === 'staging') return 'STAGING';
  return 'DEVELOPMENT';
}

export function formatFriendlyHttpError(
  status: number,
  serverErrorAr?: string,
  serverErrorEn?: string,
  lang: 'ar' | 'en' = 'ar',
): string {
  const isAr = lang === 'ar';
  const trimmedAr = String(serverErrorAr || '').trim();
  const trimmedEn = String(serverErrorEn || '').trim();
  if (isAr && trimmedAr && !/^HTTP\s+\d+$/i.test(trimmedAr)) return trimmedAr;
  if (!isAr && trimmedEn && !/^HTTP\s+\d+$/i.test(trimmedEn)) return trimmedEn;
  if (trimmedAr && !/^HTTP\s+\d+$/i.test(trimmedAr)) return trimmedAr;
  if (trimmedEn && !/^HTTP\s+\d+$/i.test(trimmedEn)) return trimmedEn;

  if (status === 401) {
    return isAr
      ? 'انتهت جلسة الدخول أو يلزم تسجيل الدخول مجدداً.'
      : 'Your session expired. Please sign in again.';
  }
  if (status === 403) {
    return isAr
      ? 'عذراً، لا تملك صلاحية تنفيذ هذه العملية.'
      : 'You do not have permission to perform this action.';
  }
  if (status === 404) {
    return isAr ? 'العنصر المطلوب غير موجود.' : 'The requested item was not found.';
  }
  if (status === 409) {
    return isAr
      ? 'تم تحديث هذا السجل مسبقاً أو يوجد تعارض في العملية.'
      : 'This record was already updated or conflicts with current state.';
  }
  if (status === 429) {
    return isAr
      ? 'طلبات كثيرة خلال وقت قصير، يرجى الانتظار بضع ثوانٍ ثم المحاولة.'
      : 'Too many requests right now. Please wait a few seconds and retry.';
  }
  if (status >= 500) {
    return isAr
      ? 'خدمة الخادم تواجه ضغطاً مؤقتاً، يرجى المحاولة بعد لحظات.'
      : 'Server is temporarily unavailable. Please try again in a moment.';
  }
  return isAr ? 'تعذر إتمام الطلب، يرجى المحاولة مجدداً.' : 'Could not complete the request. Please try again.';
}
