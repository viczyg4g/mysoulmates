/**
 * Quiet tap feedback for the bottom navigation.
 *
 * The tick is synthesised, so it needs no asset and no network. Volume is very
 * low. The phone's own media volume and silent switch still apply, and Android
 * gets an 8 ms buzz.
 */

type AudioContextCtor = typeof AudioContext;

let context: AudioContext | null = null;

function audioContext(): AudioContext | null {
  try {
    const Ctor: AudioContextCtor | undefined =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext;
    if (!Ctor) return null;
    if (!context) context = new Ctor();
    if (context.state === 'suspended') void context.resume();
    return context;
  } catch {
    return null;
  }
}

/** One short, soft tick. Called from a tap, so the browser allows audio. */
export function playTabTapSound(): void {
  const audio = audioContext();
  if (!audio) return;
  try {
    const now = audio.currentTime;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(620, now);
    oscillator.frequency.exponentialRampToValueAtTime(430, now + 0.05);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.045, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
    oscillator.connect(gain);
    gain.connect(audio.destination);
    oscillator.start(now);
    oscillator.stop(now + 0.09);
  } catch {
    /* Sound is a nicety; never break navigation for it. */
  }
}

/** Light Android haptic. Browsers without vibration ignore it. */
export function vibrateTabTap(): void {
  try {
    navigator.vibrate?.(9);
  } catch {
    /* Ignore. */
  }
}
