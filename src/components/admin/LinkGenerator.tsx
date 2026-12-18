import React, { useEffect, useMemo, useState } from 'react';
import {
  Link2,
  Copy,
  Check,
  Clock,
  Ban,
  ExternalLink,
  Shield,
  AlertCircle,
} from 'lucide-react';
import type { CreateLinkInput, VerificationRecord } from '../../types/kyc';
import {
  buildPublicVerificationUrl,
  resolveEffectiveStatus,
} from '../../services/storageService';
import { formatCountdownMs, formatDateTimeEs } from '../../services/metadataService';

interface LinkGeneratorProps {
  adminEmail: string;
  records: VerificationRecord[];
  onCreateLink: (input: CreateLinkInput) => Promise<VerificationRecord>;
  onRevokeLink: (id: string) => Promise<void>;
  onOpenPublicRoute: (token: string) => void;
}

const VALIDITY_PRESETS: Array<{ label: string; minutes: number }> = [
  { label: '15 min', minutes: 15 },
  { label: '1 hora', minutes: 60 },
  { label: '6 horas', minutes: 360 },
  { label: '24 horas', minutes: 1440 },
];

export function LinkGenerator({
  adminEmail,
  records,
  onCreateLink,
  onRevokeLink,
  onOpenPublicRoute,
}: LinkGeneratorProps) {
  const [caseName, setCaseName] = useState('');
  const [expectedDocumentNumber, setExpectedDocumentNumber] = useState('');
  const [validityMode, setValidityMode] = useState<'preset' | 'custom'>('preset');
  const [selectedMinutes, setSelectedMinutes] = useState<number>(60);
  const [customMinutes, setCustomMinutes] = useState<string>('45');
  const [singleUse, setSingleUse] = useState(true);

  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [latestCreatedId, setLatestCreatedId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Contador regresivo en tiempo real cada segundo
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const latestCreated = useMemo(() => {
    if (!latestCreatedId) return null;
    return records.find((r) => r.id === latestCreatedId) ?? null;
  }, [records, latestCreatedId]);

  const activePendingLinks = useMemo(() => {
    return records.filter((rec) => resolveEffectiveStatus(rec, nowMs) === 'pending');
  }, [records, nowMs]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedName = caseName.trim();
    if (!trimmedName) {
      setFormError('Ingresa el nombre o referencia del usuario/caso.');
      return;
    }

    const minutes =
      validityMode === 'custom' ? Number.parseInt(customMinutes, 10) : selectedMinutes;

    if (Number.isNaN(minutes) || minutes < 1 || minutes > 43200) {
      setFormError('La vigencia debe ser un número entero entre 1 y 43.200 minutos (30 días).');
      return;
    }

    setCreating(true);
    try {
      const created = await onCreateLink({
        caseName: trimmedName,
        expectedDocumentNumber: expectedDocumentNumber.trim() || undefined,
        validityMinutes: minutes,
        singleUse,
        createdBy: adminEmail,
      });
      setLatestCreatedId(created.id);
      setCaseName('');
      setExpectedDocumentNumber('');
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'No se pudo generar el enlace de verificación.'
      );
    } finally {
      setCreating(false);
    }
  };

  const handleCopy = async (record: VerificationRecord) => {
    const url = buildPublicVerificationUrl(record.token);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(record.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === record.id ? null : prev)), 2200);
    } catch {
      // Ignorar si clipboard falla en contexto restringido
    }
  };

  const handleRevoke = async (id: string) => {
    await onRevokeLink(id);
    setConfirmRevokeId(null);
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Formulario Generador */}
      <section className="xl:col-span-5 bg-white border border-blue-100 rounded-xl p-6">
        <div className="mb-6">
          <h2 className="text-base font-semibold text-[#0B1F4B]">
            Nueva solicitud de verificación
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Genera un token criptográfico con expiración controlada para validar identidad y rostro.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5" noValidate>
          <div>
            <label
              htmlFor="case-name"
              className="block text-sm font-medium text-[#0B1F4B] mb-1.5"
            >
              Nombre o referencia del usuario / caso *
            </label>
            <input
              id="case-name"
              type="text"
              value={caseName}
              onChange={(e) => setCaseName(e.target.value)}
              placeholder="Ej. María Fernanda López — Caso #KYC-2048"
              className="w-full h-10 px-3.5 rounded-lg border border-blue-200 bg-white text-sm text-[#0B1F4B] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0033A0]/20 focus:border-[#0033A0] transition-colors"
            />
          </div>

          <div>
            <label
              htmlFor="expected-doc"
              className="block text-sm font-medium text-[#0B1F4B] mb-1.5"
            >
              Número de documento esperado{' '}
              <span className="text-slate-400 font-normal">(opcional)</span>
            </label>
            <input
              id="expected-doc"
              type="text"
              value={expectedDocumentNumber}
              onChange={(e) => setExpectedDocumentNumber(e.target.value)}
              placeholder="Ej. 1.098.765.432"
              className="w-full h-10 px-3.5 rounded-lg border border-blue-200 bg-white text-sm font-mono text-[#0B1F4B] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0033A0]/20 focus:border-[#0033A0] transition-colors"
            />
            <p className="mt-1 text-xs text-slate-500">
              Se mostrará al auditor junto a la foto de la cédula para cotejo visual rápido.
            </p>
          </div>

          <div>
            <span className="block text-sm font-medium text-[#0B1F4B] mb-2">
              Tiempo de vigencia
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {VALIDITY_PRESETS.map((preset) => {
                const active =
                  validityMode === 'preset' && selectedMinutes === preset.minutes;
                return (
                  <button
                    key={preset.minutes}
                    type="button"
                    onClick={() => {
                      setValidityMode('preset');
                      setSelectedMinutes(preset.minutes);
                    }}
                    className={`h-9 px-2.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-[#0033A0] text-white border-[#0033A0]'
                        : 'bg-white text-[#0B1F4B] border-blue-200 hover:border-[#0033A0] hover:bg-blue-50'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setValidityMode('custom')}
                className={`h-9 px-2.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                  validityMode === 'custom'
                    ? 'bg-[#0033A0] text-white border-[#0033A0]'
                    : 'bg-white text-[#0B1F4B] border-blue-200 hover:border-[#0033A0] hover:bg-blue-50'
                }`}
              >
                Personalizado
              </button>
            </div>

            {validityMode === 'custom' && (
              <div className="mt-3 flex items-center gap-2.5">
                <input
                  type="number"
                  min={1}
                  max={43200}
                  value={customMinutes}
                  onChange={(e) => setCustomMinutes(e.target.value)}
                  aria-label="Minutos personalizados de vigencia"
                  className="w-32 h-10 px-3 rounded-lg border border-blue-200 text-sm font-mono tabular-nums text-[#0B1F4B] focus:outline-none focus:ring-2 focus:ring-[#0033A0]/20 focus:border-[#0033A0]"
                />
                <span className="text-sm text-slate-600">minutos de vigencia</span>
              </div>
            )}
          </div>

          <div className="pt-1">
            <label className="flex items-start gap-3 p-3.5 rounded-lg border border-blue-100 bg-[#F8FBFF] cursor-pointer">
              <input
                type="checkbox"
                checked={singleUse}
                onChange={(e) => setSingleUse(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded border-blue-300 text-[#0033A0] focus:ring-[#0033A0]"
              />
              <div className="text-sm">
                <span className="font-medium text-[#0B1F4B] block">
                  Enlace de uso único
                </span>
                <span className="text-xs text-slate-600">
                  Se invalida automáticamente en cuanto el usuario completa y envía su verificación.
                </span>
              </div>
            </label>
          </div>

          {formError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800"
            >
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={creating}
            className="w-full h-11 px-4 rounded-lg bg-[#0033A0] text-white text-sm font-semibold hover:bg-[#00267A] active:scale-[0.99] disabled:opacity-60 transition-all flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
          >
            <Link2 className="w-4 h-4" />
            <span>{creating ? 'Generando token seguro...' : 'Generar enlace de verificación'}</span>
          </button>
        </form>
      </section>

      {/* Enlace recién generado + Enlaces activos con cuenta regresiva */}
      <div className="xl:col-span-7 space-y-6">
        {latestCreated && (
          <section className="bg-white border border-[#0033A0]/30 rounded-xl p-6">
            {(() => {
              const status = resolveEffectiveStatus(latestCreated, nowMs);
              const remainingMs = Math.max(
                0,
                new Date(latestCreated.expiresAt).getTime() - nowMs
              );
              const fullUrl = buildPublicVerificationUrl(latestCreated.token);

              return (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100">
                    <div>
                      <div className="flex items-center gap-2 text-xs font-medium text-blue-700 mb-1">
                        <Shield className="w-3.5 h-3.5" />
                        <span>Enlace listo para compartir</span>
                      </div>
                      <h3 className="text-base font-semibold text-slate-900">
                        {latestCreated.caseName}
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {latestCreated.expectedDocumentNumber
                          ? `Documento esperado: ${latestCreated.expectedDocumentNumber} · `
                          : ''}
                        {latestCreated.singleUse ? 'Uso único' : 'Múltiples envíos'}
                      </p>
                    </div>

                    <div className="text-right">
                      <span className="text-xs text-slate-500 block">Tiempo restante</span>
                      {status === 'pending' ? (
                        <span className="text-xl font-bold font-mono tabular-nums text-[#0033A0]">
                          {formatCountdownMs(remainingMs)}
                        </span>
                      ) : (
                        <span className="text-sm font-semibold text-slate-500">
                          {status === 'revoked'
                            ? 'Revocado manualmente'
                            : status === 'expired'
                              ? 'Expirado'
                              : 'Completado'}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="mt-4">
                    <label className="block text-xs font-medium text-slate-500 mb-1.5">
                      URL pública de verificación
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        readOnly
                        value={fullUrl}
                        onFocus={(e) => e.currentTarget.select()}
                        className="flex-1 h-10 px-3 rounded-lg border border-blue-200 bg-[#F8FBFF] font-mono text-xs text-[#0B1F4B] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => handleCopy(latestCreated)}
                        className="h-10 px-4 rounded-lg bg-[#0033A0] text-white text-xs font-semibold hover:bg-[#00267A] transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {copiedId === latestCreated.id ? (
                          <>
                            <Check className="w-4 h-4 text-emerald-400" />
                            <span>Enlace copiado</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-4 h-4" />
                            <span>Copiar enlace</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="mt-4 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs text-slate-500 font-mono tabular-nums">
                      Expira: {formatDateTimeEs(latestCreated.expiresAt)}
                    </span>

                    <div className="flex items-center gap-2">
                      {status === 'pending' && (
                        <>
                          <button
                            type="button"
                            onClick={() => onOpenPublicRoute(latestCreated.token)}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>Abrir enlace</span>
                          </button>

                          {confirmRevokeId === latestCreated.id ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleRevoke(latestCreated.id)}
                                className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-medium hover:bg-red-700 cursor-pointer"
                              >
                                Confirmar revocación
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmRevokeId(null)}
                                className="px-2.5 py-1.5 text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
                              >
                                Cancelar
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmRevokeId(latestCreated.id)}
                              className="px-3 py-1.5 rounded-lg border border-red-200 text-red-700 text-xs font-medium hover:bg-red-50 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                            >
                              <Ban className="w-3.5 h-3.5" />
                              <span>Revocar enlace</span>
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </>
              );
            })()}
          </section>
        )}

        {/* Lista de Enlaces Activos */}
        <section className="bg-white border border-blue-100 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-blue-100 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-[#0B1F4B]">
                Enlaces vigentes ({activePendingLinks.length})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Contadores activos en tiempo real. Puedes revocar cualquier token al instante.
              </p>
            </div>
          </div>

          {activePendingLinks.length === 0 ? (
            <div className="px-6 py-10 text-center">
              <Clock className="w-6 h-6 text-[#5AA9FF] mx-auto mb-2.5" />
              <p className="text-sm font-medium text-[#0B1F4B]">No hay enlaces pendientes activos</p>
              <p className="text-xs text-slate-500 mt-1">
                Los enlaces que generes aparecerán aquí con su cuenta regresiva hasta ser usados o
                revocados.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {activePendingLinks.map((rec) => {
                const remainingMs = Math.max(0, new Date(rec.expiresAt).getTime() - nowMs);
                const isLowTime = remainingMs < 5 * 60_000;
                return (
                  <div
                    key={rec.id}
                    className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">
                        {rec.caseName}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 font-mono">
                        <span>/verificar/{rec.token.slice(0, 10)}...</span>
                        <span aria-hidden="true">·</span>
                        <span>{rec.singleUse ? 'Uso único' : 'Múltiple'}</span>
                        {rec.expectedDocumentNumber && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Doc: {rec.expectedDocumentNumber}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right">
                        <span className="text-[11px] text-slate-400 block">Restante</span>
                        <span
                          className={`text-sm font-semibold font-mono tabular-nums ${
                            isLowTime ? 'text-amber-700' : 'text-slate-900'
                          }`}
                        >
                          {formatCountdownMs(remainingMs)}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleCopy(rec)}
                          className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                        >
                          {copiedId === rec.id ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                              <span className="text-emerald-700">Copiado</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Copiar</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => onOpenPublicRoute(rec.token)}
                          title="Abrir enlace en el navegador"
                          className="h-8 w-8 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-blue-700 hover:border-blue-200 flex items-center justify-center cursor-pointer"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </button>

                        {confirmRevokeId === rec.id ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleRevoke(rec.id)}
                              className="h-8 px-2.5 rounded-lg bg-red-600 text-white text-xs font-medium hover:bg-red-700 cursor-pointer"
                            >
                              Revocar
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmRevokeId(null)}
                              className="h-8 px-2 text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
                            >
                              No
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmRevokeId(rec.id)}
                            title="Invalidar enlace"
                            className="h-8 w-8 rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-red-700 hover:border-red-200 flex items-center justify-center cursor-pointer"
                          >
                            <Ban className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
