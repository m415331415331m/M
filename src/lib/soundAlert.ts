export type SoundAlertKind = 'order' | 'success' | 'alert';

const SOUND_MUTED_KEY = 'wesal_sound_muted';

export function isSoundMuted(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(SOUND_MUTED_KEY) === '1';
  } catch {
    return false;
  }
}

export function setSoundMuted(muted: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SOUND_MUTED_KEY, muted ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

/**
 * Plays a short, pleasant Web Audio chime without loading external audio files.
 * Safe under offline mode and gracefully ignored if blocked before user gesture.
 */
export function playNotificationChime(kind: SoundAlertKind = 'order'): void {
  if (typeof window === 'undefined' || isSoundMuted()) return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes: Array<{ freq: number; start: number; dur: number; peak: number }> =
      kind === 'order'
        ? [
            { freq: 659.25, start: 0, dur: 0.14, peak: 0.055 },
            { freq: 880, start: 0.11, dur: 0.22, peak: 0.06 },
          ]
        : kind === 'success'
          ? [{ freq: 783.99, start: 0, dur: 0.13, peak: 0.04 }]
          : [{ freq: 392, start: 0, dur: 0.16, peak: 0.045 }];

    for (const n of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(n.freq, now + n.start);
      gain.gain.setValueAtTime(0.0001, now + n.start);
      gain.gain.exponentialRampToValueAtTime(n.peak, now + n.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + n.start);
      osc.stop(now + n.start + n.dur + 0.02);
    }

    window.setTimeout(() => {
      ctx.close().catch(() => {});
    }, 600);
  } catch {
    // ignore autoplay restriction errors
  }
}
