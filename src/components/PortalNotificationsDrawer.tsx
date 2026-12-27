import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCheck,
  ExternalLink,
  MessageSquare,
  Phone,
  Send,
  Settings2,
  ShieldAlert,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { NotificationDto, NotificationPreferencesDto } from '../types/ecosystem';
import type { OutgoingCallTarget } from './InAppCallOverlay';
import { apiRequest } from '../lib/apiClient';
import { isSoundMuted, playNotificationChime, setSoundMuted } from '../lib/soundAlert';

interface PortalNotificationsDrawerProps {
  open: boolean;
  isAr: boolean;
  notifications: NotificationDto[];
  preferences?: NotificationPreferencesDto | null;
  onPreferencesChange?: (next: NotificationPreferencesDto) => void;
  onClose: () => void;
  onRefresh: () => Promise<void> | void;
  onToast: (kind: 'success' | 'error' | 'info', message: string) => void;
  onOpenOrder?: (orderId: number) => void;
  onNavigateNotification?: (n: NotificationDto) => void;
  onStartCall?: (target: OutgoingCallTarget) => void;
}

const DEFAULT_PREFS: NotificationPreferencesDto = {
  ordersEnabled: true,
  delaysEnabled: true,
  chatEnabled: true,
  promotionsEnabled: true,
  walletEnabled: true,
  supportEnabled: true,
  systemAlertsEnabled: true,
  soundEnabled: true,
  pushEnabled: true,
};

const CATEGORY_TABS: Array<{ id: string; ar: string; en: string }> = [
  { id: 'ALL', ar: 'الكل', en: 'All' },
  { id: 'ORDER', ar: 'الطلبات', en: 'Orders' },
  { id: 'DELIVERY', ar: 'التوصيل', en: 'Delivery' },
  { id: 'DELAY', ar: 'التأخير', en: 'Delays' },
  { id: 'DISPATCH', ar: 'التوجيه', en: 'Dispatch' },
  { id: 'MESSAGE', ar: 'الرسائل', en: 'Chat' },
  { id: 'WALLET', ar: 'المحفظة', en: 'Wallet' },
  { id: 'SECURITY', ar: 'الأمان', en: 'Security' },
];

function getSeverityBadge(severity: string | undefined, isAr: boolean) {
  switch (String(severity || 'INFO').toUpperCase()) {
    case 'CRITICAL':
      return {
        label: isAr ? 'حرج' : 'Critical',
        cls: 'bg-red-100 text-red-800 border-red-300 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800/60',
      };
    case 'URGENT':
      return {
        label: isAr ? 'عاجل' : 'Urgent',
        cls: 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-700/60',
      };
    case 'WARNING':
      return {
        label: isAr ? 'تنبيه' : 'Warning',
        cls: 'bg-orange-100 text-orange-800 border-orange-300 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-700/60',
      };
    default:
      return {
        label: isAr ? 'معلومة' : 'Info',
        cls: 'bg-stone-100 text-stone-700 border-stone-200 dark:bg-[#232934] dark:text-stone-300 dark:border-[#343C4A]',
      };
  }
}

export function PortalNotificationsDrawer({
  open,
  isAr,
  notifications,
  preferences,
  onPreferencesChange,
  onClose,
  onRefresh,
  onToast,
  onOpenOrder,
  onNavigateNotification,
  onStartCall,
}: PortalNotificationsDrawerProps) {
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [replyDraft, setReplyDraft] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [muted, setMuted] = useState(() => isSoundMuted());
  const [activeCategory, setActiveCategory] = useState<string>('ALL');
  const [showPrefs, setShowPrefs] = useState(false);
  const [localPrefs, setLocalPrefs] = useState<NotificationPreferencesDto>(preferences ?? DEFAULT_PREFS);
  const [savingPrefs, setSavingPrefs] = useState(false);

  useEffect(() => {
    if (preferences) {
      setLocalPrefs(preferences);
      setMuted(!preferences.soundEnabled);
      setSoundMuted(!preferences.soundEnabled);
    }
  }, [preferences]);

  useEffect(() => {
    if (!open || preferences) return;
    apiRequest<{ preferences: NotificationPreferencesDto }>('/api/notifications/preferences')
      .then((res) => {
        if (res.preferences) {
          setLocalPrefs(res.preferences);
          setMuted(!res.preferences.soundEnabled);
          setSoundMuted(!res.preferences.soundEnabled);
          onPreferencesChange?.(res.preferences);
        }
      })
      .catch(() => {});
  }, [open, preferences, onPreferencesChange]);

  if (!open) return null;

  const t = (ar: string, en: string) => (isAr ? ar : en);
  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const filteredNotifications =
    activeCategory === 'ALL'
      ? notifications
      : notifications.filter((n) => {
          const cat = String(n.category || n.type || '').toUpperCase();
          if (activeCategory === 'ORDER') return cat === 'ORDER';
          if (activeCategory === 'DELIVERY') return cat === 'DELIVERY';
          if (activeCategory === 'DELAY') return cat === 'DELAY' || cat.includes('DELAY');
          if (activeCategory === 'DISPATCH') return cat === 'DISPATCH';
          if (activeCategory === 'MESSAGE') return cat === 'MESSAGE' || cat === 'CHAT' || cat === 'CALL';
          if (activeCategory === 'WALLET') return cat === 'WALLET' || cat === 'FINANCE';
          if (activeCategory === 'SECURITY') return cat === 'SECURITY' || cat === 'KYC' || cat === 'SYSTEM' || cat === 'SUPPORT';
          return true;
        });

  const updatePref = async (key: keyof NotificationPreferencesDto, val: boolean) => {
    const next = { ...localPrefs, [key]: val };
    setLocalPrefs(next);
    if (key === 'soundEnabled') {
      setMuted(!val);
      setSoundMuted(!val);
      if (val) playNotificationChime('success');
    }
    setSavingPrefs(true);
    try {
      const res = await apiRequest<{ preferences: NotificationPreferencesDto }>('/api/notifications/preferences', {
        method: 'PUT',
        body: { [key]: val },
      });
      if (res.preferences) {
        setLocalPrefs(res.preferences);
        onPreferencesChange?.(res.preferences);
      }
      onToast('success', t('تم حفظ تفضيلات الإشعارات بنجاح', 'Notification preferences saved'));
    } catch (err) {
      setLocalPrefs(localPrefs);
      onToast('error', (err as Error).message);
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleSelect = async (n: NotificationDto) => {
    setSelectedId((prev) => (prev === n.id ? null : n.id));
    setReplyDraft('');
    if (!n.isRead) {
      try {
        await apiRequest(`/api/notifications/${n.id}/read`, { method: 'POST' });
        await onRefresh();
      } catch (err) {
        onToast('error', (err as Error).message);
      }
    }
  };

  const handleReplySubmit = async (n: NotificationDto) => {
    const trimmed = replyDraft.trim();
    if (!trimmed) return;
    setSendingReply(true);
    try {
      const res = await apiRequest<{ mode: string; orderNumber?: string }>(`/api/notifications/${n.id}/reply`, {
        method: 'POST',
        body: { message: trimmed },
      });
      setReplyDraft('');
      playNotificationChime('success');
      onToast(
        'success',
        res.mode === 'order_message'
          ? t(`تم إرسال ردك في محادثة الطلب ${res.orderNumber || ''} بنجاح`, `Reply sent to order chat ${res.orderNumber || ''}`)
          : t('تم إرسال ردك وفتح متابعة فورية مع الجهة المعنية', 'Reply sent to the support thread'),
      );
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setSendingReply(false);
    }
  };

  const prefItems: Array<{ key: keyof NotificationPreferencesDto; ar: string; en: string; mandatoryHint?: boolean }> = [
    { key: 'soundEnabled', ar: 'أصوات التنبيه داخل النظام', en: 'In-App Alert Sounds' },
    { key: 'pushEnabled', ar: 'إشعارات الجهاز الفورية (Push)', en: 'Device Push Notifications' },
    { key: 'ordersEnabled', ar: 'تحديثات الطلبات والتوصيل', en: 'Order & Delivery Updates', mandatoryHint: true },
    { key: 'delaysEnabled', ar: 'تنبيهات التأخير الذكية', en: 'Smart Delay Alerts', mandatoryHint: true },
    { key: 'chatEnabled', ar: 'رسائل المحادثة والردود', en: 'Order Chat Messages' },
    { key: 'walletEnabled', ar: 'المحفظة والتسويات المالية', en: 'Wallet & Settlements' },
    { key: 'supportEnabled', ar: 'تذاكر الدعم الفني', en: 'Support Tickets' },
    { key: 'promotionsEnabled', ar: 'العروض والخصومات التسويقية', en: 'Promotional Offers' },
  ];

  return (
    <div
      dir={isAr ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-50 bg-[#0B0D12]/52 dark:bg-[#05070A]/68 backdrop-blur-[2px] flex justify-start"
      onClick={onClose}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={t('مركز الإشعارات والرد الفوري', 'Notifications & Instant Reply')}
        className="w-80 sm:w-[390px] max-w-[88vw] h-full bg-white dark:bg-[#171B21] text-[#141519] dark:text-[#F8FAFC] rounded-e-2xl border-e border-stone-200 dark:border-[#2A313C] shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-4 sm:p-5 bg-gradient-to-l from-[#101216] via-[#181B22] to-[#261E0D] text-[#FAF9F7] border-b border-[#D4AF37]/45 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Bell className="w-4 h-4 text-[#D4AF37] shrink-0" />
            <span className="font-bold text-sm truncate">
              {t('مركز الإشعارات والتواصل', 'Notifications & Chat')}
              {unreadCount > 0 ? ` (${unreadCount})` : ''}
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {unreadCount > 0 && (
              <button
                type="button"
                title={t('تعليم الكل كمقروء', 'Mark all read')}
                onClick={async () => {
                  try {
                    await apiRequest('/api/notifications/read-all', { method: 'POST' });
                    await onRefresh();
                    onToast('info', t('تم تعليم جميع الإشعارات كمقروءة', 'All notifications marked read'));
                  } catch (err) {
                    onToast('error', (err as Error).message);
                  }
                }}
                className="p-1.5 rounded-lg hover:bg-white/10 text-[#D4AF37] cursor-pointer"
              >
                <CheckCheck className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => void updatePref('soundEnabled', muted)}
              aria-label={muted ? t('تشغيل الصوت', 'Unmute') : t('كتم الصوت', 'Mute')}
              className="p-1.5 rounded-lg hover:bg-white/10 text-[#D4AF37] cursor-pointer"
            >
              {muted ? <VolumeX className="w-4 h-4 text-stone-400" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setShowPrefs((prev) => !prev)}
              aria-label={t('تفضيلات الإشعارات', 'Notification preferences')}
              title={t('تفضيلات الإشعارات', 'Notification preferences')}
              className={`p-1.5 rounded-lg hover:bg-white/10 cursor-pointer ${showPrefs ? 'bg-[#D4AF37]/25 text-[#F4E7B2]' : 'text-[#D4AF37]'}`}
            >
              <Settings2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('إغلاق الإشعارات', 'Close notifications')}
              className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {showPrefs ? (
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-stone-200 dark:border-[#2A313C] pb-2">
              <div>
                <h3 className="text-sm font-bold">{t('تفضيلات وقنوات التنبيه', 'Alert Preferences')}</h3>
                <p className="text-[11px] text-stone-500 dark:text-stone-400">
                  {t(
                    'التنبيهات الأمنية والإلزامية (مثل الطلبات الحرجة) تبقى مفعلة لحمايتك.',
                    'Mandatory security and critical order alerts remain enabled.',
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPrefs(false)}
                className="text-xs font-bold text-[#B8860B] dark:text-[#E6C65A] cursor-pointer"
              >
                {t('رجوع', 'Back')}
              </button>
            </div>
            <div className="space-y-2">
              {prefItems.map((item) => (
                <label
                  key={item.key}
                  className="flex items-center justify-between gap-3 p-3 rounded-xl border border-stone-200 dark:border-[#2A313C] bg-stone-50/70 dark:bg-[#1C2128] cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#101216] dark:text-[#F8FAFC]">
                      {isAr ? item.ar : item.en}
                    </div>
                    {item.mandatoryHint && (
                      <div className="text-[10px] text-amber-700 dark:text-amber-400 mt-0.5">
                        {t('يشمل تنبيهات إلزامية لا تُكتم', 'Includes mandatory alerts')}
                      </div>
                    )}
                  </div>
                  <input
                    type="checkbox"
                    disabled={savingPrefs}
                    checked={Boolean(localPrefs[item.key])}
                    onChange={(e) => void updatePref(item.key, e.target.checked)}
                    className="w-4 h-4 accent-[#D4AF37] cursor-pointer shrink-0"
                  />
                </label>
              ))}
            </div>
          </div>
        ) : (
          <>
            <div className="px-3 py-2 border-b border-stone-200 dark:border-[#2A313C] bg-stone-50 dark:bg-[#14171D] overflow-x-auto">
              <div className="flex items-center gap-1.5 min-w-max">
                {CATEGORY_TABS.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setActiveCategory(cat.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                      activeCategory === cat.id
                        ? 'bg-[#101216] text-[#D4AF37] dark:bg-[#D4AF37] dark:text-[#101216]'
                        : 'text-stone-600 dark:text-stone-300 hover:bg-stone-200/70 dark:hover:bg-[#232934]'
                    }`}
                  >
                    {isAr ? cat.ar : cat.en}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-2.5">
              {filteredNotifications.length === 0 ? (
                <div className="p-8 text-center text-xs text-stone-500 dark:text-stone-400">
                  {t('لا توجد إشعارات ضمن هذا التصنيف حالياً.', 'No notifications in this category.')}
                </div>
              ) : (
                filteredNotifications.map((n) => {
                  const expanded = selectedId === n.id;
                  const sev = getSeverityBadge(n.severity, isAr);
                  return (
                    <div
                      key={n.id}
                      className={`rounded-xl border transition-colors overflow-hidden ${
                        expanded
                          ? 'border-[#D4AF37] bg-[#F4E7B2]/20 dark:bg-[#1C2128]'
                          : n.isRead
                            ? 'bg-stone-50 dark:bg-[#1C2128]/70 border-stone-200 dark:border-[#2A313C]'
                            : String(n.severity || '').toUpperCase() === 'CRITICAL'
                              ? 'bg-red-50/90 dark:bg-red-950/35 border-red-400/70'
                              : 'bg-amber-50/90 dark:bg-amber-950/30 border-[#D4AF37]/55'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => void handleSelect(n)}
                        className="w-full text-start p-3 space-y-1 cursor-pointer"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {String(n.severity || '').toUpperCase() === 'CRITICAL' ? (
                              <ShieldAlert className="w-3.5 h-3.5 text-red-600 shrink-0" />
                            ) : String(n.category || '').toUpperCase() === 'DELAY' ? (
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                            ) : null}
                            <div className="text-xs font-bold text-[#101216] dark:text-[#F8FAFC] break-words">
                              {isAr ? n.titleAr : n.titleEn}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <span className={`px-1.5 py-0.5 rounded border text-[9px] font-bold ${sev.cls}`}>
                              {sev.label}
                            </span>
                            {!n.isRead && <span className="w-2 h-2 rounded-full bg-[#D4AF37]" />}
                          </div>
                        </div>
                        <div className="text-[11px] text-stone-600 dark:text-stone-300 leading-relaxed break-words">
                          {isAr ? n.bodyAr : n.bodyEn}
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-0.5 text-[10px] text-stone-400">
                          <span className="font-mono" dir="ltr">
                            {new Date(n.createdAt).toLocaleString(isAr ? 'ar-YE' : 'en-US')}
                          </span>
                          <span className="font-semibold text-[#B8860B] dark:text-[#E6C65A]">
                            {expanded ? t('إخفاء الرد', 'Hide') : t('رد وتواصل', 'Reply / Action')}
                          </span>
                        </div>
                      </button>

                      {expanded && (
                        <div className="px-3 pb-3 pt-2 border-t border-[#D4AF37]/25 space-y-2.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {n.orderId && onOpenOrder && (
                              <button
                                type="button"
                                onClick={() => {
                                  onOpenOrder(n.orderId!);
                                  onClose();
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#101216] text-[#D4AF37] text-[11px] font-bold cursor-pointer"
                              >
                                <ExternalLink className="w-3 h-3" />
                                <span>{t('فتح الطلب', 'Open Order')}</span>
                              </button>
                            )}
                            {!n.orderId && onNavigateNotification && n.targetRoute && (
                              <button
                                type="button"
                                onClick={() => {
                                  onNavigateNotification(n);
                                  onClose();
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#101216] text-[#D4AF37] text-[11px] font-bold cursor-pointer"
                              >
                                <ExternalLink className="w-3 h-3" />
                                <span>{t('عرض التفاصيل', 'Open Section')}</span>
                              </button>
                            )}
                            {n.orderId && onStartCall && (n.callParticipants ?? []).map((p) => (
                              <div key={p.userId} className="inline-flex items-center gap-1 rounded-lg border border-[#D4AF37]/50 px-2 py-1 bg-white dark:bg-[#101216]">
                                <span
                                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${p.online ? 'bg-emerald-500' : 'bg-stone-400'}`}
                                  title={p.online ? t('متصل الآن داخل التطبيق', 'Online in app') : t('غير متصل حالياً', 'Offline')}
                                />
                                <span className="text-[11px] font-semibold max-w-[92px] truncate">
                                  {isAr ? p.labelAr : p.labelEn}
                                </span>
                                <button
                                  type="button"
                                  title={t(`اتصال صوتي بـ ${p.name}`, `Voice call ${p.name}`)}
                                  onClick={() => {
                                    onStartCall({
                                      orderId: n.orderId!,
                                      orderNumber: n.orderNumber || `#${n.orderId}`,
                                      targetUserId: p.userId,
                                      targetName: p.name,
                                      targetRole: p.roleCode,
                                      mode: 'audio',
                                    });
                                    onClose();
                                  }}
                                  className="p-1 rounded bg-[#D4AF37]/20 hover:bg-[#D4AF37]/40 text-[#9A7410] dark:text-[#E6C65A] cursor-pointer"
                                >
                                  <Phone className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  title={t(`مكالمة مرئية مع ${p.name}`, `Video call ${p.name}`)}
                                  onClick={() => {
                                    onStartCall({
                                      orderId: n.orderId!,
                                      orderNumber: n.orderNumber || `#${n.orderId}`,
                                      targetUserId: p.userId,
                                      targetName: p.name,
                                      targetRole: p.roleCode,
                                      mode: 'video',
                                    });
                                    onClose();
                                  }}
                                  className="p-1 rounded bg-[#101216] dark:bg-[#D4AF37] text-[#D4AF37] dark:text-[#101216] hover:opacity-90 cursor-pointer"
                                >
                                  <Video className="w-3 h-3" />
                                </button>
                              </div>
                            ))}
                          </div>

                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              void handleReplySubmit(n);
                            }}
                            className="flex items-center gap-1.5"
                          >
                            <input
                              value={replyDraft}
                              onChange={(e) => setReplyDraft(e.target.value)}
                              placeholder={
                                n.orderId
                                  ? t('اكتب رداً مباشراً على الطلب...', 'Reply to order chat...')
                                  : t('اكتب ردك لإرساله فوراً...', 'Write your reply...')
                              }
                              className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-stone-300 dark:border-[#2A313C] bg-white dark:bg-[#101216] text-xs"
                            />
                            <button
                              type="submit"
                              disabled={sendingReply || !replyDraft.trim()}
                              aria-label={t('إرسال الرد', 'Send reply')}
                              className="px-3 py-2 rounded-lg bg-[#D4AF37] text-[#101216] text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 shrink-0"
                            >
                              <Send className="w-3.5 h-3.5" />
                            </button>
                          </form>
                          <div className="flex items-center gap-1 text-[10px] text-stone-500 dark:text-stone-400">
                            <MessageSquare className="w-3 h-3 text-[#D4AF37]" />
                            <span>
                              {n.orderId
                                ? t('يُرسل الرد مباشرة إلى محادثة الطلب الحية ويُشعر الأطراف فوراً.', 'Delivered live to the order chat with real-time alerts.')
                                : t('يُرسل ردك مباشرة كتذكرة متابعة فورية لإدارة النظام.', 'Sent directly as a live follow-up message.')}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}
      </aside>
    </div>
  );
}
