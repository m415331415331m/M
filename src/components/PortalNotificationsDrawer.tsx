import React, { useState } from 'react';
import { Bell, CheckCheck, ExternalLink, MessageSquare, Phone, Send, Video, Volume2, VolumeX, X } from 'lucide-react';
import type { NotificationDto } from '../types/ecosystem';
import type { OutgoingCallTarget } from './InAppCallOverlay';
import { apiRequest } from '../lib/apiClient';
import { isSoundMuted, playNotificationChime, setSoundMuted } from '../lib/soundAlert';

interface PortalNotificationsDrawerProps {
  open: boolean;
  isAr: boolean;
  notifications: NotificationDto[];
  onClose: () => void;
  onRefresh: () => Promise<void> | void;
  onToast: (kind: 'success' | 'error' | 'info', message: string) => void;
  onOpenOrder?: (orderId: number) => void;
  onStartCall?: (target: OutgoingCallTarget) => void;
}

export function PortalNotificationsDrawer({
  open,
  isAr,
  notifications,
  onClose,
  onRefresh,
  onToast,
  onOpenOrder,
  onStartCall,
}: PortalNotificationsDrawerProps) {
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [replyDraft, setReplyDraft] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [muted, setMuted] = useState(() => isSoundMuted());

  if (!open) return null;

  const t = (ar: string, en: string) => (isAr ? ar : en);
  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const handleSelect = async (n: NotificationDto) => {
    setSelectedId((prev) => (prev === n.id ? null : n.id));
    setReplyDraft('');
    if (!n.isRead) {
      await apiRequest(`/api/notifications/${n.id}/read`, { method: 'POST' }).catch(() => {});
      await onRefresh();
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
        className="w-80 sm:w-96 max-w-[92vw] h-full bg-white dark:bg-[#171B21] text-[#141519] dark:text-[#F8FAFC] border-e-2 border-[#D4AF37]/70 shadow-2xl flex flex-col"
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
                  await apiRequest('/api/notifications/read-all', { method: 'POST' }).catch(() => {});
                  await onRefresh();
                  onToast('info', t('تم تعليم جميع الإشعارات كمقروءة', 'All notifications marked read'));
                }}
                className="p-1.5 rounded-lg hover:bg-white/10 text-[#D4AF37] cursor-pointer"
              >
                <CheckCheck className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const next = !muted;
                setMuted(next);
                setSoundMuted(next);
                if (!next) playNotificationChime('success');
              }}
              aria-label={muted ? t('تشغيل الصوت', 'Unmute') : t('كتم الصوت', 'Mute')}
              className="p-1.5 rounded-lg hover:bg-white/10 text-[#D4AF37] cursor-pointer"
            >
              {muted ? <VolumeX className="w-4 h-4 text-stone-400" /> : <Volume2 className="w-4 h-4" />}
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

        <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-2.5">
          {notifications.length === 0 ? (
            <div className="p-8 text-center text-xs text-stone-500 dark:text-stone-400">
              {t('لا توجد إشعارات حالياً.', 'No notifications yet.')}
            </div>
          ) : (
            notifications.map((n) => {
              const expanded = selectedId === n.id;
              return (
                <div
                  key={n.id}
                  className={`rounded-xl border transition-colors overflow-hidden ${
                    expanded
                      ? 'border-[#D4AF37] bg-[#F4E7B2]/20 dark:bg-[#1C2128]'
                      : n.isRead
                        ? 'bg-stone-50 dark:bg-[#1C2128]/70 border-stone-200 dark:border-[#2A313C]'
                        : 'bg-amber-50/90 dark:bg-amber-950/30 border-[#D4AF37]/55'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void handleSelect(n)}
                    className="w-full text-start p-3 space-y-1 cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-xs font-bold text-[#101216] dark:text-[#F8FAFC] break-words">
                        {isAr ? n.titleAr : n.titleEn}
                      </div>
                      {!n.isRead && <span className="w-2 h-2 rounded-full bg-[#D4AF37] shrink-0" />}
                    </div>
                    <div className="text-[11px] text-stone-600 dark:text-stone-300 leading-relaxed break-words">
                      {isAr ? n.bodyAr : n.bodyEn}
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-0.5 text-[10px] text-stone-400">
                      <span className="font-mono" dir="ltr">
                        {new Date(n.createdAt).toLocaleString(isAr ? 'ar-YE' : 'en-US')}
                      </span>
                      <span className="font-semibold text-[#B8860B] dark:text-[#E6C65A]">
                        {expanded ? t('إخفاء الرد', 'Hide') : t('رد وتواصل', 'Reply / Call')}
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
      </aside>
    </div>
  );
}
