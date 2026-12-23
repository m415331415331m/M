import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, FileCheck2, FileWarning, X, XCircle } from 'lucide-react';
import { classifyDocumentPreview } from '../core/verificationWorkflow';
import { getInMemoryToken } from '../lib/apiClient';

export interface PreviewableDocumentItem {
  id: number;
  entityType: string;
  entityId: number;
  docType: string;
  fileUrl: string;
  status: string;
  reviewNote?: string | null;
  createdAt?: string | null;
  ownerName?: string;
  ownerEmail?: string;
  ownerPhone?: string;
  entityNameAr?: string;
  entityNameEn?: string;
  crNumber?: string;
  mimeType?: string | null;
}

interface DocumentPreviewModalProps {
  doc: PreviewableDocumentItem | null;
  isAr: boolean;
  onClose: () => void;
  busy?: boolean;
  onReview?: (docId: number, status: 'APPROVED' | 'NEEDS_INFO' | 'REJECTED', note: string) => Promise<void> | void;
}

export function DocumentPreviewModal({ doc, isAr, onClose, busy = false, onReview }: DocumentPreviewModalProps) {
  const [note, setNote] = useState('');
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setNote(doc?.reviewNote || '');
    setImgFailed(false);
  }, [doc]);

  useEffect(() => {
    if (!doc) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [doc, onClose]);

  if (!doc) return null;

  const t = (ar: string, en: string) => (isAr ? ar : en);
  const token = getInMemoryToken();
  const contentUrl = `/api/documents/${doc.id}/content${token ? `?token=${encodeURIComponent(token)}` : ''}`;
  const kind = classifyDocumentPreview(doc.fileUrl, doc.mimeType);
  const showAsImage = kind === 'image' && !imgFailed;

  const entityLabel =
    isAr
      ? doc.entityNameAr || `${doc.entityType} #${doc.entityId}`
      : doc.entityNameEn || `${doc.entityType} #${doc.entityId}`;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={t('معاينة المستند', 'Document Preview')}
    >
      <div
        className="w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#171B21] border border-stone-200 dark:border-[#2A313C] shadow-2xl p-5 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-stone-200 dark:border-[#2A313C] pb-3">
          <div className="space-y-1 min-w-0">
            <h2 className="text-base sm:text-lg font-bold flex items-center gap-2 text-[#101216] dark:text-stone-100">
              <FileCheck2 className="w-5 h-5 text-[#C59B27] shrink-0" />
              <span className="truncate">
                {doc.docType} — {entityLabel}
              </span>
            </h2>
            <div className="text-xs text-stone-500 dark:text-stone-400 flex flex-wrap gap-x-3 gap-y-1">
              <span>#{doc.id}</span>
              {doc.crNumber && <span className="font-mono">{t('السجل / الهوية:', 'CR / ID:')} {doc.crNumber}</span>}
              {doc.ownerName && <span>{doc.ownerName}</span>}
              {doc.ownerEmail && <span dir="ltr">{doc.ownerEmail}</span>}
              <span
                className={`px-2 py-0.5 rounded font-bold ${
                  doc.status === 'APPROVED'
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                    : doc.status === 'REJECTED'
                      ? 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300'
                      : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                }`}
              >
                {doc.status}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <a
              href={contentUrl}
              download={`wesal-doc-${doc.id}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-300 dark:border-[#2A313C] text-xs font-semibold hover:bg-stone-50 dark:hover:bg-white/5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{t('تنزيل', 'Download')}</span>
            </a>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('إغلاق المعاينة', 'Close preview')}
              className="p-2 rounded-lg border border-stone-200 dark:border-[#2A313C] hover:bg-stone-100 dark:hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-stone-200 dark:border-[#2A313C] bg-stone-50 dark:bg-[#101216] overflow-hidden min-h-[340px] flex items-center justify-center">
          {showAsImage ? (
            <img
              src={contentUrl}
              alt={`${doc.docType} #${doc.id}`}
              onError={() => setImgFailed(true)}
              className="max-h-[55vh] w-auto object-contain mx-auto"
            />
          ) : (
            <iframe
              title={`doc-${doc.id}`}
              src={contentUrl}
              className="w-full h-[55vh] border-0 bg-white"
            />
          )}
        </div>

        {doc.reviewNote && (
          <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
            <strong>{t('ملاحظة المراجع:', 'Reviewer Note:')}</strong> {doc.reviewNote}
          </div>
        )}

        {onReview && (
          <div className="pt-2 border-t border-stone-200 dark:border-[#2A313C] space-y-3">
            <label className="block text-xs space-y-1">
              <span className="font-semibold text-stone-700 dark:text-stone-300">
                {t('ملاحظة المراجعة أو سبب القرار (اختياري)', 'Reviewer Note / Decision Reason (optional)')}
              </span>
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t('مثال: السجل التجاري مطابق وساري المفعول', 'e.g. Valid Commercial Registry verified')}
                className="w-full px-3 py-2 rounded-lg border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] text-xs"
              />
            </label>
            <div className="flex flex-wrap items-center justify-end gap-2 text-xs">
              <button
                type="button"
                disabled={busy}
                onClick={() => void onReview(doc.id, 'REJECTED', note)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-red-300 text-red-700 dark:text-red-400 font-semibold hover:bg-red-50 dark:hover:bg-red-900/20 cursor-pointer disabled:opacity-50"
              >
                <XCircle className="w-4 h-4" />
                <span>{t('رفض المستند', 'Reject')}</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void onReview(doc.id, 'NEEDS_INFO', note)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-600 text-white font-semibold hover:bg-amber-700 cursor-pointer disabled:opacity-50"
              >
                <FileWarning className="w-4 h-4" />
                <span>{t('طلب استكمال', 'Needs Info')}</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void onReview(doc.id, 'APPROVED', note)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-700 text-white font-bold hover:bg-emerald-800 cursor-pointer disabled:opacity-50"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{t('اعتماد المستند وتفعيل الحساب', 'Approve & Activate')}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
