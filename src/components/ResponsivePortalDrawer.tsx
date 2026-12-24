import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

interface ResponsivePortalDrawerProps {
  isAr: boolean;
  mobileOpen: boolean;
  desktopCollapsed: boolean;
  onCloseMobile: () => void;
  children: React.ReactNode;
  asideClassName?: string;
}

export function ResponsivePortalDrawer({
  isAr,
  mobileOpen,
  desktopCollapsed,
  onCloseMobile,
  children,
  asideClassName = 'bg-[#101216] text-[#F8FAFC] p-5 flex flex-col justify-between border-e border-[#2A313C]',
}: ResponsivePortalDrawerProps) {
  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseMobile();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileOpen, onCloseMobile]);

  return (
    <>
      {!desktopCollapsed && (
        <aside className={`hidden lg:flex lg:w-64 shrink-0 ${asideClassName}`}>
          {children}
        </aside>
      )}

      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex"
          dir={isAr ? 'rtl' : 'ltr'}
          role="dialog"
          aria-modal="true"
        >
          <div
            role="presentation"
            data-testid="portal-drawer-backdrop"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                onCloseMobile();
              }
            }}
            className="fixed inset-0 bg-[#0B0D12]/55 dark:bg-[#05070A]/70 backdrop-blur-[2px] transition-opacity"
          />
          <aside
            aria-label={isAr ? 'القائمة الجانبية' : 'Sidebar Navigation'}
            data-testid="portal-drawer-panel"
            onClick={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            onTouchEnd={(e) => e.stopPropagation()}
            className={`relative z-10 w-[276px] max-w-[82vw] h-full overflow-y-auto overscroll-contain touch-pan-y shadow-2xl transition-transform duration-200 rounded-e-2xl border-e border-stone-200/80 dark:border-[#2A313C] ${asideClassName}`}
          >
            <div className="flex justify-end mb-2">
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label={isAr ? 'إغلاق القائمة' : 'Close menu'}
                className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-stone-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {children}
          </aside>
        </div>
      )}
    </>
  );
}

export function useEdgeSwipeToOpen(isAr: boolean, onOpen: () => void) {
  const startPoint = useRef<{ x: number; y: number } | null>(null);
  return {
    onTouchStart: (e: React.TouchEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && target.closest('input, textarea, select, [data-testid="live-leaflet-map"], .leaflet-container')) {
        startPoint.current = null;
        return;
      }
      const touch = e.touches[0];
      if (!touch) return;
      startPoint.current = { x: touch.clientX, y: touch.clientY };
    },
    onTouchEnd: (e: React.TouchEvent) => {
      if (!startPoint.current || typeof window === 'undefined') return;
      const touch = e.changedTouches[0];
      if (!touch) {
        startPoint.current = null;
        return;
      }
      const deltaX = touch.clientX - startPoint.current.x;
      const deltaY = touch.clientY - startPoint.current.y;
      const w = window.innerWidth;
      const fromAnchorEdge = isAr ? startPoint.current.x >= w - 32 : startPoint.current.x <= 32;
      const swipedInward = isAr ? deltaX < -68 : deltaX > 68;
      const mostlyHorizontal = Math.abs(deltaX) > Math.abs(deltaY) * 1.8;
      startPoint.current = null;
      if (fromAnchorEdge && swipedInward && mostlyHorizontal) {
        onOpen();
      }
    },
  };
}
