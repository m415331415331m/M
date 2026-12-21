import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform, Vibration } from 'react-native';

export type AlertKind = 'offer' | 'alarm' | 'message' | 'status';

const MUTE_KEY = 'wesal_customer_sound_muted';
let cachedMuted: boolean | null = null;
let sharedAudioCtx: AudioContext | null = null;

function playWebChime(kind: AlertKind) {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  try {
    const AudioCtor =
      (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext })
        .AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return;
    if (!sharedAudioCtx) sharedAudioCtx = new AudioCtor();
    const ctx = sharedAudioCtx;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;
    const notes =
      kind === 'alarm'
        ? [880, 660, 880, 987.77]
        : kind === 'offer'
          ? [659.25, 880, 1046.5]
          : kind === 'message'
            ? [783.99, 987.77]
            : [587.33, 783.99];

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = kind === 'alarm' ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.11);
      gain.gain.setValueAtTime(0.001, now + idx * 0.11);
      gain.gain.exponentialRampToValueAtTime(kind === 'alarm' ? 0.16 : 0.11, now + idx * 0.11 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.11 + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.11);
      osc.stop(now + idx * 0.11 + 0.26);
    });
  } catch {
    // Ignore audio focus restrictions
  }
}

export async function isAlertSoundMuted(): Promise<boolean> {
  if (cachedMuted !== null) return cachedMuted;
  try {
    const val = await AsyncStorage.getItem(MUTE_KEY);
    cachedMuted = val === '1';
  } catch {
    cachedMuted = false;
  }
  return cachedMuted;
}

export async function setAlertSoundMuted(muted: boolean): Promise<void> {
  cachedMuted = muted;
  try {
    await AsyncStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  } catch {
    // Ignore storage quota errors
  }
}

export async function triggerAlertFeedback(kind: AlertKind): Promise<void> {
  const muted = await isAlertSoundMuted();
  if (muted) return;

  if (Platform.OS !== 'web') {
    try {
      if (kind === 'alarm') {
        Vibration.vibrate([0, 220, 110, 260, 110, 280]);
      } else if (kind === 'offer') {
        Vibration.vibrate([0, 180, 90, 220]);
      } else if (kind === 'message') {
        Vibration.vibrate([0, 110, 60, 110]);
      } else {
        Vibration.vibrate(95);
      }
    } catch {
      // Ignore devices without vibrator hardware
    }
  } else {
    playWebChime(kind);
  }
}
