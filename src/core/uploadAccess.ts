export const PUBLIC_UPLOAD_ENTITY_TYPES = new Set(['PRODUCT', 'STORE', 'GENERAL', 'AVATAR', '']);

const SAFE_UPLOAD_FILENAME_REGEX = /^[a-f0-9-]+\.(png|jpg|jpeg|webp|pdf)$/i;

export function isValidUploadFilename(filename: string): boolean {
  return SAFE_UPLOAD_FILENAME_REGEX.test(String(filename || '').trim());
}

export function isPublicUploadEntityType(entityType?: string | null): boolean {
  const normalized = String(entityType ?? '').trim().toUpperCase();
  return PUBLIC_UPLOAD_ENTITY_TYPES.has(normalized);
}

export function canAccessPrivateUpload(params: {
  roleCode?: string | null;
  userId?: number | null;
  ownerUserId?: number | null;
  orderParticipantAllowed?: boolean;
}): boolean {
  const role = String(params.roleCode || '').toUpperCase();
  if (role === 'ADMIN' || role === 'SUPER_ADMIN') return true;
  if (params.userId && params.ownerUserId && params.userId === params.ownerUserId) return true;
  if (params.orderParticipantAllowed) return true;
  return false;
}

export function appendUploadTokenUrl(rawUrl: string, token?: string | null): string {
  const url = String(rawUrl || '').trim();
  if (!url) return '';
  if (!token) return url;
  if (!url.startsWith('/api/uploads/') && !/^\/api\/documents\/\d+\/content/.test(url)) {
    return url;
  }
  if (url.includes('token=')) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}token=${encodeURIComponent(token)}`;
}
