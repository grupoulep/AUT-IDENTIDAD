import type { AdminSession } from '../types/kyc';

/**
 * Configuración de acceso administrativo.
 * En el backend (`server.ts`) las credenciales pueden sobrescribirse mediante
 * variables de entorno `ADMIN_EMAIL` y `ADMIN_PASSWORD`.
 */
const ADMIN_PROFILE = {
  email: 'fundacionulep@gmail.com',
  name: 'Fundación ULEP',
  role: 'Administrador de Cumplimiento KYC',
} as const;

const FALLBACK_PASSWORD_SALT = 'ulep-kyc-v1:';
const FALLBACK_PASSWORD_HASH =
  'c4268e2f3e6c55357ddb7edad3a9d6bb21334aa6e34c76d309f5c45dd003c95f';

const SESSION_STORAGE_KEY = 'veriguard_kyc_admin_session_v1';
const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export interface LoginResult {
  success: boolean;
  session?: AdminSession;
  error?: string;
}

function persistSession(session: AdminSession, rememberSession: boolean): void {
  try {
    if (rememberSession) {
      window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
    } else {
      window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
      window.localStorage.removeItem(SESSION_STORAGE_KEY);
    }
  } catch {
    // Si el almacenamiento está restringido, la sesión permanece activa en memoria
  }
}

export async function loginAdmin(
  emailInput: string,
  passwordInput: string,
  rememberSession: boolean
): Promise<LoginResult> {
  const email = emailInput.trim().toLowerCase();

  try {
    const response = await fetch(`${API_BASE}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: passwordInput }),
    });

    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const payload = (await response.json()) as { session?: AdminSession; error?: string };
      if (!response.ok || !payload.session) {
        return {
          success: false,
          error:
            payload.error ||
            'Credenciales incorrectas. Verifica el correo electrónico y la contraseña.',
        };
      }
      persistSession(payload.session, rememberSession);
      return { success: true, session: payload.session };
    }
  } catch {
    // Fallback local si la aplicación se ejecuta como sitio estático sin backend Express
  }

  const candidateHash = await sha256Hex(`${FALLBACK_PASSWORD_SALT}${passwordInput}`);
  const isValid =
    email === ADMIN_PROFILE.email.toLowerCase() && candidateHash === FALLBACK_PASSWORD_HASH;

  if (!isValid) {
    return {
      success: false,
      error: 'Credenciales incorrectas. Verifica el correo electrónico y la contraseña.',
    };
  }

  const randomBytes = new Uint8Array(24);
  crypto.getRandomValues(randomBytes);
  const localToken = Array.from(randomBytes, (b) => b.toString(16).padStart(2, '0')).join('');

  const session: AdminSession = {
    email: ADMIN_PROFILE.email,
    name: ADMIN_PROFILE.name,
    role: ADMIN_PROFILE.role,
    authenticatedAt: new Date().toISOString(),
    accessToken: `local_${localToken}`,
  };

  persistSession(session, rememberSession);
  return { success: true, session };
}

export function getStoredAdminSession(): AdminSession | null {
  try {
    const raw =
      window.localStorage.getItem(SESSION_STORAGE_KEY) ||
      window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AdminSession;
    if (!parsed?.email || !parsed?.accessToken) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function getStoredAccessToken(): string | null {
  return getStoredAdminSession()?.accessToken ?? null;
}

export async function verifyStoredAdminSession(): Promise<AdminSession | null> {
  const stored = getStoredAdminSession();
  if (!stored) return null;

  try {
    const res = await fetch(`${API_BASE}/api/auth/me`, {
      headers: { Authorization: `Bearer ${stored.accessToken}` },
    });
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      if (res.status === 401) {
        logoutAdmin();
        return null;
      }
      if (res.ok) {
        const data = (await res.json()) as { session?: AdminSession };
        return data.session ?? stored;
      }
    }
  } catch {
    // Modo estático sin backend disponible
  }

  return stored;
}

export function logoutAdmin(): void {
  const token = getStoredAccessToken();
  if (token) {
    fetch(`${API_BASE}/api/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => {
      // Ignorar si el backend no está disponible
    });
  }
  try {
    window.localStorage.removeItem(SESSION_STORAGE_KEY);
    window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // Ignorar error de limpieza de almacenamiento
  }
}
