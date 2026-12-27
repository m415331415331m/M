import React, { useEffect, useState } from 'react';
import { Building2, CheckCircle2, FileCheck2, MapPin, Package, Phone, Store, X, XCircle } from 'lucide-react';
import type { PreviewableDocumentItem } from './DocumentPreviewModal';
import { apiRequest } from '../lib/apiClient';
import { getMerchantMenuHealth } from '../core/catalogMedia';

export interface AdminMerchantDetail {
  id: number;
  nameAr: string;
  nameEn: string;
  businessNameAr?: string;
  businessNameEn?: string;
  verificationStatus: string;
  crNumber: string;
  commissionRateBps: number;
  type?: string;
  isOpen?: boolean;
  ownerUserId?: number | null;
  ownerName?: string;
  ownerEmail?: string;
  ownerPhone?: string;
  productsCount?: number;
  stores?: Array<{
    id: number;
    nameAr: string;
    nameEn: string;
    slug: string;
    type: string;
    city: string;
    district?: string;
    addressText: string;
    isOpen: boolean;
    isTemporarilyClosed?: boolean;
  }>;
  documents?: PreviewableDocumentItem[];
}

interface CommercialRegistryModalProps {
  merchant: AdminMerchantDetail | null;
  isAr: boolean;
  busy?: boolean;
  onClose: () => void;
  onOpenDocument: (doc: PreviewableDocumentItem) => void;
  onVerify: (merchantId: number, status: 'APPROVED' | 'REJECTED', note: string) => Promise<void> | void;
}

export function CommercialRegistryModal({
  merchant,
  isAr,
  busy = false,
  onClose,
  onOpenDocument,
  onVerify,
}: CommercialRegistryModalProps) {
  const [note, setNote] = useState('');
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState('');
  const [catalogProducts, setCatalogProducts] = useState<Array<{
    id: number;
    nameAr: string;
    nameEn: string;
    price: string;
    stockQty: number;
    isAvailable: boolean;
    imageUrl?: string;
  }>>([]);
  const [selectedBranchId, setSelectedBranchId] = useState<number | null>(null);

  useEffect(() => {
    setNote('');
    const firstId = merchant?.stores?.[0]?.id ?? null;
    setSelectedBranchId(firstId);
    setCatalogProducts([]);
    setCatalogError('');
  }, [merchant]);

  useEffect(() => {
    if (!merchant || !selectedBranchId) {
      setCatalogProducts([]);
      return;
    }
    let active = true;
    setCatalogLoading(true);
    setCatalogError('');
    apiRequest<{
      products: Array<{
        id: number;
        nameAr: string;
        nameEn: string;
        price: string;
        stockQty: number;
        isAvailable: boolean;
        imageUrl?: string;
      }>;
    }>(`/api/admin/stores/${selectedBranchId}/catalog`)
      .then((res) => {
        if (!active) return;
        setCatalogProducts(res.products ?? []);
      })
      .catch((err) => {
        if (!active) return;
        setCatalogError((err as Error).message);
      })
      .finally(() => {
        if (active) setCatalogLoading(false);
      });
    return () => {
      active = false;
    };
  }, [merchant, selectedBranchId]);

  useEffect(() => {
    if (!merchant) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [merchant, onClose]);

  if (!merchant) return null;

  const t = (ar: string, en: string) => (isAr ? ar : en);
  const docs = merchant.documents ?? [];
  const storeBranches = merchant.stores ?? [];

  return (
    <div
      className="fixed inset-0 z-40 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={t('عرض السجل التجاري وملف المطعم', 'Commercial Registry & Store Profile')}
    >
      <div
        className="w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#171B21] border border-stone-200 dark:border-[#2A313C] shadow-2xl p-5 sm:p-6 space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-stone-200 dark:border-[#2A313C] pb-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded bg-[#D4AF37]/15 text-[#9A7410] dark:text-[#E6C65A] text-[11px] font-bold">
              <Building2 className="w-3.5 h-3.5" />
              <span>{t('شهادة بيانات السجل التجاري والاعتماد', 'Commercial Registry & Merchant Verification')}</span>
            </div>
            <h2 className="text-lg sm:text-xl font-bold text-[#101216] dark:text-stone-100">
              {isAr ? merchant.nameAr : merchant.nameEn}
              <span className="mx-2 text-xs font-mono text-stone-500">#{merchant.id}</span>
            </h2>
            <p className="text-xs text-stone-500 dark:text-stone-400">
              {isAr ? merchant.businessNameEn || merchant.nameEn : merchant.businessNameAr || merchant.nameAr}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('إغلاق نافذة السجل التجاري', 'Close Commercial Registry dialog')}
            className="p-2 rounded-lg border border-stone-200 dark:border-[#2A313C] hover:bg-stone-100 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* CR & Contact Summary Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          <div className="p-3.5 rounded-xl bg-stone-50 dark:bg-[#101216] border border-stone-200 dark:border-[#2A313C]">
            <div className="text-stone-500 dark:text-stone-400">{t('رقم السجل التجاري (CR)', 'Commercial Registry #')}</div>
            <div className="mt-1 font-mono font-bold text-sm text-[#101216] dark:text-stone-100">
              {merchant.crNumber || t('غير مدخل', 'Not provided')}
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-stone-50 dark:bg-[#101216] border border-stone-200 dark:border-[#2A313C]">
            <div className="text-stone-500 dark:text-stone-400">{t('حالة الاعتماد الحالية', 'Verification Status')}</div>
            <div className="mt-1 font-bold text-sm">{merchant.verificationStatus}</div>
          </div>
          <div className="p-3.5 rounded-xl bg-stone-50 dark:bg-[#101216] border border-stone-200 dark:border-[#2A313C]">
            <div className="text-stone-500 dark:text-stone-400">{t('نسبة العمولة / المنتجات', 'Commission / Products')}</div>
            <div className="mt-1 font-mono font-bold text-sm flex items-center gap-2">
              <span>{(merchant.commissionRateBps / 100).toFixed(1)}%</span>
              <span className="text-stone-400">·</span>
              <span className="inline-flex items-center gap-1">
                <Package className="w-3.5 h-3.5 text-[#C59B27]" />
                {merchant.productsCount ?? 0} {t('منتج', 'items')}
              </span>
            </div>
          </div>
        </div>

        {/* Owner Info */}
        <div className="p-4 rounded-xl border border-stone-200 dark:border-[#2A313C] space-y-2 text-xs">
          <div className="font-bold text-stone-700 dark:text-stone-200 flex items-center gap-1.5">
            <Phone className="w-3.5 h-3.5 text-[#C59B27]" />
            <span>{t('بيانات المالك والتواصل', 'Owner & Contact Details')}</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-stone-600 dark:text-stone-300">
            <div>
              <span className="text-stone-400">{t('المسؤول:', 'Owner:')} </span>
              <strong>{merchant.ownerName || '-'}</strong>
            </div>
            <div>
              <span className="text-stone-400">{t('الهاتف:', 'Phone:')} </span>
              <strong dir="ltr">{merchant.ownerPhone || '-'}</strong>
            </div>
            <div>
              <span className="text-stone-400">{t('البريد:', 'Email:')} </span>
              <strong dir="ltr">{merchant.ownerEmail || '-'}</strong>
            </div>
          </div>
        </div>

        {/* Linked Stores / Branches */}
        <div className="space-y-2 text-xs">
          <div className="font-bold text-stone-700 dark:text-stone-200 flex items-center gap-1.5">
            <Store className="w-3.5 h-3.5 text-[#C59B27]" />
            <span>{t(`الفروع والمتاجر المرتبطة (${storeBranches.length})`, `Linked Branches (${storeBranches.length})`)}</span>
          </div>
          {storeBranches.length === 0 ? (
            <div className="p-3 rounded-lg bg-stone-50 dark:bg-[#101216] border border-stone-200 dark:border-[#2A313C] text-stone-500">
              {t('لم يتم إنشاء فرع لهذا التاجر بعد.', 'No store branch created yet.')}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {storeBranches.map((st) => (
                <button
                  type="button"
                  key={st.id}
                  onClick={() => setSelectedBranchId(st.id)}
                  className={`text-start p-3 rounded-lg bg-stone-50 dark:bg-[#101216] border space-y-1 cursor-pointer ${
                    selectedBranchId === st.id
                      ? 'border-[#D4AF37]'
                      : 'border-stone-200 dark:border-[#2A313C]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <strong className="truncate">{isAr ? st.nameAr : st.nameEn} #{st.id}</strong>
                    <span className="px-2 py-0.5 rounded bg-stone-200 dark:bg-stone-800 text-[10px] font-mono">
                      {st.type}
                    </span>
                  </div>
                  <div className="text-stone-500 dark:text-stone-400 flex items-center gap-1">
                    <MapPin className="w-3 h-3 shrink-0" />
                    <span className="truncate">{st.city}{st.district ? ` · ${st.district}` : ''} — {st.addressText}</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Live Store Menu / Products Inspection */}
        {storeBranches.length > 0 && (() => {
          const health = getMerchantMenuHealth(catalogProducts.length);
          return (
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="font-bold text-stone-700 dark:text-stone-200 flex items-center gap-1.5">
                  <Package className="w-3.5 h-3.5 text-[#C59B27]" />
                  <span>{t('فحص قائمة الوجبات والمنتجات (مباشر من قاعدة البيانات)', 'Live Store Menu & Products (from DB)')}</span>
                </div>
                {!catalogLoading && (
                  <span
                    className={`px-2 py-0.5 rounded font-bold text-[11px] ${
                      health.status === 'EMPTY'
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                        : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                    }`}
                  >
                    {isAr ? health.labelAr : health.labelEn}
                  </span>
                )}
              </div>
              {catalogLoading ? (
                <div className="p-3 rounded-lg bg-stone-50 dark:bg-[#101216] border border-stone-200 dark:border-[#2A313C] text-stone-500">
                  {t('جاري قراءة القائمة من قاعدة البيانات...', 'Loading live menu from database...')}
                </div>
              ) : catalogError ? (
                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300">
                  {catalogError}
                </div>
              ) : catalogProducts.length === 0 ? (
                <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200">
                  {t(
                    'تحذير: هذا المتجر لا يحتوي على أي وجبات أو منتجات مضافة بعد — في حال اعتماده سيظهر للعملاء بقائمة فارغة.',
                    'Warning: This store has 0 menu items yet — approving it will show an empty menu to customers.',
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto">
                  {catalogProducts.map((prod) => (
                    <div
                      key={prod.id}
                      className="p-2.5 rounded-lg bg-stone-50 dark:bg-[#101216] border border-stone-200 dark:border-[#2A313C] flex items-center gap-2.5"
                    >
                      {prod.imageUrl ? (
                        <img src={prod.imageUrl} alt={prod.nameAr} className="w-10 h-10 rounded object-cover border border-stone-200 dark:border-[#2A313C] shrink-0" />
                      ) : (
                        <div className="w-10 h-10 rounded bg-stone-200 dark:bg-stone-800 shrink-0 flex items-center justify-center">
                          <Package className="w-4 h-4 text-stone-400" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="font-bold truncate">{isAr ? prod.nameAr : prod.nameEn}</div>
                        <div className="text-[11px] font-mono text-stone-500 dark:text-stone-400">
                          {prod.price} · #{prod.id} · {t('المخزون:', 'Qty:')} {prod.stockQty} ·{' '}
                          <span className={prod.isAvailable ? 'text-emerald-600 font-bold' : 'text-red-500 font-bold'}>
                            {prod.isAvailable ? t('متاح', 'Available') : t('معطل', 'Off')}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })()}

        {/* Attached KYC Documents */}
        <div className="space-y-2 text-xs">
          <div className="font-bold text-stone-700 dark:text-stone-200 flex items-center gap-1.5">
            <FileCheck2 className="w-3.5 h-3.5 text-[#C59B27]" />
            <span>{t(`المستندات المرفقة (${docs.length})`, `Attached KYC Documents (${docs.length})`)}</span>
          </div>
          {docs.length === 0 ? (
            <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200">
              {t('لا توجد مستندات مرفوعة لهذا المتجر حالياً — يمكنك التحقق من السجل التجاري أعلاه أو طلب رفعها من التاجر.', 'No KYC documents uploaded yet — you may verify CR above or request upload.')}
            </div>
          ) : (
            <div className="space-y-2">
              {docs.map((doc) => (
                <div
                  key={doc.id}
                  className="p-3 rounded-lg bg-stone-50 dark:bg-[#101216] border border-stone-200 dark:border-[#2A313C] flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="font-bold">{doc.docType}</div>
                    <div className="text-[11px] text-stone-500">
                      #{doc.id} · <strong>{doc.status}</strong>
                      {doc.reviewNote ? ` — ${doc.reviewNote}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenDocument(doc)}
                    className="px-3 py-1.5 rounded-lg bg-[#0D0E11] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] font-bold cursor-pointer"
                  >
                    {t('فتح المستند', 'Open Document')}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Review Decision Controls */}
        <div className="pt-3 border-t border-stone-200 dark:border-[#2A313C] space-y-3 text-xs">
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t('ملاحظة إدارية (تظهر للتاجر في الإشعار، اختياري)', 'Admin verification note (optional)')}
            className="w-full px-3 py-2 rounded-lg border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216]"
          />
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void onVerify(merchant.id, 'REJECTED', note)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-red-300 text-red-700 dark:text-red-400 font-semibold hover:bg-red-50 dark:hover:bg-red-900/20 cursor-pointer disabled:opacity-50"
            >
              <XCircle className="w-4 h-4" />
              <span>{t('رفض الطلب', 'Reject Application')}</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void onVerify(merchant.id, 'APPROVED', note)}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-emerald-700 text-white font-bold hover:bg-emerald-800 cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{t('اعتماد وتفعيل فوري في الموقع والتطبيقات', 'Approve & Activate Everywhere Now')}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
