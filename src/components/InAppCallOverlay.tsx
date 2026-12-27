import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Phone, PhoneIncoming, PhoneOff, Video, VideoOff, Volume2 } from 'lucide-react';
import { apiRequest, sendRealtimeFrame, subscribeRealtimeEvents } from '../lib/apiClient';
import { playNotificationChime } from '../lib/soundAlert';

export type CallMode = 'audio' | 'video';

export interface OutgoingCallTarget {
  orderId: number;
  orderNumber: string;
  targetUserId: number;
  targetName: string;
  targetRole: string;
  mode: CallMode;
}

interface ActiveCallState {
  callId: string;
  orderId: number;
  orderNumber: string;
  peerUserId: number;
  peerName: string;
  peerRole: string;
  mode: CallMode;
  direction: 'outgoing' | 'incoming';
  phase: 'ringing' | 'connecting' | 'connected' | 'ended';
  statusText?: string;
}

interface InAppCallOverlayProps {
  currentUserId: number | null | undefined;
  isAr: boolean;
  outgoingRequest: OutgoingCallTarget | null;
  onClearOutgoing: () => void;
  onToast?: (kind: 'success' | 'error' | 'info' | 'warning', message: string) => void;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

function sendSignal(
  event: 'call:invite' | 'call:accept' | 'call:reject' | 'call:offer' | 'call:answer' | 'call:ice' | 'call:end' | 'call:busy' | 'call:toggle_media',
  call: { callId: string; orderId: number; targetUserId: number; mode: CallMode },
  data?: Record<string, unknown>,
) {
  const frame = {
    type: 'call:signal',
    event,
    callId: call.callId,
    orderId: call.orderId,
    targetUserId: call.targetUserId,
    mode: call.mode,
    data,
  };
  const sentViaWs = sendRealtimeFrame(frame);
  if (!sentViaWs) {
    void apiRequest('/api/calls/signal', {
      method: 'POST',
      body: {
        event,
        callId: call.callId,
        orderId: call.orderId,
        targetUserId: call.targetUserId,
        mode: call.mode,
        data,
      },
    }).catch(() => {});
  }
}

export function InAppCallOverlay({
  currentUserId,
  isAr,
  outgoingRequest,
  onClearOutgoing,
  onToast,
}: InAppCallOverlayProps) {
  const t = useCallback((ar: string, en: string) => (isAr ? ar : en), [isAr]);
  const [call, setCall] = useState<ActiveCallState | null>(null);
  const [micMuted, setMicMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [peerMuted, setPeerMuted] = useState(false);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const callRef = useRef<ActiveCallState | null>(null);
  const ringTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const ringTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const disconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const iceConfigRef = useRef<RTCConfiguration>(RTC_CONFIG);
  const isArRef = useRef(isAr);
  const onToastRef = useRef(onToast);

  useEffect(() => {
    isArRef.current = isAr;
  }, [isAr]);

  useEffect(() => {
    onToastRef.current = onToast;
  }, [onToast]);

  useEffect(() => {
    callRef.current = call;
  }, [call]);

  // Fetch server-configured ICE/STUN/TURN servers once when signed in
  useEffect(() => {
    if (!currentUserId) return;
    apiRequest<{ iceServers?: RTCIceServer[] }>('/api/calls/ice-config')
      .then((res) => {
        if (Array.isArray(res?.iceServers) && res.iceServers.length > 0) {
          iceConfigRef.current = { iceServers: res.iceServers };
        }
      })
      .catch(() => {});
  }, [currentUserId]);

  const stopRingtone = useCallback(() => {
    if (ringTimerRef.current) {
      clearInterval(ringTimerRef.current);
      ringTimerRef.current = null;
    }
    if (ringTimeoutRef.current) {
      clearTimeout(ringTimeoutRef.current);
      ringTimeoutRef.current = null;
    }
  }, []);

  const cleanupMediaAndPc = useCallback(() => {
    stopRingtone();
    if (disconnectTimerRef.current) {
      clearTimeout(disconnectTimerRef.current);
      disconnectTimerRef.current = null;
    }
    if (pcRef.current) {
      try {
        pcRef.current.close();
      } catch {
        // ignore
      }
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        track.stop();
      }
      localStreamRef.current = null;
    }
    remoteStreamRef.current = null;
    pendingIceRef.current = [];
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
  }, [stopRingtone]);

  const endCall = useCallback(
    (notifyPeer = true, statusText?: string) => {
      const current = callRef.current;
      if (current && notifyPeer) {
        sendSignal('call:end', {
          callId: current.callId,
          orderId: current.orderId,
          targetUserId: current.peerUserId,
          mode: current.mode,
        });
      }
      cleanupMediaAndPc();
      setMicMuted(false);
      setCamOff(false);
      setPeerMuted(false);
      setElapsedSec(0);
      if (current && statusText) {
        setCall({ ...current, phase: 'ended', statusText });
        setTimeout(() => {
          setCall((prev) => (prev?.callId === current.callId ? null : prev));
        }, 1800);
      } else {
        setCall(null);
      }
    },
    [cleanupMediaAndPc],
  );

  const attachLocalStream = useCallback((stream: MediaStream, mode: CallMode) => {
    localStreamRef.current = stream;
    if (mode === 'video' && localVideoRef.current) {
      localVideoRef.current.srcObject = stream;
      localVideoRef.current.play().catch(() => {});
    }
  }, []);

  const createPeerConnection = useCallback(
    (activeCall: ActiveCallState): RTCPeerConnection => {
      if (pcRef.current) {
        try {
          pcRef.current.close();
        } catch {
          // ignore
        }
      }
      const pc = new RTCPeerConnection(iceConfigRef.current);
      pcRef.current = pc;

      pc.onicecandidate = (evt) => {
        if (evt.candidate) {
          sendSignal(
            'call:ice',
            {
              callId: activeCall.callId,
              orderId: activeCall.orderId,
              targetUserId: activeCall.peerUserId,
              mode: activeCall.mode,
            },
            { candidate: evt.candidate.toJSON() },
          );
        }
      };

      pc.ontrack = (evt) => {
        let stream = evt.streams?.[0] ?? null;
        if (!stream) {
          if (!remoteStreamRef.current) {
            remoteStreamRef.current = new MediaStream();
          }
          if (!remoteStreamRef.current.getTracks().some((t) => t.id === evt.track.id)) {
            remoteStreamRef.current.addTrack(evt.track);
          }
          stream = remoteStreamRef.current;
        } else {
          remoteStreamRef.current = stream;
        }
        if (activeCall.mode === 'video' && remoteVideoRef.current) {
          remoteVideoRef.current.srcObject = stream;
          remoteVideoRef.current.play().catch(() => {});
        }
        if (remoteAudioRef.current) {
          remoteAudioRef.current.srcObject = stream;
          remoteAudioRef.current.play().catch(() => {});
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          stopRingtone();
          if (disconnectTimerRef.current) {
            clearTimeout(disconnectTimerRef.current);
            disconnectTimerRef.current = null;
          }
          setCall((prev) => (prev && prev.callId === activeCall.callId ? { ...prev, phase: 'connected' } : prev));
        } else if (pc.connectionState === 'disconnected') {
          if (!disconnectTimerRef.current) {
            disconnectTimerRef.current = setTimeout(() => {
              if (pcRef.current === pc && pc.connectionState === 'disconnected') {
                onToastRef.current?.('error', isArRef.current ? 'انقطع اتصال المكالمة بسبب الشبكة' : 'Call connection lost');
                endCall(false, isArRef.current ? 'انقطع الاتصال' : 'Connection lost');
              }
            }, 4500);
          }
        } else if (pc.connectionState === 'failed') {
          onToastRef.current?.('error', isArRef.current ? 'تعذر إتمام اتصال المكالمة بسبب الشبكة' : 'Call connection failed');
          endCall(false, isArRef.current ? 'تعذر الاتصال' : 'Connection failed');
        }
      };

      return pc;
    },
    [endCall, stopRingtone],
  );

  const acquireLocalMedia = useCallback(
    async (mode: CallMode): Promise<MediaStream | null> => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        onToast?.('error', isAr ? 'المتصفح لا يدعم المكالمات الصوتية/المرئية المباشرة.' : 'Browser does not support live WebRTC calls.');
        return null;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          video: mode === 'video' ? { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' } : false,
        });
        return stream;
      } catch {
        onToast?.(
          'error',
          mode === 'video'
            ? isAr
              ? 'يرجى السماح بصلاحية الميكروفون والكاميرا لإجراء مكالمة مرئية.'
              : 'Please allow microphone and camera access for video calls.'
            : isAr
              ? 'يرجى السماح بصلاحية الميكروفون لإجراء مكالمة صوتية.'
              : 'Please allow microphone access for voice calls.',
        );
        return null;
      }
    },
    [isAr, onToast],
  );

  // Call duration timer
  useEffect(() => {
    if (call?.phase !== 'connected') return;
    const timer = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [call?.phase]);

  // Attach streams when video refs mount
  useEffect(() => {
    if (call?.mode === 'video') {
      if (localVideoRef.current && localStreamRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
        localVideoRef.current.play().catch(() => {});
      }
      if (remoteVideoRef.current && remoteStreamRef.current) {
        remoteVideoRef.current.srcObject = remoteStreamRef.current;
        remoteVideoRef.current.play().catch(() => {});
      }
    }
    if (remoteAudioRef.current && remoteStreamRef.current) {
      remoteAudioRef.current.srcObject = remoteStreamRef.current;
      remoteAudioRef.current.play().catch(() => {});
    }
  }, [call?.phase, call?.mode]);

  // Trigger outgoing call
  useEffect(() => {
    if (!outgoingRequest || !currentUserId) return;
    onClearOutgoing();
    if (callRef.current && callRef.current.phase !== 'ended') {
      onToast?.('warning', isAr ? 'أنت في مكالمة نشطة بالفعل' : 'You are already on a call');
      return;
    }

    const startOutgoing = async () => {
      const stream = await acquireLocalMedia(outgoingRequest.mode);
      if (!stream) return;

      const callId = `wcall-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const nextCall: ActiveCallState = {
        callId,
        orderId: outgoingRequest.orderId,
        orderNumber: outgoingRequest.orderNumber,
        peerUserId: outgoingRequest.targetUserId,
        peerName: outgoingRequest.targetName,
        peerRole: outgoingRequest.targetRole,
        mode: outgoingRequest.mode,
        direction: 'outgoing',
        phase: 'ringing',
      };
      setCall(nextCall);
      setMicMuted(false);
      setCamOff(false);
      setElapsedSec(0);
      attachLocalStream(stream, outgoingRequest.mode);

      playNotificationChime('order');
      stopRingtone();
      // 45-second real ringing timeout so outgoing calls never hang forever
      ringTimeoutRef.current = setTimeout(() => {
        if (callRef.current?.callId === callId && callRef.current.phase === 'ringing') {
          onToastRef.current?.(
            'warning',
            isArRef.current ? 'لم يرد الطرف الآخر على المكالمة' : 'No answer from participant',
          );
          endCall(true, isArRef.current ? 'لا يوجد رد' : 'No answer');
        }
      }, 45000);
      sendSignal('call:invite', {
        callId,
        orderId: nextCall.orderId,
        targetUserId: nextCall.peerUserId,
        mode: nextCall.mode,
      });
    };

    void startOutgoing();
  }, [outgoingRequest, currentUserId, onClearOutgoing, acquireLocalMedia, attachLocalStream, endCall, stopRingtone, isAr, onToast]);

  // Accept incoming call
  const handleAcceptIncoming = useCallback(async () => {
    const incoming = callRef.current;
    if (!incoming || incoming.direction !== 'incoming') return;
    stopRingtone();

    const stream = await acquireLocalMedia(incoming.mode);
    if (!stream) {
      sendSignal('call:reject', {
        callId: incoming.callId,
        orderId: incoming.orderId,
        targetUserId: incoming.peerUserId,
        mode: incoming.mode,
      });
      endCall(false);
      return;
    }

    attachLocalStream(stream, incoming.mode);
    const pc = createPeerConnection(incoming);
    for (const track of stream.getTracks()) {
      pc.addTrack(track, stream);
    }

    setCall({ ...incoming, phase: 'connecting' });
    sendSignal('call:accept', {
      callId: incoming.callId,
      orderId: incoming.orderId,
      targetUserId: incoming.peerUserId,
      mode: incoming.mode,
    });
  }, [acquireLocalMedia, attachLocalStream, createPeerConnection, endCall, stopRingtone]);

  // Reject incoming call
  const handleRejectIncoming = useCallback(() => {
    const incoming = callRef.current;
    if (incoming) {
      sendSignal('call:reject', {
        callId: incoming.callId,
        orderId: incoming.orderId,
        targetUserId: incoming.peerUserId,
        mode: incoming.mode,
      });
    }
    endCall(false);
  }, [endCall]);

  // Listen to WebSocket call signaling events (uses refs so parent re-renders NEVER drop an active call!)
  useEffect(() => {
    if (!currentUserId) return;
    const unsub = subscribeRealtimeEvents(async (eventName, payload) => {
      if (!eventName.startsWith('call:')) return;
      const callId = String(payload.callId || '');
      const current = callRef.current;

      if (eventName === 'call:invite') {
        const fromUserId = Number(payload.fromUserId);
        const orderId = Number(payload.orderId);
        const mode: CallMode = payload.mode === 'video' ? 'video' : 'audio';
        if (current && current.phase !== 'ended') {
          sendSignal('call:busy', { callId, orderId, targetUserId: fromUserId, mode });
          return;
        }
        const incoming: ActiveCallState = {
          callId,
          orderId,
          orderNumber: String(payload.orderNumber || `#${orderId}`),
          peerUserId: fromUserId,
          peerName: String(payload.fromName || (isArRef.current ? 'مستخدم وِصَال' : 'WESAL User')),
          peerRole: String(payload.fromRole || ''),
          mode,
          direction: 'incoming',
          phase: 'ringing',
        };
        setCall(incoming);
        playNotificationChime('order');
        stopRingtone();
        ringTimerRef.current = setInterval(() => playNotificationChime('order'), 3200);
        return;
      }

      if (!current || (callId && current.callId !== callId)) return;

      if (eventName === 'call:accept' && current.direction === 'outgoing') {
        stopRingtone();
        setCall({ ...current, phase: 'connecting' });
        const pc = createPeerConnection(current);
        if (localStreamRef.current) {
          for (const track of localStreamRef.current.getTracks()) {
            pc.addTrack(track, localStreamRef.current);
          }
        }
        try {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          sendSignal(
            'call:offer',
            {
              callId: current.callId,
              orderId: current.orderId,
              targetUserId: current.peerUserId,
              mode: current.mode,
            },
            { sdp: offer },
          );
        } catch {
          endCall(true, isArRef.current ? 'تعذر بدء الاتصال' : 'Failed to start call');
        }
      } else if (eventName === 'call:offer') {
        const sdp = (payload.data as { sdp?: RTCSessionDescriptionInit } | undefined)?.sdp;
        const pc = pcRef.current ?? createPeerConnection(current);
        if (sdp) {
          try {
            await pc.setRemoteDescription(new RTCSessionDescription(sdp));
            for (const cand of pendingIceRef.current) {
              await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
            }
            pendingIceRef.current = [];
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            sendSignal(
              'call:answer',
              {
                callId: current.callId,
                orderId: current.orderId,
                targetUserId: current.peerUserId,
                mode: current.mode,
              },
              { sdp: answer },
            );
          } catch {
            endCall(true, isArRef.current ? 'تعذر إتمام الاتصال المرئي/الصوتي' : 'Failed to negotiate incoming call');
          }
        }
      } else if (eventName === 'call:answer') {
        const sdp = (payload.data as { sdp?: RTCSessionDescriptionInit } | undefined)?.sdp;
        const pc = pcRef.current;
        if (pc && sdp) {
          try {
            await pc.setRemoteDescription(new RTCSessionDescription(sdp));
            for (const cand of pendingIceRef.current) {
              await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
            }
            pendingIceRef.current = [];
          } catch {
            endCall(true, isArRef.current ? 'فشل تأكيد جلسة الاتصال' : 'Failed to finalize call connection');
          }
        }
      } else if (eventName === 'call:ice') {
        const candidate = (payload.data as { candidate?: RTCIceCandidateInit } | undefined)?.candidate;
        if (candidate) {
          if (pcRef.current?.remoteDescription) {
            await pcRef.current.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
          } else {
            pendingIceRef.current.push(candidate);
          }
        }
      } else if (eventName === 'call:reject') {
        onToastRef.current?.('info', isArRef.current ? 'تم رفض المكالمة من الطرف الآخر' : 'Call declined');
        endCall(false, isArRef.current ? 'تم رفض المكالمة' : 'Call declined');
      } else if (eventName === 'call:busy') {
        onToastRef.current?.('warning', isArRef.current ? 'الطرف الآخر مشغول في مكالمة أخرى' : 'User is busy on another call');
        endCall(false, isArRef.current ? 'الخط مشغول' : 'Busy');
      } else if (eventName === 'call:end') {
        const msg = isArRef.current
          ? String(payload.messageAr || 'انتهت المكالمة')
          : String(payload.messageEn || 'Call ended');
        if (payload.reason === 'peer_offline') {
          onToastRef.current?.('warning', msg);
        }
        endCall(false, msg);
      } else if (eventName === 'call:toggle_media') {
        const data = payload.data as { muted?: boolean } | undefined;
        if (typeof data?.muted === 'boolean') setPeerMuted(data.muted);
      }
    });
    return () => {
      unsub();
      cleanupMediaAndPc();
    };
  }, [currentUserId, createPeerConnection, endCall, stopRingtone, cleanupMediaAndPc]);

  const toggleMic = () => {
    const next = !micMuted;
    setMicMuted(next);
    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getAudioTracks()) {
        track.enabled = !next;
      }
    }
    if (call) {
      sendSignal(
        'call:toggle_media',
        { callId: call.callId, orderId: call.orderId, targetUserId: call.peerUserId, mode: call.mode },
        { muted: next },
      );
    }
  };

  const toggleCamera = () => {
    const next = !camOff;
    setCamOff(next);
    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getVideoTracks()) {
        track.enabled = !next;
      }
    }
  };

  if (!call) {
    return <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />;
  }

  const mm = String(Math.floor(elapsedSec / 60)).padStart(2, '0');
  const ss = String(elapsedSec % 60).padStart(2, '0');

  return (
    <div
      dir={isAr ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-[80] bg-[#0B0D12]/80 backdrop-blur-md flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t('مكالمة داخلية مشفّرة', 'In-App Encrypted Call')}
    >
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />
      <div className="w-full max-w-md rounded-2xl border-2 border-[#D4AF37]/75 bg-[#111318] text-[#FAF9F7] shadow-2xl overflow-hidden">
        {/* Top bar */}
        <div className="px-5 py-3.5 bg-gradient-to-l from-[#101216] via-[#1B1F27] to-[#261E0D] border-b border-[#D4AF37]/30 flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-bold text-[#E6C65A]">
            {call.mode === 'video' ? <Video className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            <span>{call.mode === 'video' ? t('مكالمة مرئية داخلية', 'In-App Video Call') : t('مكالمة صوتية داخلية', 'In-App Voice Call')}</span>
          </div>
          <span className="font-mono text-[11px] text-stone-300">{call.orderNumber}</span>
        </div>

        {/* Stage */}
        {call.mode === 'video' && call.phase !== 'ringing' && call.phase !== 'ended' ? (
          <div className="relative bg-black h-72 sm:h-80 w-full overflow-hidden">
            <video ref={remoteVideoRef} autoPlay playsInline className="w-full h-full object-cover" />
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              className="absolute bottom-3 end-3 w-24 h-32 rounded-xl object-cover border-2 border-[#D4AF37] bg-stone-900 shadow-lg"
            />
            <div className="absolute top-3 start-3 px-2.5 py-1 rounded-full bg-black/60 text-xs font-mono text-[#E6C65A]">
              {call.phase === 'connected' ? `${mm}:${ss}` : t('جاري الربط...', 'Connecting...')}
            </div>
          </div>
        ) : (
          <div className="px-6 py-10 text-center space-y-3">
            <div className="relative w-20 h-20 mx-auto">
              {(call.phase === 'ringing' || call.phase === 'connecting') && (
                <span className="absolute inset-0 rounded-full bg-[#D4AF37]/25 animate-ping" />
              )}
              <div className="relative w-20 h-20 rounded-full bg-gradient-to-br from-[#D4AF37] to-[#9A7410] text-[#101216] flex items-center justify-center shadow-lg">
                {call.direction === 'incoming' && call.phase === 'ringing' ? (
                  <PhoneIncoming className="w-8 h-8" />
                ) : call.mode === 'video' ? (
                  <Video className="w-8 h-8" />
                ) : (
                  <Phone className="w-8 h-8" />
                )}
              </div>
            </div>
            <h2 className="text-lg font-bold">{call.peerName}</h2>
            <p className="text-xs text-[#D4AF37] font-mono">
              {call.phase === 'connected'
                ? `${mm}:${ss}${peerMuted ? (isAr ? ' · الطرف الآخر كتم الصوت' : ' · Peer muted') : ''}`
                : call.phase === 'ended'
                  ? call.statusText || t('انتهت المكالمة', 'Call ended')
                  : call.direction === 'incoming'
                    ? t('مكالمة واردة داخل التطبيق...', 'Incoming in-app call...')
                    : t('جاري الاتصال داخل التطبيق...', 'Ringing inside the app...')}
            </p>
            <p className="text-[11px] text-stone-400">
              {t('اتصال داخلي آمن بدون إظهار رقم الهاتف', 'Private in-app call — phone numbers stay hidden')}
            </p>
          </div>
        )}

        {/* Controls */}
        <div className="px-5 py-4 bg-[#171B22] border-t border-white/10 flex items-center justify-center gap-3">
          {call.direction === 'incoming' && call.phase === 'ringing' ? (
            <>
              <button
                type="button"
                onClick={handleRejectIncoming}
                className="px-5 py-3 rounded-full bg-red-600 hover:bg-red-700 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                <PhoneOff className="w-4 h-4" />
                <span>{t('رفض', 'Decline')}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleAcceptIncoming()}
                className="px-5 py-3 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                {call.mode === 'video' ? <Video className="w-4 h-4" /> : <Phone className="w-4 h-4" />}
                <span>{t('رد الآن', 'Answer')}</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={toggleMic}
                aria-label={micMuted ? t('تشغيل الميكروفون', 'Unmute') : t('كتم الميكروفون', 'Mute')}
                className={`p-3 rounded-full cursor-pointer transition-colors ${
                  micMuted ? 'bg-amber-600 text-white' : 'bg-white/10 hover:bg-white/20 text-white'
                }`}
              >
                {micMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
              </button>
              {call.mode === 'video' && (
                <button
                  type="button"
                  onClick={toggleCamera}
                  aria-label={camOff ? t('تشغيل الكاميرا', 'Enable camera') : t('إيقاف الكاميرا', 'Disable camera')}
                  className={`p-3 rounded-full cursor-pointer transition-colors ${
                    camOff ? 'bg-amber-600 text-white' : 'bg-white/10 hover:bg-white/20 text-white'
                  }`}
                >
                  {camOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
                </button>
              )}
              <button
                type="button"
                onClick={() => endCall(true, t('تم إنهاء المكالمة', 'Call ended'))}
                aria-label={t('إنهاء المكالمة', 'Hang up')}
                className="px-5 py-3 rounded-full bg-red-600 hover:bg-red-700 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                <PhoneOff className="w-4 h-4" />
                <span>{t('إنهاء', 'End')}</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
