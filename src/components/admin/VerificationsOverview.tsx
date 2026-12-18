import React, { useMemo, useState } from 'react';
import {
  Search,
  Copy,
  Check,
  Eye,
  Ban,
  ExternalLink,
  Plus,
  Smartphone,
  CheckCircle2,
  XCircle,
  Clock,
  FileSearch,
  AlertTriangle,
  Trash2,
  Download,
  Film,
  Loader2,
} from 'lucide-react';
import type { DashboardMetrics, VerificationRecord, VerificationStatus } from '../../types/kyc';
import { buildPublicVerificationUrl, resolveEffectiveStatus } from '../../services/storageService';
import { formatShortDateEs } from '../../services/metadataService';
import { downloadPersonRecordHtml, downloadPersonVideo } from '../../utils/downloadService';

type StatusFilter = 'all' | 'pending' | 'completed' | 'approved' | 'rejected' | 'expired';

interface VerificationsOverviewProps {
  records: VerificationRecord[];
  metrics: DashboardMetrics;
  loading: boolean;
  onOpenAudit: (record: VerificationRecord) => void;
  onRevokeLink: (id: string) => Promise<void>;
  onDeleteRecord: (id: string) => Promise<void>;
  onNavigateToGenerator: () => void;
  onNavigateToTestMode: () => void;
  onOpenPublicRoute: (token: string) => void;
}

const FILTER_TABS: Array<{ id: StatusFilter; label: string }> = [
  { id: 'all', label: 'Todos' },
  { id: 'completed', label: 'Por revisar' },
  { id: 'pending', label: 'Pendientes' },
  { id: 'approved', label: 'Aprobados' },
  { id: 'rejected', label: 'Rechazados' },
  { id: 'expired', label: 'Expirados' },
];

export function StatusInlineLabel({ status }: { status: VerificationStatus }) {
  switch (status) {
    case 'approved':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>Aprobado</span>
        </span>
      );
    case 'rejected':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 whitespace-nowrap">
          <XCircle className="w-3.5 h-3.5 shrink-0" />
          <span>Rechazado</span>
        </span>
      );
    case 'completed':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 whitespace-nowrap">
          <FileSearch className="w-3.5 h-3.5 shrink-0" />
          <span>Por revisar</span>
        </span>
      );
    case 'pending':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 whitespace-nowrap">
          <Clock className="w-3.5 h-3.5 shrink-0" />
          <span>Pendiente</span>
        </span>
      );
    case 'revoked':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 whitespace-nowrap">
          <Ban className="w-3.5 h-3.5 shrink-0" />
          <span>Revocado</span>
        </span>
      );
    case 'expired':
    default:
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 whitespace-nowrap">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>Expirado</span>
        </span>
      );
  }
}

export function VerificationsOverview({
  records,
  metrics,
  loading,
  onOpenAudit,
  onRevokeLink,
  onDeleteRecord,
  onNavigateToGenerator,
  onNavigateToTestMode,
  onOpenPublicRoute,
}: VerificationsOverviewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [downloadingRecordId, setDownloadingRecordId] = useState<string | null>(null);
  const [downloadingVideoId, setDownloadingVideoId] = useState<string | null>(null);
  const [downloadFeedback, setDownloadFeedback] = useState<string | null>(null);

  const filteredRecords = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const nowMs = Date.now();

    return records.filter((record) => {
      const effectiveStatus = resolveEffectiveStatus(record, nowMs);

      if (statusFilter !== 'all') {
        if (statusFilter === 'expired') {
          if (effectiveStatus !== 'expired' && effectiveStatus !== 'revoked') return false;
        } else if (effectiveStatus !== statusFilter) {
          return false;
        }
      }

      if (!query) return true;
      return (
        record.caseName.toLowerCase().includes(query) ||
        (record.expectedDocumentNumber?.toLowerCase().includes(query) ?? false) ||
        record.token.toLowerCase().includes(query) ||
        (record.metadata?.publicIp.toLowerCase().includes(query) ?? false)
      );
    });
  }, [records, searchQuery, statusFilter]);

  const handleCopyUrl = async (record: VerificationRecord) => {
    const url = buildPublicVerificationUrl(record.token);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(record.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === record.id ? null : prev)), 2000);
    } catch {
      // Fallback silencioso si el portapapeles está bloqueado
    }
  };

  const handleConfirmRevoke = async (id: string) => {
    setRevokingId(id);
    try {
      await onRevokeLink(id);
      setConfirmRevokeId(null);
    } finally {
      setRevokingId(null);
    }
  };

  const handleConfirmDelete = async (id: string) => {
    setDeletingId(id);
    try {
      await onDeleteRecord(id);
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  };

  const handleDownloadRecord = async (record: VerificationRecord) => {
    setDownloadFeedback(null);
    setDownloadingRecordId(record.id);
    try {
      await downloadPersonRecordHtml(record);
    } catch {
      setDownloadFeedback(`No se pudo descargar el registro de ${record.caseName}.`);
    } finally {
      setDownloadingRecordId(null);
    }
  };

  const handleDownloadVideo = async (record: VerificationRecord) => {
    setDownloadFeedback(null);
    setDownloadingVideoId(record.id);
    try {
      const result = await downloadPersonVideo(record);
      if (!result.ok && result.message) {
        setDownloadFeedback(`${record.caseName}: ${result.message}`);
      }
    } catch {
      setDownloadFeedback(`No se pudo descargar el video de ${record.caseName}.`);
    } finally {
      setDownloadingVideoId(null);
    }
  };

  const metricCards: Array<{
    label: string;
    value: number;
    accentClass: string;
    filterTarget: StatusFilter;
  }> = [
    { label: 'Enlaces creados', value: metrics.total, accentClass: 'text-[#0033A0]', filterTarget: 'all' },
    { label: 'Pendientes', value: metrics.pending, accentClass: 'text-amber-700', filterTarget: 'pending' },
    { label: 'Por revisar', value: metrics.completed, accentClass: 'text-blue-600', filterTarget: 'completed' },
    { label: 'Aprobados', value: metrics.approved, accentClass: 'text-emerald-700', filterTarget: 'approved' },
    { label: 'Rechazados', value: metrics.rejected, accentClass: 'text-red-700', filterTarget: 'rejected' },
    { label: 'Expirados / Revocados', value: metrics.expired, accentClass: 'text-slate-500', filterTarget: 'expired' },
  ];

  return (
    <div className="space-y-6">
      {/* Metrics Strip */}
      <section aria-label="Resumen de métricas KYC">
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
          {metricCards.map((card) => {
            const isSelected = statusFilter === card.filterTarget;
            return (
              <button
                key={card.label}
                type="button"
                onClick={() => setStatusFilter(card.filterTarget)}
                className={`text-left bg-white rounded-xl p-4 border transition-colors cursor-pointer ${
                  isSelected
                    ? 'border-[#0033A0] ring-1 ring-[#0033A0]/15'
                    : 'border-blue-100 hover:border-blue-300'
                }`}
              >
                <p className="text-xs font-medium text-slate-500 truncate">{card.label}</p>
                <p className={`mt-2 text-2xl font-bold font-mono tabular-nums ${card.accentClass}`}>
                  {loading ? '—' : card.value}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Filters & Search Toolbar */}
      <section className="bg-white border border-blue-100 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-blue-100 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-blue-50/70 rounded-lg overflow-x-auto">
            {FILTER_TABS.map((tab) => {
              const active = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[#0033A0] text-white shadow-xs'
                      : 'text-slate-600 hover:text-[#0033A0]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="relative w-full lg:w-80">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar por nombre, documento, token o IP..."
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-blue-200 bg-[#F8FBFF] text-sm text-[#0B1F4B] placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0033A0]/20 focus:border-[#0033A0] transition-colors"
            />
          </div>
        </div>

        {downloadFeedback && (
          <div
            role="status"
            className="px-4 py-2.5 bg-amber-50 border-b border-amber-200 text-xs text-amber-800 flex items-center justify-between gap-3"
          >
            <span>{downloadFeedback}</span>
            <button
              type="button"
              onClick={() => setDownloadFeedback(null)}
              className="text-amber-700 hover:text-amber-900 font-medium cursor-pointer"
            >
              Cerrar
            </button>
          </div>
        )}

        {/* Table States */}
        {loading ? (
          <div className="divide-y divide-slate-100">
            {[1, 2, 3, 4].map((row) => (
              <div key={row} className="px-5 py-4 flex items-center justify-between gap-4">
                <div className="h-4 w-48 bg-slate-100 rounded" />
                <div className="h-4 w-28 bg-slate-100 rounded" />
                <div className="h-4 w-24 bg-slate-100 rounded" />
                <div className="h-4 w-32 bg-slate-100 rounded" />
              </div>
            ))}
          </div>
        ) : records.length === 0 ? (
          <div className="px-6 py-16 text-center max-w-md mx-auto">
            <div className="w-12 h-12 rounded-xl bg-blue-50 text-[#0033A0] flex items-center justify-center mx-auto mb-4">
              <FileSearch className="w-6 h-6" />
            </div>
            <h2 className="text-base font-semibold text-[#0B1F4B]">
              Aún no hay solicitudes de verificación
            </h2>
            <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
              Genera tu primer enlace seguro con expiración para enviarlo a un usuario o prueba el
              flujo completo desde el simulador.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={onNavigateToGenerator}
                className="px-4 py-2.5 rounded-lg bg-[#0033A0] text-white text-sm font-medium hover:bg-[#00267A] transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Generar enlace KYC</span>
              </button>
              <button
                type="button"
                onClick={onNavigateToTestMode}
                className="px-4 py-2.5 rounded-lg border border-blue-200 bg-white text-[#0033A0] text-sm font-medium hover:bg-blue-50 transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <Smartphone className="w-4 h-4" />
                <span>Abrir Modo Prueba</span>
              </button>
            </div>
          </div>
        ) : filteredRecords.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-[#0B1F4B]">
              No hay coincidencias para el filtro actual
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Prueba limpiando el buscador o seleccionando otra categoría de estado.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setStatusFilter('all');
              }}
              className="mt-4 px-3.5 py-2 text-xs font-medium text-[#0033A0] hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
            >
              Restablecer filtros
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-blue-100 bg-blue-50/50 text-xs font-medium text-[#0033A0]/80">
                  <th className="py-3 px-4">Titular / Caso</th>
                  <th className="py-3 px-4">Documento esperado</th>
                  <th className="py-3 px-4">Estado</th>
                  <th className="py-3 px-4">Creado</th>
                  <th className="py-3 px-4">Vigencia / Envío</th>
                  <th className="py-3 px-4 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-blue-50 text-sm">
                {filteredRecords.map((record) => {
                  const status = resolveEffectiveStatus(record);
                  const canAudit =
                    record.hasMedia &&
                    (status === 'completed' || status === 'approved' || status === 'rejected');
                  const isPending = status === 'pending';

                  return (
                    <tr
                      key={record.id}
                      className="hover:bg-blue-50/40 transition-colors group"
                    >
                      <td className="py-3.5 px-4">
                        <div className="font-medium text-[#0B1F4B]">{record.caseName}</div>
                        <div className="text-xs text-slate-500 font-mono mt-0.5 flex items-center gap-1.5">
                          <span>{record.token.slice(0, 12)}...</span>
                          <span aria-hidden="true">·</span>
                          <span>{record.singleUse ? 'Uso único' : 'Múltiple'}</span>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 font-mono text-xs text-slate-700 tabular-nums">
                        {record.expectedDocumentNumber || 'No especificado'}
                      </td>

                      <td className="py-3.5 px-4">
                        <StatusInlineLabel status={status} />
                      </td>

                      <td className="py-3.5 px-4 text-xs text-slate-600 font-mono tabular-nums whitespace-nowrap">
                        {formatShortDateEs(record.createdAt)}
                      </td>

                      <td className="py-3.5 px-4 text-xs text-slate-600 font-mono tabular-nums whitespace-nowrap">
                        {record.submittedAt ? (
                          <span>Enviado: {formatShortDateEs(record.submittedAt)}</span>
                        ) : (
                          <span>Expira: {formatShortDateEs(record.expiresAt)}</span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {canAudit && (
                            <button
                              type="button"
                              onClick={() => onOpenAudit(record)}
                              className="px-3 py-1.5 rounded-lg bg-[#0033A0] text-white text-xs font-medium hover:bg-[#00267A] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Auditar</span>
                            </button>
                          )}

                          {isPending && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleCopyUrl(record)}
                                className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                              >
                                {copiedId === record.id ? (
                                  <>
                                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                                    <span className="text-emerald-700">Copiado</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3.5 h-3.5" />
                                    <span>Copiar URL</span>
                                  </>
                                )}
                              </button>

                              <button
                                type="button"
                                onClick={() => onOpenPublicRoute(record.token)}
                                title="Abrir enlace de verificación"
                                className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-blue-700 hover:border-blue-200 transition-colors cursor-pointer"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </button>

                              {confirmRevokeId === record.id ? (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={revokingId === record.id}
                                    onClick={() => handleConfirmRevoke(record.id)}
                                    className="px-2.5 py-1.5 rounded-lg bg-red-600 text-white text-xs font-medium hover:bg-red-700 transition-colors cursor-pointer"
                                  >
                                    Confirmar
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmRevokeId(null)}
                                    className="px-2 py-1.5 rounded-lg text-xs text-slate-500 hover:bg-slate-100 cursor-pointer"
                                  >
                                    Cancelar
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setConfirmDeleteId(null);
                                    setConfirmRevokeId(record.id);
                                  }}
                                  title="Revocar enlace"
                                  className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-amber-700 hover:border-amber-200 transition-colors cursor-pointer"
                                >
                                  <Ban className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </>
                          )}

                          <button
                            type="button"
                            disabled={downloadingRecordId === record.id}
                            onClick={() => void handleDownloadRecord(record)}
                            title={`Descargar registro de ${record.caseName}`}
                            aria-label={`Descargar registro de ${record.caseName}`}
                            className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-[#0033A0] hover:border-blue-200 hover:bg-blue-50/60 transition-colors cursor-pointer disabled:opacity-50"
                          >
                            {downloadingRecordId === record.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Download className="w-3.5 h-3.5" />
                            )}
                          </button>

                          {canAudit && (
                            <button
                              type="button"
                              disabled={
                                downloadingVideoId === record.id ||
                                (record.mediaSummary !== undefined &&
                                  record.mediaSummary.livenessVideoSizeBytes === 0)
                              }
                              onClick={() => void handleDownloadVideo(record)}
                              title={
                                record.mediaSummary !== undefined &&
                                record.mediaSummary.livenessVideoSizeBytes === 0
                                  ? 'Sin video grabado en esta sesión'
                                  : `Descargar video de ${record.caseName}`
                              }
                              aria-label={`Descargar video de ${record.caseName}`}
                              className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-[#0033A0] hover:border-blue-200 hover:bg-blue-50/60 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              {downloadingVideoId === record.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Film className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}

                          {confirmDeleteId === record.id ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={deletingId === record.id}
                                onClick={() => handleConfirmDelete(record.id)}
                                className="px-2.5 py-1.5 rounded-lg bg-red-600 text-white text-xs font-medium hover:bg-red-700 transition-colors cursor-pointer disabled:opacity-60"
                              >
                                {deletingId === record.id ? 'Eliminando...' : 'Eliminar'}
                              </button>
                              <button
                                type="button"
                                disabled={deletingId === record.id}
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-1.5 rounded-lg text-xs text-slate-500 hover:bg-slate-100 cursor-pointer"
                              >
                                Cancelar
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmRevokeId(null);
                                setConfirmDeleteId(record.id);
                              }}
                              title={`Eliminar registro de ${record.caseName}`}
                              aria-label={`Eliminar registro de ${record.caseName}`}
                              className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-red-700 hover:border-red-200 hover:bg-red-50/60 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
