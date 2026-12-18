import React, { useState } from 'react';
import { Eye, EyeOff, Lock, ArrowRight, AlertCircle } from 'lucide-react';
import { DEMO_ADMIN_CREDENTIALS, loginAdmin } from '../../services/authService';
import type { AdminSession } from '../../types/kyc';
import { BrandLogo } from '../BrandLogo';

interface LoginScreenProps {
  onLoginSuccess: (session: AdminSession) => void;
}

export function LoginScreen({ onLoginSuccess }: LoginScreenProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberSession, setRememberSession] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!email.trim() || !password) {
      setError('Ingresa tu correo electrónico y contraseña para continuar.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await loginAdmin(email, password, rememberSession);
      if (result.success && result.session) {
        onLoginSuccess(result.session);
      } else {
        setError(result.error || 'No se pudo iniciar sesión.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleFillDemo = () => {
    setEmail(DEMO_ADMIN_CREDENTIALS.email);
    setPassword(DEMO_ADMIN_CREDENTIALS.password);
    setError(null);
  };

  return (
    <div className="min-h-screen bg-[#F4F8FF] flex flex-col justify-between px-4 py-6 sm:px-6 lg:px-8">
      <div className="w-full max-w-6xl mx-auto flex items-center justify-between bg-white border border-blue-100 rounded-xl px-5 py-3">
        <BrandLogo size="md" />
        <span className="text-xs font-medium text-[#0033A0] whitespace-nowrap">
          Acceso restringido a auditores
        </span>
      </div>

      <main className="w-full max-w-[440px] mx-auto my-auto py-8">
        <div className="bg-white border border-blue-100 rounded-2xl p-6 sm:p-8 shadow-xs">
          <div className="mb-7 text-center flex flex-col items-center">
            <BrandLogo size="lg" className="mb-4" />
            <div className="flex items-center gap-1.5 text-xs font-medium text-[#0033A0] mb-1.5">
              <Lock className="w-3.5 h-3.5" />
              <span>Consola de Administración KYC</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-[#0B1F4B]">
              Iniciar sesión
            </h1>
            <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
              Accede al panel de gestión y auditoría de verificaciones de identidad.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5" noValidate>
            <div>
              <label
                htmlFor="admin-email"
                className="block text-sm font-medium text-[#0B1F4B] mb-1.5"
              >
                Correo electrónico
              </label>
              <input
                id="admin-email"
                type="email"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@sistema.com"
                className="w-full h-11 px-3.5 rounded-lg border border-blue-200 bg-white text-sm text-[#0B1F4B] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0033A0]/20 focus:border-[#0033A0] transition-colors"
              />
            </div>

            <div>
              <label
                htmlFor="admin-password"
                className="block text-sm font-medium text-[#0B1F4B] mb-1.5"
              >
                Contraseña
              </label>
              <div className="relative">
                <input
                  id="admin-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Ingresa tu contraseña"
                  className="w-full h-11 pl-3.5 pr-11 rounded-lg border border-blue-200 bg-white text-sm text-[#0B1F4B] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0033A0]/20 focus:border-[#0033A0] transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                  className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-500 hover:text-[#0033A0] transition-colors focus-visible:outline-none focus-visible:text-[#0033A0]"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between pt-0.5">
              <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberSession}
                  onChange={(e) => setRememberSession(e.target.checked)}
                  className="w-4 h-4 rounded border-blue-300 text-[#0033A0] focus:ring-[#0033A0]"
                />
                <span className="text-sm text-slate-600">Mantener sesión iniciada</span>
              </label>
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2.5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800"
              >
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-11 px-4 rounded-lg bg-[#0033A0] text-white text-sm font-semibold hover:bg-[#00267A] active:scale-[0.99] disabled:opacity-60 transition-all flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <span>{submitting ? 'Verificando acceso...' : 'Ingresar al panel'}</span>
              {!submitting && <ArrowRight className="w-4 h-4" />}
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-blue-100">
            <div className="flex items-start justify-between gap-3">
              <div className="text-xs text-slate-500 space-y-1">
                <p className="font-medium text-[#0B1F4B]">Entorno de demostración</p>
                <p className="font-mono text-slate-600">
                  {DEMO_ADMIN_CREDENTIALS.email} / {DEMO_ADMIN_CREDENTIALS.password}
                </p>
              </div>
              <button
                type="button"
                onClick={handleFillDemo}
                className="px-3 py-1.5 text-xs font-medium text-[#0033A0] hover:bg-blue-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Completar datos
              </button>
            </div>
          </div>
        </div>
      </main>

      <footer className="w-full max-w-6xl mx-auto text-center text-xs text-slate-500">
        Fundación ULEP · Validación documental y registro biométrico auditable
      </footer>
    </div>
  );
}
