export type VerificationStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'NEEDS_MORE_INFO' | string;
export type DocumentReviewStatus = 'PENDING' | 'APPROVED' | 'NEEDS_INFO' | 'REJECTED' | string;

export interface VerificationQueueMerchant {
  id: number;
  verificationStatus: VerificationStatus;
}

export interface VerificationQueueDocument {
  id: number;
  entityType: string;
  entityId: number;
  ownerUserId?: number | null;
  status: DocumentReviewStatus;
  fileUrl: string;
}

export type MerchantFilterTab = 'PENDING' | 'APPROVED' | 'REJECTED' | 'ALL';
export type DocumentFilterTab = 'PENDING' | 'REVIEWED' | 'ALL';

export function isMerchantPending(status?: string | null): boolean {
  const normalized = String(status || 'PENDING').toUpperCase();
  return normalized === 'PENDING' || normalized === 'NEEDS_MORE_INFO';
}

export function filterMerchantsByTab<T extends VerificationQueueMerchant>(
  items: readonly T[],
  filter: MerchantFilterTab,
): T[] {
  if (filter === 'ALL') return [...items];
  if (filter === 'PENDING') {
    return items.filter((m) => isMerchantPending(m.verificationStatus));
  }
  return items.filter((m) => String(m.verificationStatus || '').toUpperCase() === filter);
}

export function summarizeMerchantQueue<T extends VerificationQueueMerchant>(items: readonly T[]): {
  pending: number;
  approved: number;
  rejected: number;
  total: number;
} {
  let pending = 0;
  let approved = 0;
  let rejected = 0;
  for (const item of items) {
    const s = String(item.verificationStatus || 'PENDING').toUpperCase();
    if (s === 'APPROVED') approved += 1;
    else if (s === 'REJECTED') rejected += 1;
    else pending += 1;
  }
  return { pending, approved, rejected, total: items.length };
}

export function isDocumentPending(status?: string | null): boolean {
  const normalized = String(status || 'PENDING').toUpperCase();
  return normalized === '' || normalized === 'PENDING';
}

export function filterDocumentsByTab<T extends VerificationQueueDocument>(
  items: readonly T[],
  filter: DocumentFilterTab,
): T[] {
  if (filter === 'ALL') return [...items];
  if (filter === 'PENDING') {
    return items.filter((d) => isDocumentPending(d.status));
  }
  return items.filter((d) => !isDocumentPending(d.status));
}

export function groupMerchantDocuments<T extends VerificationQueueDocument>(
  docs: readonly T[],
  merchantId: number,
  ownerUserId?: number | null,
): T[] {
  return docs.filter((d) => {
    const type = String(d.entityType || '').toUpperCase();
    if (type === 'MERCHANT' && Number(d.entityId) === merchantId) return true;
    if (ownerUserId && Number(d.ownerUserId) === Number(ownerUserId) && (type === 'MERCHANT' || type === 'MERCHANT_KYC')) {
      return true;
    }
    return false;
  });
}

export function groupDriverDocuments<T extends VerificationQueueDocument>(
  docs: readonly T[],
  driverId: number,
  ownerUserId?: number | null,
): T[] {
  return docs.filter((d) => {
    const type = String(d.entityType || '').toUpperCase();
    if (type === 'DRIVER' && Number(d.entityId) === driverId) return true;
    if (ownerUserId && Number(d.ownerUserId) === Number(ownerUserId) && (type === 'DRIVER' || type === 'DRIVER_KYC')) {
      return true;
    }
    return false;
  });
}

export const DRIVER_REQUIRED_DOC_TYPES: ReadonlyArray<{
  code: 'NATIONAL_ID' | 'PERSONAL_PHOTO' | 'DRIVER_LICENSE' | 'VEHICLE_REG';
  labelAr: string;
  labelEn: string;
}> = [
  { code: 'NATIONAL_ID', labelAr: 'الهوية الوطنية / البطاقة الشخصية', labelEn: 'National ID Card' },
  { code: 'PERSONAL_PHOTO', labelAr: 'الصورة الشخصية للمندوب', labelEn: 'Personal Portrait Photo' },
  { code: 'DRIVER_LICENSE', labelAr: 'رخصة القيادة', labelEn: 'Driver License' },
  { code: 'VEHICLE_REG', labelAr: 'استمارة / ملكية المركبة', labelEn: 'Vehicle Registration' },
];

export interface DriverChecklistEntry<T extends VerificationQueueDocument & { docType?: string }> {
  code: string;
  labelAr: string;
  labelEn: string;
  uploaded: boolean;
  isStandard: boolean;
  docs: T[];
}

export function buildDriverDocumentChecklist<T extends VerificationQueueDocument & { docType?: string }>(
  docs: readonly T[],
): DriverChecklistEntry<T>[] {
  const standardCodes = new Set<string>(DRIVER_REQUIRED_DOC_TYPES.map((d) => d.code));
  const entries: DriverChecklistEntry<T>[] = DRIVER_REQUIRED_DOC_TYPES.map((spec) => {
    const matched = docs.filter((d) => String(d.docType || '').trim().toUpperCase() === spec.code);
    return {
      code: spec.code,
      labelAr: spec.labelAr,
      labelEn: spec.labelEn,
      uploaded: matched.length > 0,
      isStandard: true,
      docs: matched,
    };
  });

  const extraByType = new Map<string, T[]>();
  for (const d of docs) {
    const code = String(d.docType || 'OTHER').trim().toUpperCase() || 'OTHER';
    if (standardCodes.has(code)) continue;
    const list = extraByType.get(code) ?? [];
    list.push(d);
    extraByType.set(code, list);
  }
  for (const [code, extraDocs] of extraByType.entries()) {
    entries.push({
      code,
      labelAr: code,
      labelEn: code,
      uploaded: true,
      isStandard: false,
      docs: extraDocs,
    });
  }
  return entries;
}

export type DocumentPreviewKind = 'image' | 'pdf' | 'generated' | 'external';

export function classifyDocumentPreview(fileUrl: string, mimeType?: string | null): DocumentPreviewKind {
  const url = String(fileUrl || '').trim().toLowerCase();
  const mime = String(mimeType || '').trim().toLowerCase();
  if (url.includes('docs.mawasil.sa/')) return 'generated';
  if (mime.startsWith('image/') || /\.(png|jpe?g|webp|gif|svg)(\?|#|$)/i.test(url)) return 'image';
  if (mime === 'application/pdf' || /\.pdf(\?|#|$)/i.test(url)) return 'pdf';
  if (url.startsWith('/api/uploads/')) return 'image';
  return 'external';
}

export interface WsAudienceCheckContext {
  userId: number;
  roleCode: string;
  storeIds: number[];
  driverId: number | null;
}

export interface WsEventAudienceScope {
  userIds?: number[];
  storeId?: number | null;
  storeIds?: number[];
  driverId?: number | null;
  publicEvent?: boolean;
}

export function canWsClientReceiveEvent(
  ctx: WsAudienceCheckContext,
  event: string,
  payload: Record<string, unknown>,
  scope?: WsEventAudienceScope,
): boolean {
  const isAdminOnlyEvent = event === 'presence:updated' || event === 'user:logged_in';
  const isPublic = !isAdminOnlyEvent && (Boolean(scope?.publicEvent) || event === 'catalog:updated' || event === 'maintenance:updated');

  // Read-only unauthenticated guest visitors may ONLY receive public catalog/maintenance broadcasts.
  if (ctx.roleCode === 'GUEST' || ctx.userId <= 0) {
    return isPublic;
  }

  const isAdmin = ctx.roleCode === 'ADMIN' || ctx.roleCode === 'SUPER_ADMIN';
  if (isPublic || isAdmin) return true;
  if (isAdminOnlyEvent) return false;

  const targetUserIds = new Set(scope?.userIds ?? []);
  if (targetUserIds.has(ctx.userId)) return true;

  const payloadStoreId = scope?.storeId ?? (typeof payload.storeId === 'number' ? payload.storeId : null);
  if (payloadStoreId !== null && ctx.storeIds.includes(payloadStoreId)) return true;

  if (Array.isArray(scope?.storeIds) && scope.storeIds.some((id) => ctx.storeIds.includes(id))) {
    return true;
  }

  const payloadDriverId = scope?.driverId ?? (typeof payload.driverId === 'number' ? payload.driverId : null);
  if (payloadDriverId !== null && ctx.driverId === payloadDriverId) return true;

  return false;
}

const DRIVER_REVIEW_PRIORITY: Record<string, number> = {
  PENDING: 0,
  NEEDS_MORE_INFO: 1,
  NEEDS_INFO: 1,
  APPROVED: 2,
  SUSPENDED: 3,
  REJECTED: 4,
};

export function sortDriversForReview<T extends { id?: number; verificationStatus?: string | null }>(
  driversList: readonly T[],
): T[] {
  return [...driversList].sort((a, b) => {
    const aStatus = String(a.verificationStatus || 'PENDING').toUpperCase();
    const bStatus = String(b.verificationStatus || 'PENDING').toUpperCase();
    const aRank = DRIVER_REVIEW_PRIORITY[aStatus] ?? 5;
    const bRank = DRIVER_REVIEW_PRIORITY[bStatus] ?? 5;
    if (aRank !== bRank) return aRank - bRank;
    return Number(b.id || 0) - Number(a.id || 0);
  });
}

export function buildAdminPendingQueueSummary(params: {
  merchants?: readonly { verificationStatus?: string | null }[];
  drivers?: readonly { verificationStatus?: string | null }[];
  documents?: readonly { status?: string | null }[];
}): {
  pendingMerchants: number;
  pendingDrivers: number;
  pendingDocs: number;
  totalPendingActions: number;
} {
  const pendingMerchants = (params.merchants ?? []).filter((m) => isMerchantPending(m.verificationStatus)).length;
  const pendingDrivers = (params.drivers ?? []).filter((d) => {
    const s = String(d.verificationStatus || 'PENDING').toUpperCase();
    return s === 'PENDING' || s === 'NEEDS_MORE_INFO' || s === 'NEEDS_INFO';
  }).length;
  const pendingDocs = (params.documents ?? []).filter((doc) => isDocumentPending(doc.status)).length;
  return {
    pendingMerchants,
    pendingDrivers,
    pendingDocs,
    totalPendingActions: pendingMerchants + pendingDrivers + pendingDocs,
  };
}


