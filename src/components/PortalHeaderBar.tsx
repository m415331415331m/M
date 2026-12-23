import React from 'react';
import { Bell, Globe, Menu, Moon, RefreshCw, Sun } from 'lucide-react';

interface PortalHeaderBarProps {
  isAr: boolean;
  portalBadge: string;
  sectionTitle: string;
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
  onOpenMobileMenu: () => void;
  onRefresh: () => void;
  refreshing: boolean;
  lastSyncedAt: Date | null;
  themeMode: 'light' | 'dark';
  onToggleTheme: () => void;
  onToggleLang?: () => void;
  unreadNotifications?: number;
  onOpenNotifications?: () => void;
  currency?: string;
  refreshTestId?: string;
}

export function PortalHeaderBar({
  isAr,
  portalBadge,
  sectionTitle,
  sidebarCollapsed,
  onToggleSidebar,
  onOpenMobileMenu,
  onRefresh,
  refreshing,
  lastSyncedAt,
  themeMode,
  onToggleTheme,
  onToggleLang,
  unreadNotifications = 0,
  onOpenNotifications,
  currency,
  refreshTestId = 'portal-refresh-btn',
}: PortalHeaderBarProps) {
  const t = (ar: string, en: string) => (isAr ? ar : en);

  return (
    <header className="sticky top-0 z-20 -mx-4 sm:-mx-6 lg:-mx-8 px-4 sm:px-6 lg:px-8 py-2.5 bg-white/95 dark:bg-[#101216]/95 backdrop-blur border-b border-[#E5E7EB] dark:border-[#2A313C] flex flex-wrap items-center justify-between gap-2.5 transition-colors">
      <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label={t('فتح القائمة', 'Open Menu')}
          className="lg:hidden inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#D4AF37]/60 bg-[#101216] text-[#D4AF37] text-xs font-semibold cursor-pointer active:scale-95 transition-transform shrink-0"
        >
          <Menu className="w-4 h-4" />
          <span>{t('القائمة', 'Menu')}</span>
        </button>

        <button
          type="button"
          onClick={onToggleSidebar}
          aria-label={sidebarCollapsed ? t('إظهار القائمة', 'Show Sidebar') : t('طي القائمة', 'Collapse Sidebar')}
          className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#E5E7EB] dark:border-[#2A313C] bg-white dark:bg-[#1C2128] text-xs font-semibold cursor-pointer active:scale-95 transition-transform shrink-0"
        >
          <Menu className="w-4 h-4 text-[#D4AF37]" />
          <span>{sidebarCollapsed ? t('إظهار', 'Show') : t('طي', 'Collapse')}</span>
        </button>

        <div className="flex items-center gap-2 min-w-0">
          <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-md bg-[#101216] dark:bg-[#D4AF37]/15 border border-[#D4AF37]/40 text-[#D4AF37] text-[10px] font-bold tracking-wider uppercase whitespace-nowrap shrink-0">
            {portalBadge}
          </span>
          <span className="text-xs sm:text-sm font-bold text-[#101216] dark:text-[#F8FAFC] truncate">
            {sectionTitle}
          </span>
        </div>

        {lastSyncedAt && (
          <span
            className="hidden xl:inline-flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-stone-500 dark:text-stone-400 shrink-0 ps-2 border-s border-stone-200 dark:border-[#2A313C]"
            dir="ltr"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
            <span>{lastSyncedAt.toLocaleTimeString(isAr ? 'ar-YE' : 'en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
          </span>
        )}
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        <button
          type="button"
          data-testid={refreshTestId}
          disabled={refreshing}
          onClick={onRefresh}
          aria-label={t('تحديث فوري', 'Instant Refresh')}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D4AF37]/60 bg-[#F4E7B2]/45 dark:bg-[#D4AF37]/15 text-[#101216] dark:text-[#E6C65A] text-xs font-bold hover:bg-[#F4E7B2]/80 active:scale-95 transition-all cursor-pointer disabled:opacity-75"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          <span className="hidden sm:inline">{t('تحديث', 'Refresh')}</span>
        </button>

        {onOpenNotifications && (
          <button
            type="button"
            onClick={onOpenNotifications}
            aria-label={t('الإشعارات', 'Notifications')}
            className="relative p-2 rounded-lg border border-[#E5E7EB] dark:border-[#2A313C] bg-white dark:bg-[#1C2128] text-[#101216] dark:text-[#D4AF37] active:scale-95 transition-transform cursor-pointer"
          >
            <Bell className="w-4 h-4" />
            {unreadNotifications > 0 && (
              <span className="absolute -top-1 -end-1 min-w-[16px] h-4 px-1 rounded-full bg-[#D4AF37] text-[#101216] text-[10px] font-bold flex items-center justify-center font-mono tabular-nums">
                {unreadNotifications > 99 ? '99+' : unreadNotifications}
              </span>
            )}
          </button>
        )}

        {onToggleLang && (
          <button
            type="button"
            onClick={onToggleLang}
            aria-label={t('تبديل اللغة', 'Switch language')}
            className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E5E7EB] dark:border-[#2A313C] bg-white dark:bg-[#1C2128] text-xs font-semibold text-[#101216] dark:text-[#F8FAFC] active:scale-95 transition-transform cursor-pointer"
          >
            <Globe className="w-3.5 h-3.5 text-[#D4AF37]" />
            <span>{isAr ? 'EN' : 'عربي'}</span>
          </button>
        )}

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={t('تبديل المظهر', 'Toggle theme')}
          className="p-2 rounded-lg border border-[#E5E7EB] dark:border-[#2A313C] bg-white dark:bg-[#1C2128] active:scale-95 transition-transform cursor-pointer"
        >
          {themeMode === 'dark' ? <Sun className="w-4 h-4 text-[#D4AF37]" /> : <Moon className="w-4 h-4 text-[#20242B]" />}
        </button>

        {currency && (
          <span className="hidden md:inline-block text-xs font-mono text-[#697386] dark:text-[#A7B0BE] px-1">
            {currency}
          </span>
        )}
      </div>
    </header>
  );
}
