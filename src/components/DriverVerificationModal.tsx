import React, { useEffect, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  FileCheck2,
  FileWarning,
  MapPin,
  Phone,
  ShieldCheck,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { buildDriverDocumentChecklist } from '../core/verificationWorkflow';
import type { PreviewableDocumentItem } from './DocumentPreviewModal';

export interface AdminDriverDetail {
  id: number;
  userId?: number;
  fullName: string;
  email: string;
  phone: string;
  vehicleType: string;
  plateNumber: string;
  nationalId?: string;
  verificationStatus: string;
  isOnline: boolean;
  userIsActive?: boolean;
  userCreatedAt?: string | null;
  zoneNameAr?: string;
  zoneCity?: string;
  wsConnected?: boolean;
  currentLat: number | null;
  currentLng: number | null;
  lastLocationAt: string | null;
  totalDeliveries: number;
  documents?: PreviewableDocumentItem[];
}

interface DriverVerificationModalProps {
  driver: AdminDriverDetail | null;
  isAr: boolean;
  busy?: boolean;
  onClose: () => void;
  onOpenDocument: (doc: PreviewableDocumentItem) => void;
  onVerify: (
    driverId: number,
    status: 'APPROVED' | 'NEEDS_MORE_INFO' | 'SUSPENDED' | 'REJECTED',
    reason: string,
  ) => Promise<void> | void;
}

export function DriverVerificationModal({
  driver,
  isAr,
  busy = false,
  onClose,
  onOpenDocument,
  onVerify,
}: DriverVerificationModalProps) {
  const [note, setNote] = useState('');

  useEffect(() => {
    setNote('');
  }, [driver?.id]);

  useEffect(() => {
    if (!driver) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [driver, onClose]);

  if (!driver) return null;

  const t = (ar: string, en: string) => (isAr ? ar : en);
  const docs = driver.documents ?? [];
  const checklist = buildDriverDocumentChecklist(docs);
  const uploadedStandardCount = checklist.filter((e) => e.isStandard && e.uploaded).length;

  const statusUpper = String(driver.verificationStatus || 'PENDING').toUpperCase();
  const statusBadgeCls =
    statusUpper === 'APPROVED'
      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
      : statusUpper === 'REJECTED' || statusUpper === 'SUSPENDED'
        ? 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300'
        : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300';

  const registeredDate = driver.userCreatedAt
    ? new Date(driver.userCreatedAt).toLocaleString(isAr ? 'ar-YE' : 'en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '-';

  return (
    <div
      className="fixed inset-0 z-40 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={t('ملف المندوب والوثائق المرفوعة', 'Driver Applicant Profile & Documents')}
    >
      <div
        className="w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#171B21] border border-stone-200 dark:border-[#2A313C] shadow-2xl p-5 sm:p-6 space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-stone-200 dark:border-[#2A313C] pb-4">
          <div className="space-y-1 min-w-0">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded bg-[#D4AF37]/15 text-[#9A7410] dark:text-[#E6C65A] text-[11px] font-bold">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{t('فحص هوية المندوب ووثائقه قبل الاعتماد', 'Driver Identity & KYC Verification')}</span>
            </div>
            <h2 className="text-lg sm:text-xl font-bold text-[#101216] dark:text-stone-100 flex flex-wrap items-center gap-2">
              <span>{driver.fullName}</span>
              <span className="text-xs font-mono text-stone-500">#{driver.id}</span>
              <span className={`px-2 py-0.5 rounded text-[11px] font-bold ${statusBadgeCls}`}>{statusUpper}</span>
            </h2>
            <p className="text-xs text-stone-500 dark:text-stone-400">
              {t('تاريخ تسجيل الحساب:', 'Registered:')} {registeredDate}
              {driver.userId ? ` · ${t('رقم الحساب:', 'User ID:')} #${driver.userId}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('إغلاق نافذة المندوب', 'Close driver verification dialog')}
            className="p-2 rounded-lg border border-stone-200 dark:border-[#2A313C] hover:bg-stone-100 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Real Account Info */}
        <div className="p-4 rounded-xl border border-stone-200 dark:border-[#2A313C] bg-stone-50/70 dark:bg-[#101216] space-y-2.5 text-xs">
          <div className="font-bold text-stone-700 dark:text-stone-200 flex items-center gap-1.5">
            <UserCheck className="w-4 h-4 text-[#C59B27]" />
            <span>{t('بيانات الحساب الحقيقي لمقدّم الطلب', 'Verified Applicant Account Details')}</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-stone-700 dark:text-stone-300">
            <div>
              <div className="text-stone-400">{t('الاسم الكامل', 'Full Name')}</div>
              <div className="font-bold mt-0.5">{driver.fullName || '-'}</div>
            </div>
            <div>
              <div className="text-stone-400 flex items-center gap-1">
                <Phone className="w-3 h-3" />
                <span>{t('رقم الجوال', 'Phone')}</span>
              </div>
              <div dir="ltr" className={`font-mono font-bold mt-0.5 ${isAr ? 'text-right' : 'text-left'}`}>
                {driver.phone || t('غير مدخل', 'Not provided')}
              </div>
            </div>
            <div>
              <div className="text-stone-400">{t('البريد الإلكتروني', 'Email')}</div>
              <div dir="ltr" className={`font-mono font-bold text-[11px] mt-0.5 break-all ${isAr ? 'text-right' : 'text-left'}`}>
                {driver.email || '-'}
              </div>
            </div>
            <div>
              <div className="text-stone-400">{t('رقم الهوية الوطنية', 'National ID')}</div>
              <div className="font-mono font-bold mt-0.5">
                {driver.nationalId || t('غير مدخل', 'Not provided')}
              </div>
            </div>
            <div>
              <div className="text-stone-400">{t('نوع المركبة واللوحة', 'Vehicle & Plate')}</div>
              <div className="font-bold mt-0.5">
                {driver.vehicleType} {driver.plateNumber ? `(${driver.plateNumber})` : `— ${t('بدون لوحة', 'No plate')}`}
              </div>
            </div>
            <div>
              <div className="text-stone-400 flex items-center gap-1">
                <MapPin className="w-3 h-3" />
                <span>{t('المنطقة / حالة الحساب', 'Zone / Account')}</span>
              </div>
              <div className="font-bold mt-0.5">
                {driver.zoneCity || driver.zoneNameAr || t('غير محددة', 'Unassigned')} ·{' '}
                <span className={driver.userIsActive === false ? 'text-red-600' : 'text-emerald-700 dark:text-emerald-400'}>
                  {driver.userIsActive === false ? t('موقوف', 'Suspended') : t('نشط', 'Active')}
                </span>
              </div>
            </div>
          </div>
          <div className="pt-2 border-t border-stone-200/80 dark:border-[#2A313C] flex flex-wrap items-center gap-3 text-[11px] text-stone-500">
            <span className="font-mono">
              {driver.currentLat !== null && driver.currentLng !== null
                ? `GPS: ${driver.currentLat.toFixed(5)}, ${driver.currentLng.toFixed(5)}`
                : t('لم تُرسل إحداثيات GPS بعد', 'No GPS recorded yet')}
            </span>
            <span>·</span>
            <span>{t(`التوصيلات المكتملة: ${driver.totalDeliveries}`, `Deliveries: ${driver.totalDeliveries}`)}</span>
            <span>·</span>
            <span>{driver.wsConnected ? t('متصل الآن بالتطبيق', 'Connected live') : t('غير متصل لحظياً', 'Offline')}</span>
          </div>
        </div>

        {/* Documents Checklist & Preview */}
        <div className="space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-bold text-stone-800 dark:text-stone-100 flex items-center gap-1.5">
              <FileCheck2 className="w-4 h-4 text-[#C59B27]" />
              <span>
                {t(
                  `الوثائق المرفوعة (${docs.length}) — مكتمل ${uploadedStandardCount} من 4`,
                  `Uploaded KYC Documents (${docs.length}) — ${uploadedStandardCount} of 4 standard`,
                )}
              </span>
            </div>
            <span
              className={`px-2.5 py-0.5 rounded font-bold ${
                docs.length === 0
                  ? 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200'
                  : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
              }`}
            >
              {docs.length === 0
                ? t('لم يرفع أي وثائق بعد', 'No documents uploaded yet')
                : t('جاهزة للعرض والقراءة قبل الاعتماد', 'Ready to view & read')}
            </span>
          </div>

          {docs.length === 0 && (
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 leading-relaxed">
              {t(
                'تنبيه: هذا المندوب لم يقم برفع أي وثيقة بعد (هوية، صورة شخصية، رخصة قيادة، أو استمارة مركبة). يمكنك الضغط على «طلب استكمال وثائق» لإشعاره داخل التطبيق برفعها قبل الاعتماد.',
                'Notice: This driver has not uploaded any documents yet. Use "Request Info" to notify them in the driver app to upload required KYC documents before approval.',
              )}
            </div>
          )}

          <div className="space-y-2">
            {checklist.map((entry) => (
              <div
                key={entry.code}
                className={`p-3 rounded-xl border ${
                  entry.uploaded
                    ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/15'
                    : 'border-stone-200 dark:border-[#2A313C] bg-stone-50 dark:bg-[#101216]'
                } space-y-2`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-stone-800 dark:text-stone-100">
                      {isAr ? entry.labelAr : entry.labelEn}
                    </span>
                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-stone-200/80 dark:bg-stone-800 text-stone-600 dark:text-stone-300">
                      {entry.code}
                    </span>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded font-bold text-[11px] ${
                      entry.uploaded
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300'
                        : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                    }`}
                  >
                    {entry.uploaded ? t('تم الرفع', 'Uploaded') : t('غير مرفوعة بعد', 'Missing')}
                  </span>
                </div>

                {entry.docs.length > 0 && (
                  <div className="space-y-1.5">
                    {entry.docs.map((doc) => (
                      <div
                        key={doc.id}
                        className="p-2.5 rounded-lg bg-white dark:bg-[#171B21] border border-stone-200 dark:border-[#2A313C] flex flex-wrap items-center justify-between gap-2"
                      >
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-bold">#{doc.id}</span>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                doc.status === 'APPROVED'
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                                  : doc.status === 'REJECTED'
                                    ? 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300'
                                    : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                              }`}
                            >
                              {doc.status}
                            </span>
                            {doc.createdAt && (
                              <span className="text-[11px] text-stone-400">
                                {new Date(doc.createdAt).toLocaleString(isAr ? 'ar-YE' : 'en-US')}
                              </span>
                            )}
                          </div>
                          {doc.reviewNote && (
                            <div className="text-[11px] text-amber-700 dark:text-amber-300">
                              {t('ملاحظة المراجع:', 'Note:')} {doc.reviewNote}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          data-testid={`driver-preview-doc-${doc.id}`}
                          onClick={() => onOpenDocument(doc)}
                          className="px-3.5 py-1.5 rounded-lg bg-[#101216] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] font-bold cursor-pointer hover:opacity-90"
                        >
                          {t('عرض وقراءة الوثيقة', 'View & Read Document')}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Review Controls */}
        <div className="pt-3 border-t border-stone-200 dark:border-[#2A313C] space-y-3 text-xs">
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t('سبب الرفض أو ملاحظة للمندوب (اختياري)', 'Reason / note for driver (optional)')}
            aria-label={t('سبب الرفض أو ملاحظة للمندوب', 'Note or reason for driver')}
            className="w-full px-3 py-2 rounded-lg border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216]"
          />
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void onVerify(driver.id, 'REJECTED', note.trim())}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-300 text-red-700 dark:text-red-400 font-semibold hover:bg-red-50 dark:hover:bg-red-900/20 cursor-pointer disabled:opacity-50"
            >
              <XCircle className="w-4 h-4" />
              <span>{t('رفض', 'Reject')}</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void onVerify(driver.id, 'SUSPENDED', note.trim())}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-stone-600 text-white font-semibold hover:bg-stone-700 cursor-pointer disabled:opacity-50"
            >
              <Ban className="w-4 h-4" />
              <span>{t('تعليق', 'Suspend')}</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void onVerify(driver.id, 'NEEDS_MORE_INFO', note.trim())}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-600 text-white font-semibold hover:bg-amber-700 cursor-pointer disabled:opacity-50"
            >
              <FileWarning className="w-4 h-4" />
              <span>{t('طلب استكمال وثائق', 'Request Info')}</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void onVerify(driver.id, 'APPROVED', note.trim())}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-emerald-700 text-white font-bold hover:bg-emerald-800 cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{t('اعتماد المندوب وتفعيله', 'Approve Driver')}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
