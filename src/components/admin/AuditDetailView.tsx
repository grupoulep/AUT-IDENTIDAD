import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ZoomIn,
  ZoomOut,
  RotateCw,
  X,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Download,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Maximize2,
  VolumeX,
  Trash2,
  Film,
  FileText,
} from 'lucide-react';
import type {
  AuditDecision,
  VerificationMediaUrls,
  VerificationRecord,
} from '../../types/kyc';
import {
  revokeMediaUrls,
  storageService,
} from '../../services/storageService';
import {
  formatBytes,
  formatDateTimeEs,
  formatDurationSeconds,
  translateCameraPermission,
} from '../../services/metadataService';
import {
  buildSafeFilenameSlug,
  downloadImageFromObjectUrl,
  downloadPersonRecordHtml,
  downloadPersonRecordJson,
  downloadPersonVideo,
} from '../../utils/downloadService';
import { StatusInlineLabel } from './VerificationsOverview';

interface AuditDetailViewProps {
  record: VerificationRecord;
  auditorEmail: string;
  onBack: () => void;
  onDecisionSaved: (updated: VerificationRecord) => void;
  onDeleteRecord: (id: string) => Promise<void>;
}

interface ZoomTarget {
  title: string;
  src: string;
}

const FRAME_STEP_SECONDS = 1 / 30;

function formatVideoTimecode(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00.00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const hundredths = Math.floor((seconds % 1) * 100);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

export function AuditDetailView({
  record,
  auditorEmail,
  onBack,
  onDecisionSaved,
  onDeleteRecord,
}: AuditDetailViewProps) {
  const [mediaUrls, setMediaUrls] = useState<VerificationMediaUrls | null>(null);
  const [loadingMedia, setLoadingMedia] = useState(true);
  const [exportingRecord, setExportingRecord] = useState(false);
  const [exportingJson, setExportingJson] = useState(false);
  const [downloadingVideo, setDownloadingVideo] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Estado de Zoom Modal
  const [zoomTarget, setZoomTarget] = useState<ZoomTarget | null>(null);
  const [zoomLevel, setZoomLevel] = useState<number>(1.5);
  const [rotationDeg, setRotationDeg] = useState<number>(0);

  // Estado de Reproductor Forense de Video Silencioso
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  const [facialTab, setFacialTab] = useState<'both' | 'photo' | 'video'>('both');

  const notesDraftKey = `ulep_audit_notes_draft_${record.id}`;

  // Estado de Decisión del Auditor (con autoguardado de borrador)
  const [notes, setNotes] = useState<string>(() => {
    if (record.audit?.notes) return record.audit.notes;
    try {
      return window.localStorage.getItem(notesDraftKey) ?? '';
    } catch {
      return '';
    }
  });
  const [savingDecision, setSavingDecision] = useState(false);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [decisionFeedback, setDecisionFeedback] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let loadedUrls: VerificationMediaUrls | null = null;

    setLoadingMedia(true);
    storageService
      .getMediaUrls(record.id)
      .then((urls) => {
        if (!active) {
          revokeMediaUrls(urls);
          return;
        }
        loadedUrls = urls;
        setMediaUrls(urls);
      })
      .finally(() => {
        if (active) setLoadingMedia(false);
      });

    return () => {
      active = false;
      revokeMediaUrls(loadedUrls);
    };
  }, [record.id]);

  useEffect(() => {
    if (record.audit?.notes !== undefined) {
      setNotes(record.audit.notes);
      return;
    }
    try {
      setNotes(window.localStorage.getItem(notesDraftKey) ?? '');
    } catch {
      setNotes('');
    }
  }, [record.id, record.audit?.notes, notesDraftKey]);

  useEffect(() => {
    try {
      if (notes.trim()) {
        window.localStorage.setItem(notesDraftKey, notes);
      } else {
        window.localStorage.removeItem(notesDraftKey);
      }
    } catch {
      // Ignorar si localStorage está restringido
    }
  }, [notes, notesDraftKey]);

  const handleOpenZoom = (title: string, src: string) => {
    setZoomTarget({ title, src });
    setZoomLevel(1.5);
    setRotationDeg(0);
  };

  const handleTogglePlay = async () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      video.playbackRate = playbackRate;
      try {
        await video.play();
        setIsPlaying(true);
      } catch {
        setIsPlaying(false);
      }
    } else {
      video.pause();
      setIsPlaying(false);
    }
  };

  const handleChangeSpeed = (rate: number) => {
    setPlaybackRate(rate);
    if (videoRef.current) {
      videoRef.current.playbackRate = rate;
    }
  };

  const handleStepFrame = (direction: -1 | 1) => {
    const video = videoRef.current;
    if (!video) return;
    video.pause();
    setIsPlaying(false);
    const maxDuration = Number.isFinite(video.duration) ? video.duration : duration;
    const next = Math.min(
      Math.max(0, video.currentTime + direction * FRAME_STEP_SECONDS),
      maxDuration || 10
    );
    video.currentTime = next;
    setCurrentTime(next);
  };

  const handleScrub = (e: React.ChangeEvent<HTMLInputElement>) => {
    const video = videoRef.current;
    const targetTime = Number.parseFloat(e.target.value);
    if (video && Number.isFinite(targetTime)) {
      video.currentTime = targetTime;
      setCurrentTime(targetTime);
    }
  };

  const handleAuditDecision = async (status: 'approved' | 'rejected') => {
    setDecisionError(null);
    setDecisionFeedback(null);

    if (status === 'rejected' && !notes.trim()) {
      setDecisionError(
        'Indica el motivo u observaciones del rechazo antes de confirmar la decisión.'
      );
      return;
    }

    setSavingDecision(true);
    try {
      const decision: AuditDecision = {
        status,
        reviewedBy: auditorEmail,
        reviewedAt: new Date().toISOString(),
        notes: notes.trim(),
      };
      const updated = await storageService.saveAuditDecision(record.id, decision);
      try {
        window.localStorage.removeItem(notesDraftKey);
      } catch {
        // Ignorar
      }
      onDecisionSaved(updated);
      setDecisionFeedback(
        status === 'approved'
          ? 'Verificación marcada como aprobada.'
          : 'Verificación marcada como rechazada con observaciones registradas.'
      );
    } catch (err) {
      setDecisionError(
        err instanceof Error ? err.message : 'No se pudo guardar la decisión de auditoría.'
      );
    } finally {
      setSavingDecision(false);
    }
  };

  const handleDownloadRecord = async () => {
    setExportingRecord(true);
    try {
      await downloadPersonRecordHtml(record);
    } finally {
      setExportingRecord(false);
    }
  };

  const handleDownloadVideo = async () => {
    setDownloadingVideo(true);
    try {
      await downloadPersonVideo(record);
    } finally {
      setDownloadingVideo(false);
    }
  };

  const handleDownloadJson = async () => {
    setExportingJson(true);
    try {
      await downloadPersonRecordJson(record);
    } finally {
      setExportingJson(false);
    }
  };

  const fileSlug = buildSafeFilenameSlug(record.caseName, record.id);

  const meta = record.metadata;

  return (
    <div className="space-y-6">
      {/* Cabecera de expediente */}
      <div className="bg-white border border-blue-100 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="mt-0.5 h-9 w-9 rounded-lg border border-blue-200 bg-white text-[#0033A0] hover:bg-blue-50 flex items-center justify-center shrink-0 cursor-pointer"
            aria-label="Volver a la bandeja"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-lg font-bold text-[#0B1F4B] truncate">
                {record.caseName}
              </h2>
              <span className="text-blue-200" aria-hidden="true">
                ·
              </span>
              <StatusInlineLabel status={record.status} />
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span>
                Documento esperado:{' '}
                <strong className="font-mono text-[#0B1F4B]">
                  {record.expectedDocumentNumber || 'No especificado'}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                Enviado: {formatDateTimeEs(record.submittedAt)}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={exportingRecord || deleting}
            onClick={handleDownloadRecord}
            className="h-10 px-3.5 rounded-lg bg-[#0033A0] text-white text-xs font-semibold hover:bg-[#00267A] transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-60"
          >
            <FileText className="w-4 h-4" />
            <span>{exportingRecord ? 'Descargando...' : 'Descargar registro'}</span>
          </button>

          {mediaUrls?.livenessVideoUrl && (
            <button
              type="button"
              disabled={downloadingVideo || deleting}
              onClick={handleDownloadVideo}
              className="h-10 px-3.5 rounded-lg border border-blue-200 bg-white text-[#0033A0] text-xs font-semibold hover:bg-blue-50 transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              <Film className="w-4 h-4" />
              <span>{downloadingVideo ? 'Descargando...' : 'Descargar video'}</span>
            </button>
          )}

          <button
            type="button"
            disabled={exportingJson || deleting}
            onClick={handleDownloadJson}
            title="Descargar respaldo técnico en formato JSON"
            className="h-10 px-3 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
          >
            <Download className="w-4 h-4" />
            <span>{exportingJson ? 'JSON...' : 'JSON'}</span>
          </button>

          {confirmDelete ? (
            <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                disabled={deleting}
                onClick={async () => {
                  setDeleting(true);
                  try {
                    await onDeleteRecord(record.id);
                  } finally {
                    setDeleting(false);
                  }
                }}
                className="h-10 px-3.5 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 transition-colors cursor-pointer disabled:opacity-60"
              >
                {deleting ? 'Eliminando...' : 'Confirmar eliminación'}
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmDelete(false)}
                className="h-10 px-3 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="h-10 px-3.5 rounded-lg border border-red-200 bg-white text-red-700 text-xs font-semibold hover:bg-red-50 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              <span>Eliminar</span>
            </button>
          )}
        </div>
      </div>

      {/* Documento de Identidad (Frontal y Posterior con Zoom) */}
      <section className="bg-white border border-blue-100 rounded-xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Documento de identidad (Cédula)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Haz clic en cualquier fotografía para inspeccionarla con zoom de alta resolución.
            </p>
          </div>
          {record.expectedDocumentNumber && (
            <div className="text-xs text-slate-600">
              Cotejo esperado:{' '}
              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                {record.expectedDocumentNumber}
              </span>
            </div>
          )}
        </div>

        {loadingMedia ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="aspect-[1.58/1] bg-slate-100 rounded-lg" />
            <div className="aspect-[1.58/1] bg-slate-100 rounded-lg" />
          </div>
        ) : !mediaUrls ? (
          <div className="py-10 text-center text-sm text-slate-500">
            No se encontraron archivos multimedia asociados a este registro.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {[
              { label: 'Cara frontal', src: mediaUrls.idFrontUrl, fileKey: 'cedula-frontal' },
              { label: 'Cara posterior', src: mediaUrls.idBackUrl, fileKey: 'cedula-posterior' },
            ].map((doc) => (
              <div key={doc.label} className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-700">{doc.label}</span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => void downloadImageFromObjectUrl(doc.src, `${doc.fileKey}-${fileSlug}`)}
                      className="text-xs font-medium text-slate-600 hover:text-[#0033A0] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Descargar</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenZoom(`Cédula — ${doc.label}`, doc.src)}
                      className="text-xs font-medium text-blue-700 hover:text-blue-800 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                      <span>Ampliar</span>
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleOpenZoom(`Cédula — ${doc.label}`, doc.src)}
                  className="group relative block w-full aspect-[1.58/1] rounded-lg overflow-hidden border border-slate-200 bg-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-600 cursor-zoom-in"
                >
                  <img
                    src={doc.src}
                    alt={`Cédula ${doc.label}`}
                    className="w-full h-full object-contain transition-transform duration-200 group-hover:scale-[1.02]"
                  />
                  <span className="absolute bottom-2.5 right-2.5 px-2.5 py-1 rounded-md bg-slate-900/80 text-white text-[11px] font-medium inline-flex items-center gap-1 opacity-90 group-hover:opacity-100">
                    <ZoomIn className="w-3.5 h-3.5" />
                    <span>Zoom</span>
                  </span>
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Registro Facial + Reproductor Forense de Video Silencioso */}
      <section className="bg-white border border-blue-100 rounded-xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
          <div>
            <h3 className="text-sm font-semibold text-[#0B1F4B]">
              Visor de registro facial y prueba de vida pasiva
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Compara la fotografía fija con el clip silencioso grabado durante la captura para
              descartar suplantación con pantallas o fotografías impresas.
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-blue-50/70 rounded-lg self-start">
            {(
              [
                { id: 'both', label: 'Vista dual' },
                { id: 'photo', label: 'Solo foto' },
                { id: 'video', label: 'Solo video' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFacialTab(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  facialTab === tab.id
                    ? 'bg-[#0033A0] text-white shadow-xs'
                    : 'text-slate-600 hover:text-[#0033A0]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {loadingMedia ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="aspect-[4/3] bg-slate-100 rounded-lg" />
            <div className="aspect-[4/3] bg-slate-100 rounded-lg" />
          </div>
        ) : !mediaUrls ? null : (
          <div
            className={`grid gap-6 ${
              facialTab === 'both' ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1 max-w-2xl'
            }`}
          >
            {/* Fotografía Facial Fija */}
            {(facialTab === 'both' || facialTab === 'photo') && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-700">
                    Fotografía facial capturada
                  </span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        void downloadImageFromObjectUrl(
                          mediaUrls.facialPhotoUrl,
                          `foto-facial-${fileSlug}`
                        )
                      }
                      className="text-xs font-medium text-slate-600 hover:text-[#0033A0] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Descargar</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleOpenZoom('Registro facial — Fotografía fija', mediaUrls.facialPhotoUrl)
                      }
                      className="text-xs font-medium text-blue-700 hover:text-blue-800 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                      <span>Ampliar</span>
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    handleOpenZoom('Registro facial — Fotografía fija', mediaUrls.facialPhotoUrl)
                  }
                  className="group relative block w-full aspect-[4/3] rounded-lg overflow-hidden border border-slate-200 bg-slate-950 cursor-zoom-in"
                >
                  <img
                    src={mediaUrls.facialPhotoUrl}
                    alt="Fotografía facial del usuario"
                    className="w-full h-full object-contain"
                  />
                  <span className="absolute bottom-2.5 right-2.5 px-2.5 py-1 rounded-md bg-slate-900/80 text-white text-[11px] font-medium inline-flex items-center gap-1">
                    <ZoomIn className="w-3.5 h-3.5" />
                    <span>Zoom</span>
                  </span>
                </button>
              </div>
            )}

            {/* Clip de Video Silencioso Forense */}
            {(facialTab === 'both' || facialTab === 'video') && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700 inline-flex items-center gap-1.5">
                    <span>Clip de video silencioso</span>
                    <VolumeX className="w-3.5 h-3.5 text-slate-400" />
                  </span>
                  <span className="font-mono text-slate-500 tabular-nums">
                    {mediaUrls.livenessVideoMimeType || 'video/webm'} ·{' '}
                    {formatBytes(mediaUrls.livenessVideoSizeBytes)}
                  </span>
                </div>

                {mediaUrls.livenessVideoUrl ? (
                  <div className="rounded-lg border border-slate-200 overflow-hidden bg-slate-950">
                    <div className="aspect-[4/3] bg-black flex items-center justify-center relative">
                      <video
                        ref={videoRef}
                        src={mediaUrls.livenessVideoUrl}
                        muted
                        playsInline
                        preload="auto"
                        onLoadedMetadata={(e) => {
                          const v = e.currentTarget;
                          if (Number.isFinite(v.duration) && v.duration > 0) {
                            setDuration(v.duration);
                          } else if (mediaUrls.livenessVideoDurationMs > 0) {
                            setDuration(mediaUrls.livenessVideoDurationMs / 1000);
                          }
                        }}
                        onTimeUpdate={(e) => {
                          const v = e.currentTarget;
                          setCurrentTime(v.currentTime);
                          if (Number.isFinite(v.duration) && v.duration > 0) {
                            setDuration(v.duration);
                          }
                        }}
                        onEnded={() => setIsPlaying(false)}
                        onClick={handleTogglePlay}
                        className="w-full h-full object-contain cursor-pointer"
                      />
                    </div>

                    {/* Controles Forenses de Reproducción */}
                    <div className="bg-slate-900 text-slate-100 p-3 space-y-2.5">
                      <div className="flex items-center gap-3">
                        <input
                          type="range"
                          min={0}
                          max={duration > 0 ? duration : Math.max(0.1, mediaUrls.livenessVideoDurationMs / 1000)}
                          step={0.01}
                          value={Math.min(
                            currentTime,
                            duration > 0 ? duration : Math.max(0.1, mediaUrls.livenessVideoDurationMs / 1000)
                          )}
                          onChange={handleScrub}
                          aria-label="Línea de tiempo del video silencioso"
                          className="flex-1 accent-blue-500 h-1.5 cursor-pointer"
                        />
                        <span className="font-mono text-[11px] tabular-nums text-slate-300 whitespace-nowrap">
                          {formatVideoTimecode(currentTime)} /{' '}
                          {formatVideoTimecode(
                            duration > 0 ? duration : mediaUrls.livenessVideoDurationMs / 1000
                          )}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={handleTogglePlay}
                            className="h-8 px-3 rounded-md bg-white text-slate-900 text-xs font-semibold hover:bg-slate-200 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            {isPlaying ? (
                              <>
                                <Pause className="w-3.5 h-3.5" />
                                <span>Pausar</span>
                              </>
                            ) : (
                              <>
                                <Play className="w-3.5 h-3.5" />
                                <span>Reproducir</span>
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => handleStepFrame(-1)}
                            title="Retroceder 1 cuadro"
                            className="h-8 px-2.5 rounded-md bg-slate-800 text-slate-200 text-xs font-medium hover:bg-slate-700 transition-colors inline-flex items-center gap-1 cursor-pointer"
                          >
                            <SkipBack className="w-3.5 h-3.5" />
                            <span>-1 cuadro</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleStepFrame(1)}
                            title="Avanzar 1 cuadro"
                            className="h-8 px-2.5 rounded-md bg-slate-800 text-slate-200 text-xs font-medium hover:bg-slate-700 transition-colors inline-flex items-center gap-1 cursor-pointer"
                          >
                            <span>+1 cuadro</span>
                            <SkipForward className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] text-slate-400 mr-0.5">Velocidad:</span>
                          {[0.25, 0.5, 1].map((speed) => (
                            <button
                              key={speed}
                              type="button"
                              onClick={() => handleChangeSpeed(speed)}
                              className={`h-7 px-2 rounded text-xs font-mono tabular-nums transition-colors cursor-pointer ${
                                playbackRate === speed
                                  ? 'bg-blue-600 text-white font-semibold'
                                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                              }`}
                            >
                              {speed}x
                            </button>
                          ))}
                          <button
                            type="button"
                            disabled={downloadingVideo}
                            onClick={handleDownloadVideo}
                            title="Descargar video de prueba de vida"
                            className="h-7 px-2.5 rounded bg-blue-600 text-white text-xs font-medium hover:bg-blue-500 transition-colors inline-flex items-center gap-1 ml-1 cursor-pointer disabled:opacity-60"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Descargar</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="aspect-[4/3] rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-center p-6 text-center">
                    <p className="text-xs text-slate-500 max-w-xs">
                      El navegador del usuario no soportó grabación con MediaRecorder en esta sesión;
                      solo se adjuntó la fotografía fija.
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Metadatos de Veracidad + Decisión de Auditoría */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Panel de Metadatos y Veracidad */}
        <section className="xl:col-span-7 bg-white border border-blue-100 rounded-xl p-6">
          <h3 className="text-sm font-semibold text-[#0B1F4B] mb-4">
            Metadatos de dispositivo y trazabilidad
          </h3>

          {meta ? (
            <div className="space-y-5">
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 text-sm">
                <div className="pb-3 border-b border-slate-100">
                  <dt className="text-xs text-slate-500">Dirección IP pública</dt>
                  <dd className="mt-1 font-mono text-xs font-medium text-slate-900 tabular-nums">
                    {meta.publicIp}
                  </dd>
                </div>

                <div className="pb-3 border-b border-slate-100">
                  <dt className="text-xs text-slate-500">Zona horaria e idioma</dt>
                  <dd className="mt-1 text-xs font-medium text-slate-900">
                    {meta.timezone} · {meta.language}
                  </dd>
                </div>

                <div className="pb-3 border-b border-slate-100">
                  <dt className="text-xs text-slate-500">Sistema operativo y equipo</dt>
                  <dd className="mt-1 text-xs font-medium text-slate-900">
                    {meta.operatingSystem} · {meta.deviceType}
                  </dd>
                </div>

                <div className="pb-3 border-b border-slate-100">
                  <dt className="text-xs text-slate-500">Navegador</dt>
                  <dd className="mt-1 text-xs font-medium text-slate-900">{meta.browser}</dd>
                </div>

                <div className="pb-3 border-b border-slate-100">
                  <dt className="text-xs text-slate-500">Resolución de pantalla</dt>
                  <dd className="mt-1 font-mono text-xs font-medium text-slate-900 tabular-nums">
                    {meta.screenResolution}
                  </dd>
                </div>

                <div className="pb-3 border-b border-slate-100">
                  <dt className="text-xs text-slate-500">Estado de permisos de cámara</dt>
                  <dd className="mt-1 text-xs font-medium text-slate-900">
                    {translateCameraPermission(meta.cameraPermission)}
                  </dd>
                </div>

                <div className="pb-3 border-b border-slate-100">
                  <dt className="text-xs text-slate-500">Apertura del enlace</dt>
                  <dd className="mt-1 font-mono text-xs font-medium text-slate-900 tabular-nums">
                    {formatDateTimeEs(meta.openedAt)}
                  </dd>
                </div>

                <div className="pb-3 border-b border-slate-100">
                  <dt className="text-xs text-slate-500">Envío final</dt>
                  <dd className="mt-1 font-mono text-xs font-medium text-slate-900 tabular-nums">
                    {formatDateTimeEs(meta.submittedAt)}
                  </dd>
                </div>

                <div className="pb-3 border-b border-slate-100">
                  <dt className="text-xs text-slate-500">Duración total del proceso</dt>
                  <dd className="mt-1 font-mono text-xs font-semibold text-slate-900 tabular-nums">
                    {formatDurationSeconds(meta.durationSeconds)}
                  </dd>
                </div>

                <div className="pb-3 border-b border-slate-100">
                  <dt className="text-xs text-slate-500">Cámaras detectadas</dt>
                  <dd className="mt-1 font-mono text-xs font-medium text-slate-900 tabular-nums">
                    {meta.cameraDevicesDetected ?? 'No reportado'}
                  </dd>
                </div>
              </dl>

              <div>
                <span className="block text-xs text-slate-500 mb-1.5">
                  Cronología de capturas
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs font-mono tabular-nums text-slate-700">
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                    <span className="block text-[11px] font-sans text-slate-500">
                      Cédula frontal
                    </span>
                    <span>{formatDateTimeEs(meta.stepTimestamps.idFrontCapturedAt)}</span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                    <span className="block text-[11px] font-sans text-slate-500">
                      Cédula posterior
                    </span>
                    <span>{formatDateTimeEs(meta.stepTimestamps.idBackCapturedAt)}</span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                    <span className="block text-[11px] font-sans text-slate-500">
                      Registro facial
                    </span>
                    <span>{formatDateTimeEs(meta.stepTimestamps.facialCapturedAt)}</span>
                  </div>
                </div>
              </div>

              <div>
                <span className="block text-xs text-slate-500 mb-1">User-Agent completo</span>
                <p className="p-3 rounded-lg bg-slate-50 border border-slate-100 font-mono text-[11px] text-slate-700 break-all leading-relaxed">
                  {meta.userAgent}
                </p>
              </div>
            </div>
          ) : (
            <p className="text-sm text-slate-500">No hay metadatos registrados.</p>
          )}
        </section>

        {/* Decisión del Auditor */}
        <section className="xl:col-span-5 bg-white border border-blue-100 rounded-xl p-6 space-y-5">
          <div>
            <h3 className="text-sm font-semibold text-[#0B1F4B]">Dictamen de auditoría</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Registra la resolución final sobre la autenticidad documental y biométrica del caso.
            </p>
          </div>

          {record.audit && (
            <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-900">Resolución registrada</span>
                <StatusInlineLabel status={record.audit.status} />
              </div>
              <p className="text-slate-600">
                Auditor: <span className="font-medium text-slate-800">{record.audit.reviewedBy}</span>
              </p>
              <p className="font-mono text-slate-500 tabular-nums">
                Fecha: {formatDateTimeEs(record.audit.reviewedAt)}
              </p>
              {record.audit.notes && (
                <p className="pt-1.5 text-slate-700 border-t border-slate-200 mt-2">
                  {record.audit.notes}
                </p>
              )}
            </div>
          )}

          <div>
            <label
              htmlFor="audit-notes"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              Motivo / Observaciones del auditor{' '}
              <span className="text-slate-400 font-normal">(obligatorio para rechazar)</span>
            </label>
            <textarea
              id="audit-notes"
              rows={4}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej. Coincidencia facial verificada en video silencioso; documento legible y sin alteraciones..."
              className="w-full p-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 resize-y"
            />
          </div>

          {decisionError && (
            <div
              role="alert"
              className="flex items-start gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800"
            >
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span>{decisionError}</span>
            </div>
          )}

          {decisionFeedback && (
            <div
              role="status"
              className="flex items-start gap-2 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>{decisionFeedback}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <button
              type="button"
              disabled={savingDecision}
              onClick={() => handleAuditDecision('approved')}
              className="h-11 px-4 rounded-lg bg-emerald-700 text-white text-sm font-semibold hover:bg-emerald-800 disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Aprobar</span>
            </button>

            <button
              type="button"
              disabled={savingDecision}
              onClick={() => handleAuditDecision('rejected')}
              className="h-11 px-4 rounded-lg bg-red-600 text-white text-sm font-semibold hover:bg-red-700 disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <XCircle className="w-4 h-4" />
              <span>Rechazar</span>
            </button>
          </div>
        </section>
      </div>

      {/* Modal de Zoom de Alta Resolución */}
      {zoomTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/90 flex flex-col"
          role="dialog"
          aria-modal="true"
          aria-label={zoomTarget.title}
        >
          <div className="h-14 px-4 sm:px-6 border-b border-slate-800 flex items-center justify-between gap-4 text-white shrink-0">
            <span className="text-sm font-semibold truncate">{zoomTarget.title}</span>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setZoomLevel((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
                className="h-9 w-9 rounded-lg bg-slate-800 hover:bg-slate-700 flex items-center justify-center cursor-pointer"
                aria-label="Alejar"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <span className="font-mono text-xs tabular-nums w-12 text-center">
                {Math.round(zoomLevel * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoomLevel((z) => Math.min(4, Number((z + 0.5).toFixed(1))))}
                className="h-9 w-9 rounded-lg bg-slate-800 hover:bg-slate-700 flex items-center justify-center cursor-pointer"
                aria-label="Acercar"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setRotationDeg((deg) => (deg + 90) % 360)}
                className="h-9 w-9 rounded-lg bg-slate-800 hover:bg-slate-700 flex items-center justify-center cursor-pointer ml-1"
                aria-label="Rotar 90 grados"
              >
                <RotateCw className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setZoomTarget(null)}
                className="h-9 w-9 rounded-lg bg-slate-800 hover:bg-red-600 flex items-center justify-center cursor-pointer ml-2"
                aria-label="Cerrar visor"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-auto p-6 flex items-center justify-center">
            <img
              src={zoomTarget.src}
              alt={zoomTarget.title}
              style={{
                transform: `scale(${zoomLevel}) rotate(${rotationDeg}deg)`,
                transformOrigin: 'center center',
              }}
              className="max-h-[80vh] max-w-[90vw] object-contain transition-transform duration-150 select-none"
            />
          </div>
        </div>
      )}
    </div>
  );
}
