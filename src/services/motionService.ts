/**
 * Detecção local de movimento para start-on-motion e auto-pausa no navegador.
 * Usa jerk do acelerômetro quando disponível; o chamador decide a histerese.
 */
export type MotionKind = 'moving' | 'stationary' | 'unknown';

export interface MotionEvent {
  kind: MotionKind;
  jerk: number;
  timestamp: number;
}

type MotionListener = (event: MotionEvent) => void;

const RUNNING_JERK_THRESHOLD = 0.7;
const STATIONARY_JERK_THRESHOLD = 0.25;
const SMOOTHING_ALPHA = 0.35;

interface DeviceMotionEventWithPermission extends DeviceMotionEvent {
  requestPermission?: () => Promise<PermissionState>;
}

type DeviceMotionEventConstructorWithPermission = typeof DeviceMotionEvent & {
  requestPermission?: () => Promise<PermissionState>;
};

function accelerationMagnitude(event: DeviceMotionEvent): number | null {
  const acc = event.acceleration ?? event.accelerationIncludingGravity;
  if (!acc) return null;
  const x = Number(acc.x);
  const y = Number(acc.y);
  const z = Number(acc.z);
  if (![x, y, z].every(Number.isFinite)) return null;
  return Math.sqrt(x * x + y * y + z * z);
}

class MotionService {
  private listener: ((event: DeviceMotionEvent) => void) | null = null;

  isSupported(): boolean {
    return typeof window !== 'undefined' && 'DeviceMotionEvent' in window;
  }

  async requestPermission(): Promise<boolean> {
    if (!this.isSupported()) return false;
    try {
      const ctor = (window as unknown as { DeviceMotionEvent?: DeviceMotionEventConstructorWithPermission })
        .DeviceMotionEvent;
      if (typeof ctor?.requestPermission === 'function') {
        return (await ctor.requestPermission()) === 'granted';
      }
      return true;
    } catch {
      return false;
    }
  }

  start(onEvent: MotionListener): boolean {
    if (!this.isSupported()) return false;
    this.stop();

    let lastMagnitude: number | null = null;
    let smoothedJerk = 0;
    let lastEmitTs = 0;
    this.listener = (nativeEvent: DeviceMotionEventWithPermission) => {
      const magnitude = accelerationMagnitude(nativeEvent);
      if (magnitude == null) return;
      const rawJerk = lastMagnitude == null ? 0 : Math.abs(magnitude - lastMagnitude);
      lastMagnitude = magnitude;
      smoothedJerk = smoothedJerk * (1 - SMOOTHING_ALPHA) + rawJerk * SMOOTHING_ALPHA;

      const kind: MotionKind =
        smoothedJerk >= RUNNING_JERK_THRESHOLD
          ? 'moving'
          : smoothedJerk <= STATIONARY_JERK_THRESHOLD
            ? 'stationary'
            : 'unknown';
      const now = Date.now();
      // Mesma cadência do detector nativo analisado: uma decisão a cada 500 ms.
      if (now - lastEmitTs < 500) return;
      lastEmitTs = now;
      onEvent({ kind, jerk: smoothedJerk, timestamp: now });
    };

    window.addEventListener('devicemotion', this.listener, { passive: true });
    return true;
  }

  stop(): void {
    if (this.listener && typeof window !== 'undefined') {
      window.removeEventListener('devicemotion', this.listener);
    }
    this.listener = null;
  }
}

export const motionService = new MotionService();
