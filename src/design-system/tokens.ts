import type { OrderStatus } from '../core/orderEngine';

export const WESAL_PALETTE = {
  gold: '#D4AF37',
  goldDark: '#B8860B',
  goldLight: '#E6C65A',
  goldSoft: '#F4E7B2',
  obsidian: '#101216',
  obsidianElevated: '#171B21',
  darkSurface: '#1C2128',
  darkElevated: '#252C35',
  darkBorder: '#2A313C',
  lightBg: '#F6F7F9',
  lightSecondary: '#F0F2F5',
  lightSurface: '#FFFFFF',
  lightBorder: '#E5E7EB',
  ink: '#20242B',
  inkSecondary: '#697386',
  inkMuted: '#98A2B3',
  darkInk: '#F8FAFC',
  darkInkSecondary: '#A7B0BE',
  darkInkMuted: '#788394',
  success: '#16A34A',
  warning: '#D97706',
  error: '#DC2626',
  info: '#2563EB',
} as const;

export const WESAL_FONTS = {
  arabicPrimary: "'Cairo', 'IBM Plex Sans Arabic', system-ui, -apple-system, sans-serif",
  latinPrimary: "'Plus Jakarta Sans', 'Cairo', system-ui, -apple-system, sans-serif",
  monoNumeric: "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace",
} as const;

export const WESAL_RADII = {
  button: '8px',
  input: '12px',
  card: '16px',
  cardLarge: '20px',
  dialog: '20px',
  sheet: '24px',
} as const;

export const WESAL_STATUS_STYLES: Record<
  OrderStatus,
  { badgeClass: string; dotColor: string; tone: 'gold' | 'info' | 'success' | 'warning' | 'error' | 'neutral' }
> = {
  PENDING: {
    badgeClass: 'bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-300',
    dotColor: WESAL_PALETTE.warning,
    tone: 'warning',
  },
  ACCEPTED: {
    badgeClass: 'bg-blue-100 text-blue-900 dark:bg-blue-500/20 dark:text-blue-300',
    dotColor: WESAL_PALETTE.info,
    tone: 'info',
  },
  PREPARING: {
    badgeClass: 'bg-[#F4E7B2] text-[#101216] dark:bg-[#D4AF37]/20 dark:text-[#E6C65A]',
    dotColor: WESAL_PALETTE.gold,
    tone: 'gold',
  },
  READY_FOR_PICKUP: {
    badgeClass: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-300',
    dotColor: WESAL_PALETTE.success,
    tone: 'success',
  },
  COURIER_ASSIGNED: {
    badgeClass: 'bg-blue-100 text-blue-900 dark:bg-blue-500/20 dark:text-blue-300',
    dotColor: WESAL_PALETTE.info,
    tone: 'info',
  },
  PICKED_UP: {
    badgeClass: 'bg-indigo-100 text-indigo-900 dark:bg-indigo-500/20 dark:text-indigo-300',
    dotColor: WESAL_PALETTE.info,
    tone: 'info',
  },
  ON_THE_WAY: {
    badgeClass: 'bg-[#F4E7B2] text-[#101216] dark:bg-[#D4AF37]/25 dark:text-[#E6C65A]',
    dotColor: WESAL_PALETTE.gold,
    tone: 'gold',
  },
  DELIVERED: {
    badgeClass: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-300',
    dotColor: WESAL_PALETTE.success,
    tone: 'success',
  },
  FAILED: {
    badgeClass: 'bg-red-100 text-red-900 dark:bg-red-500/20 dark:text-red-300',
    dotColor: WESAL_PALETTE.error,
    tone: 'error',
  },
  REFUND_PENDING: {
    badgeClass: 'bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-300',
    dotColor: WESAL_PALETTE.warning,
    tone: 'warning',
  },
  REFUNDED: {
    badgeClass: 'bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-200',
    dotColor: WESAL_PALETTE.inkSecondary,
    tone: 'neutral',
  },
  CANCELLED: {
    badgeClass: 'bg-red-100 text-red-900 dark:bg-red-500/20 dark:text-red-300',
    dotColor: WESAL_PALETTE.error,
    tone: 'error',
  },
  REJECTED: {
    badgeClass: 'bg-red-100 text-red-900 dark:bg-red-500/20 dark:text-red-300',
    dotColor: WESAL_PALETTE.error,
    tone: 'error',
  },
};
