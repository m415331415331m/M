import React, { useEffect, useRef, useState } from 'react';
import { Menu, X } from 'lucide-react';
import type { DesktopTheme } from '../types';

interface DesktopDrawerLayoutProps {
  isAr: boolean;
  theme: DesktopTheme;
  sidebarContent: React.ReactNode;
  topRightActions?: React.ReactNode;
  topSubtitle?: string;
  children: React.ReactNode;
}

export function DesktopDrawerLayout({
  isAr,
  theme,
  sidebarContent,
  topRightActions,
  topSubtitle,
  children,
}: DesktopDrawerLayoutProps) {
  const [desktopCollapsed, setDesktopCollapsed] = useState(false);
  const [compactViewport, setCompactViewport] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 980 : false,
  );
  const [mobileOpen, setMobileOpen] = useState(false);
  const touchStartX = useRef<number | null>(null);
  const drawerStartX = useRef<number | null>(null);

  useEffect(() => {
    const onResize = () => setCompactViewport(window.innerWidth < 980);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileOpen]);

  const onMainTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };
  const onMainTouchEnd = (e: React.TouchEvent) => {
    if (!compactViewport || touchStartX.current === null) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
    const deltaX = endX - touchStartX.current;
    const w = window.innerWidth;
    const fromEdge = isAr ? touchStartX.current >= w - 44 : touchStartX.current <= 44;
    const inward = isAr ? deltaX < -48 : deltaX > 48;
    touchStartX.current = null;
    if (fromEdge && inward) setMobileOpen(true);
  };

  return (
    <div style={{ flex: 1, display: 'flex', minHeight: 0, position: 'relative' }}>
      {!compactViewport && !desktopCollapsed && (
        <aside
          style={{
            width: 256,
            borderInlineEnd: `1px solid ${theme.border}`,
            padding: 16,
            display: 'grid',
            gap: 8,
            alignContent: 'start',
            background: theme.surface,
            overflowY: 'auto',
          }}
        >
          {sidebarContent}
        </aside>
      )}

      {compactViewport && mobileOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 60,
            display: 'flex',
            justifyContent: 'flex-start',
          }}
          dir={isAr ? 'rtl' : 'ltr'}
          onTouchStart={(e) => {
            drawerStartX.current = e.touches[0]?.clientX ?? null;
          }}
          onTouchEnd={(e) => {
            if (drawerStartX.current === null) return;
            const endX = e.changedTouches[0]?.clientX ?? drawerStartX.current;
            const deltaX = endX - drawerStartX.current;
            drawerStartX.current = null;
            if (isAr ? deltaX > 48 : deltaX < -48) setMobileOpen(false);
          }}
        >
          <div
            role="presentation"
            onClick={() => setMobileOpen(false)}
            style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)' }}
          />
          <aside
            style={{
              position: 'relative',
              zIndex: 61,
              width: 270,
              maxWidth: '85vw',
              height: '100%',
              background: theme.surface,
              borderInlineEnd: `1px solid ${theme.border}`,
              padding: 16,
              display: 'grid',
              gap: 8,
              alignContent: 'start',
              overflowY: 'auto',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                aria-label={isAr ? 'إغلاق القائمة' : 'Close menu'}
                onClick={() => setMobileOpen(false)}
                style={{
                  padding: 6,
                  borderRadius: 6,
                  background: theme.surfaceAlt,
                  color: theme.text,
                  border: `1px solid ${theme.border}`,
                  cursor: 'pointer',
                }}
              >
                <X size={14} />
              </button>
            </div>
            <div onClick={() => setMobileOpen(false)} style={{ display: 'grid', gap: 8 }}>
              {sidebarContent}
            </div>
          </aside>
        </div>
      )}

      <main
        onTouchStart={onMainTouchStart}
        onTouchEnd={onMainTouchEnd}
        style={{ flex: 1, padding: 24, overflowY: 'auto', display: 'grid', gap: 16, alignContent: 'start' }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button
              type="button"
              onClick={() => (compactViewport ? setMobileOpen(true) : setDesktopCollapsed((v) => !v))}
              style={{
                padding: '6px 10px',
                background: theme.surfaceAlt,
                color: theme.accent,
                border: `1px solid ${theme.border}`,
                borderRadius: 6,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                fontSize: 12,
              }}
            >
              <Menu size={14} />
              <span>
                {compactViewport
                  ? isAr
                    ? 'القائمة'
                    : 'Menu'
                  : desktopCollapsed
                    ? isAr
                      ? 'إظهار القائمة'
                      : 'Show Menu'
                    : isAr
                      ? 'طي القائمة'
                      : 'Collapse'}
              </span>
            </button>
            {topSubtitle && <div style={{ fontSize: 12, color: theme.textMuted }}>{topSubtitle}</div>}
          </div>
          {topRightActions}
        </div>
        {children}
      </main>
    </div>
  );
}
