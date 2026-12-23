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
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseMobile();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen, onCloseMobile]);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
    const deltaX = endX - touchStartX.current;
    touchStartX.current = null;
    if (isAr ? deltaX > 48 : deltaX < -48) {
      onCloseMobile();
    }
  };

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
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
        >
          <div
            role="presentation"
            onClick={onCloseMobile}
            className="fixed inset-0 bg-[#0B0D12]/52 dark:bg-[#05070A]/68 backdrop-blur-[2px] transition-opacity"
          />
          <aside
            aria-label={isAr ? 'القائمة الجانبية' : 'Sidebar Navigation'}
            className={`relative z-10 w-[268px] max-w-[78vw] h-full overflow-y-auto shadow-2xl transition-transform duration-200 rounded-e-2xl border-e border-stone-200/80 dark:border-[#2A313C] ${asideClassName}`}
          >
            <div className="flex justify-end mb-2">
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label={isAr ? 'إغلاق القائمة' : 'Close menu'}
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-stone-200 cursor-pointer"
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
  const startX = useRef<number | null>(null);
  return {
    onTouchStart: (e: React.TouchEvent) => {
      startX.current = e.touches[0]?.clientX ?? null;
    },
    onTouchEnd: (e: React.TouchEvent) => {
      if (startX.current === null || typeof window === 'undefined') return;
      const endX = e.changedTouches[0]?.clientX ?? startX.current;
      const deltaX = endX - startX.current;
      const w = window.innerWidth;
      const fromAnchorEdge = isAr ? startX.current >= w - 42 : startX.current <= 42;
      const swipedInward = isAr ? deltaX < -48 : deltaX > 48;
      startX.current = null;
      if (fromAnchorEdge && swipedInward) {
        onOpen();
      }
    },
  };
}
