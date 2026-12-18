import type { CameraPermissionState, VerificationMetadata } from '../types/kyc';

function detectOperatingSystem(ua: string): string {
  if (/Windows NT 10\.0/.test(ua)) return 'Windows 10 / 11';
  if (/Windows NT 6\.3/.test(ua)) return 'Windows 8.1';
  if (/Windows/.test(ua)) return 'Windows';
  if (/Android\s+([\d.]+)/.test(ua)) {
    const match = ua.match(/Android\s+([\d.]+)/);
    return match ? `Android ${match[1]}` : 'Android';
  }
  if (/iPhone|iPad|iPod/.test(ua)) {
    const match = ua.match(/OS\s+([\d_]+)/);
    return match ? `iOS ${match[1].replace(/_/g, '.')}` : 'iOS';
  }
  if (/Mac OS X\s+([\d_]+)/.test(ua)) {
    const match = ua.match(/Mac OS X\s+([\d_]+)/);
    return match ? `macOS ${match[1].replace(/_/g, '.')}` : 'macOS';
  }
  if (/CrOS/.test(ua)) return 'ChromeOS';
  if (/Linux/.test(ua)) return 'Linux';
  return 'Sistema desconocido';
}

function detectBrowser(ua: string): string {
  if (/Edg\/([\d.]+)/.test(ua)) {
    const m = ua.match(/Edg\/([\d.]+)/);
    return `Microsoft Edge ${m?.[1]?.split('.')[0] ?? ''}`.trim();
  }
  if (/OPR\/([\d.]+)/.test(ua)) {
    const m = ua.match(/OPR\/([\d.]+)/);
    return `Opera ${m?.[1]?.split('.')[0] ?? ''}`.trim();
  }
  if (/Chrome\/([\d.]+)/.test(ua) && !/Chromium/.test(ua)) {
    const m = ua.match(/Chrome\/([\d.]+)/);
    return `Google Chrome ${m?.[1]?.split('.')[0] ?? ''}`.trim();
  }
  if (/Firefox\/([\d.]+)/.test(ua)) {
    const m = ua.match(/Firefox\/([\d.]+)/);
    return `Mozilla Firefox ${m?.[1]?.split('.')[0] ?? ''}`.trim();
  }
  if (/Safari\/([\d.]+)/.test(ua) && /Version\/([\d.]+)/.test(ua)) {
    const m = ua.match(/Version\/([\d.]+)/);
    return `Safari ${m?.[1] ?? ''}`.trim();
  }
  return 'Navegador web estándar';
}

function detectDeviceType(ua: string): 'Móvil' | 'Tablet' | 'Escritorio' {
  if (/iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(ua)) {
    return 'Tablet';
  }
  if (/Mobile|iPhone|iPod|Android|BlackBerry|IEMobile|Opera Mini/i.test(ua)) {
    return 'Móvil';
  }
  return 'Escritorio';
}

export async function fetchPublicIp(): Promise<{ ip: string; source: 'ipify' | 'fallback' }> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 5000);

  try {
    const response = await fetch('https://api.ipify.org?format=json', {
      method: 'GET',
      signal: controller.signal,
    });
    window.clearTimeout(timeoutId);

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const data = (await response.json()) as { ip?: string };
    if (data.ip && typeof data.ip === 'string') {
      return { ip: data.ip, source: 'ipify' };
    }
    throw new Error('Respuesta IP sin formato válido');
  } catch {
    window.clearTimeout(timeoutId);
    return {
      ip: 'No disponible (red restringida o sin salida externa)',
      source: 'fallback',
    };
  }
}

export function createInitialMetadata(): VerificationMetadata {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const tz =
    typeof Intl !== 'undefined'
      ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
      : 'UTC';
  const lang = typeof navigator !== 'undefined' ? navigator.language || 'es' : 'es';
  const screenRes =
    typeof window !== 'undefined'
      ? `${window.screen.width} × ${window.screen.height} px`
      : 'Desconocida';
  const viewportSize =
    typeof window !== 'undefined'
      ? `${window.innerWidth} × ${window.innerHeight} px`
      : 'Desconocida';

  return {
    publicIp: 'Consultando...',
    ipSource: 'fallback',
    timezone: tz,
    language: lang,
    operatingSystem: detectOperatingSystem(ua),
    browser: detectBrowser(ua),
    deviceType: detectDeviceType(ua),
    userAgent: ua,
    screenResolution: screenRes,
    viewportSize,
    openedAt: new Date().toISOString(),
    cameraPermission: 'prompt',
    stepTimestamps: {},
  };
}

export async function queryCameraPermissionState(): Promise<CameraPermissionState> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return 'unavailable';
  }
  try {
    if ('permissions' in navigator && navigator.permissions?.query) {
      const result = await navigator.permissions.query({
        name: 'camera' as PermissionName,
      });
      if (result.state === 'granted' || result.state === 'denied' || result.state === 'prompt') {
        return result.state;
      }
    }
  } catch {
    // Safari y algunos navegadores no soportan permissions.query({ name: 'camera' })
  }
  return 'prompt';
}

export function formatDateTimeEs(isoDate?: string): string {
  if (!isoDate) return '—';
  try {
    const date = new Date(isoDate);
    return new Intl.DateTimeFormat('es-ES', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(date);
  } catch {
    return isoDate;
  }
}

export function formatShortDateEs(isoDate?: string): string {
  if (!isoDate) return '—';
  try {
    const date = new Date(isoDate);
    return new Intl.DateTimeFormat('es-ES', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date);
  } catch {
    return isoDate;
  }
}

export function formatDurationSeconds(seconds?: number): string {
  if (seconds === undefined || seconds === null || Number.isNaN(seconds)) return '—';
  const rounded = Math.max(0, Math.round(seconds));
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  if (mins === 0) return `${secs} s`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hours > 0) return `${hours} h ${remMins} min ${secs} s`;
  return `${mins} min ${secs} s`;
}

export function formatCountdownMs(remainingMs: number): string {
  if (remainingMs <= 0) return '00:00:00';
  const totalSeconds = Math.floor(remainingMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
}

export function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export function translateCameraPermission(state: CameraPermissionState): string {
  switch (state) {
    case 'granted':
      return 'Concedido';
    case 'denied':
      return 'Bloqueado por el usuario';
    case 'prompt':
      return 'Pendiente de autorización';
    case 'unavailable':
      return 'Hardware o API no disponible';
    case 'fallback_simulated':
      return 'Modo simulación sin cámara física';
    default:
      return state;
  }
}
