import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

export interface ToastItem {
  id: number;
  kind: 'success' | 'error' | 'info' | 'warning';
  message: string;
  durationMs?: number;
}

interface FloatingToastStackProps {
  toasts: ToastItem[];
  onDismiss: (id: number) => void;
  isAr?: boolean;
}

function ToastRow({ item, onDismiss, isAr }: { item: ToastItem; onDismiss: (id: number) => void; isAr: boolean }) {
  const [paused, setPaused] = useState(false);
  const duration = item.durationMs ?? (item.kind === 'error' ? 5200 : 4000);

  useEffect(() => {
    if (paused) return;
    const timer = window.setTimeout(() => onDismiss(item.id), duration);
    return () => window.clearTimeout(timer);
  }, [item.id, duration, paused, onDismiss]);

  const palette =
    item.kind === 'success'
      ? {
          wrap: 'bg-[#101216]/95 border-[#D4AF37]/65 text-[#FAF9F7]',
          bar: 'bg-[#D4AF37]',
          icon: <CheckCircle2 className="w-4 h-4 text-[#D4AF37] shrink-0" />,
        }
      : item.kind === 'error'
        ? {
            wrap: 'bg-[#241012]/95 border-red-500/60 text-red-100',
            bar: 'bg-red-400',
            icon: <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />,
          }
        : item.kind === 'warning'
          ? {
              wrap: 'bg-[#211907]/95 border-amber-400/60 text-amber-100',
              bar: 'bg-amber-400',
              icon: <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />,
            }
          : {
              wrap: 'bg-[#131926]/95 border-blue-400/50 text-blue-50',
              bar: 'bg-blue-400',
              icon: <Info className="w-4 h-4 text-blue-300 shrink-0" />,
            };

  return (
    <div
      role={item.kind === 'error' ? 'alert' : 'status'}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className={`wesal-toast-enter pointer-events-auto relative overflow-hidden rounded-xl border backdrop-blur-md shadow-2xl ${palette.wrap}`}
    >
      <div className="flex items-start justify-between gap-3 px-4 py-3 text-xs sm:text-[13px] font-medium leading-snug">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="mt-0.5">{palette.icon}</div>
          <span className="break-words">{item.message}</span>
        </div>
        <button
          type="button"
          onClick={() => onDismiss(item.id)}
          aria-label={isAr ? 'إغلاق التنبيه' : 'Dismiss alert'}
          className="p-0.5 rounded hover:bg-white/10 opacity-75 hover:opacity-100 cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="h-[2.5px] w-full bg-white/10">
        <div
          className={`h-full w-full wesal-toast-progress ${palette.bar}`}
          style={{
            animationDuration: `${duration}ms`,
            animationPlayState: paused ? 'paused' : 'running',
            transformOrigin: isAr ? 'right center' : 'left center',
          }}
        />
      </div>
    </div>
  );
}

export function FloatingToastStack({ toasts, onDismiss, isAr = true }: FloatingToastStackProps) {
  if (toasts.length === 0) return null;
  return (
    <div
      dir={isAr ? 'rtl' : 'ltr'}
      aria-live="polite"
      className="fixed top-[72px] inset-x-3 sm:inset-x-auto sm:end-5 sm:w-[360px] max-w-[calc(100vw-24px)] z-[60] space-y-2 pointer-events-none"
    >
      {toasts.slice(-4).map((item) => (
        <ToastRow key={item.id} item={item} onDismiss={onDismiss} isAr={isAr} />
      ))}
    </div>
  );
}
