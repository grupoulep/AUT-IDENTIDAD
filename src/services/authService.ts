import type { AdminSession } from '../types/kyc';

/**
 * Credenciales de acceso inicial para entorno de demostración.
 * En el backend (`server.ts`) se pueden sobrescribir mediante variables de entorno:
 * `ADMIN_EMAIL` y `ADMIN_PASSWORD`.
 */
export const DEMO_ADMIN_CREDENTIALS = {
  email: 'admin@sistema.com',
  password: 'Admin2026*',
  name: 'Auditor Principal',
  role: 'Administrador de Cumplimiento KYC',
} as const;

const SESSION_STORAGE_KEY = 'veriguard_kyc_admin_session_v1';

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
    const response = await fetch('/api/auth/login', {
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

  const isValid =
    email === DEMO_ADMIN_CREDENTIALS.email.toLowerCase() &&
    passwordInput === DEMO_ADMIN_CREDENTIALS.password;

  if (!isValid) {
    return {
      success: false,
      error: 'Credenciales incorrectas. Verifica el correo electrónico y la contraseña.',
    };
  }

  const randomBytes = new Uint8Array(24);
  crypto.getRandomValues(randomBytes);
  const demoToken = Array.from(randomBytes, (b) => b.toString(16).padStart(2, '0')).join('');

  const session: AdminSession = {
    email: DEMO_ADMIN_CREDENTIALS.email,
    name: DEMO_ADMIN_CREDENTIALS.name,
    role: DEMO_ADMIN_CREDENTIALS.role,
    authenticatedAt: new Date().toISOString(),
    accessToken: `local_${demoToken}`,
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
    const res = await fetch('/api/auth/me', {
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
    fetch('/api/auth/logout', {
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
