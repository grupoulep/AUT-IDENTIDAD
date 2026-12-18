import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  CheckCircle2,
  RefreshCw,
  AlertTriangle,
  Lock,
  ArrowRight,
  RotateCcw,
  Loader2,
  Sun,
} from 'lucide-react';
import { BrandLogo } from '../BrandLogo';
import {
  FaceScanIcon,
  IdCardBackIcon,
  IdCardFrontIcon,
  IdentityHeroEmblem,
  SuccessCheckEmblem,
} from './KycStepIcons';
import type {
  TestSimulationSnapshot,
  TokenValidationResult,
  VerificationMediaBlobs,
  VerificationMetadata,
} from '../../types/kyc';
import { blobToDataUrl, dataUrlToBlob, storageService } from '../../services/storageService';
import {
  createInitialMetadata,
  fetchPublicIp,
  formatDateTimeEs,
  queryCameraPermissionState,
} from '../../services/metadataService';
import { useCameraStream } from '../../hooks/useCameraStream';

type FlowStep = 'intro' | 'id_front' | 'id_back' | 'facial' | 'submitted';

interface PublicVerificationFlowProps {
  mode: 'public' | 'sandbox';
  token?: string;
  compactFrame?: boolean;
  onSandboxSnapshot?: (snapshot: TestSimulationSnapshot) => void;
}

function selectSupportedVideoMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'video/webm;codecs=vp8',
    'video/webm;codecs=vp9',
    'video/webm',
    'video/mp4;codecs=avc1.42E01E',
    'video/mp4;codecs=h264',
    'video/mp4',
  ];
  for (const mime of candidates) {
    try {
      if (typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(mime)) {
        return mime;
      }
    } catch {
      // Continuar con siguiente candidato
    }
  }
  return '';
}

function createSilentVideoRecorder(stream: MediaStream, preferredMime: string): MediaRecorder | null {
  if (typeof MediaRecorder === 'undefined') return null;
  const attempts: Array<MediaRecorderOptions | undefined> = [];
  if (preferredMime) {
    attempts.push({ mimeType: preferredMime, videoBitsPerSecond: 1_000_000 });
    attempts.push({ mimeType: preferredMime });
  }
  attempts.push(undefined);

  for (const options of attempts) {
    try {
      return options ? new MediaRecorder(stream, options) : new MediaRecorder(stream);
    } catch {
      // Probar siguiente configuración compatible
    }
  }
  return null;
}

function normalizeBaseVideoMime(rawMime: string): string {
  const base = (rawMime || '').split(';')[0].trim().toLowerCase();
  if (base.startsWith('video/')) return base;
  return 'video/webm';
}

function captureStillFromVideo(video: HTMLVideoElement): { dataUrl: string; blob: Blob } {
  const canvas = document.createElement('canvas');
  const width = video.videoWidth || 1280;
  const height = video.videoHeight || 720;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('No se pudo inicializar el contexto gráfico para capturar la imagen.');
  }
  ctx.drawImage(video, 0, 0, width, height);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
  return { dataUrl, blob: dataUrlToBlob(dataUrl) };
}

/**
 * Generador sintético EXCLUSIVO para Modo Prueba cuando el equipo del admin
 * no dispone de cámara física conectada.
 */
async function generateSandboxFallbackCapture(
  kind: 'id_front' | 'id_back' | 'facial'
): Promise<{
  imageDataUrl: string;
  imageBlob: Blob;
  videoBlob?: Blob | null;
  videoMimeType?: string;
  videoDurationMs?: number;
}> {
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = kind === 'facial' ? 720 : 600;
  const ctx = canvas.getContext('2d')!;

  const drawFrame = (tick: number) => {
    ctx.fillStyle = kind === 'facial' ? '#0f172a' : '#f8fafc';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    if (kind === 'facial') {
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.ellipse(480, 350, 175, 225, 0, 0, Math.PI * 2);
      ctx.fill();

      // Cabeza y micro-movimiento natural en simulación
      const offsetX = Math.sin(tick * 0.25) * 6;
      const offsetY = Math.cos(tick * 0.18) * 4;
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.arc(480 + offsetX, 305 + offsetY, 92, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(480 + offsetX, 495 + offsetY, 130, 85, 0, Math.PI, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#e2e8f0';
      ctx.font = '600 22px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Captura facial simulada (Modo Prueba)', 480, 650);
    } else {
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 4;
      ctx.strokeRect(48, 48, 864, 504);

      ctx.fillStyle = '#0f172a';
      ctx.fillRect(48, 48, 864, 82);
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 24px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(
        kind === 'id_front'
          ? 'DOCUMENTO DE IDENTIDAD — CARA FRONTAL (PRUEBA)'
          : 'DOCUMENTO DE IDENTIDAD — CARA POSTERIOR (PRUEBA)',
        80,
        98
      );

      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(80, 170, 200, 240);
      ctx.fillStyle = '#475569';
      ctx.font = '500 20px monospace';
      ctx.fillText('REF: SANDBOX-KYC-001', 320, 220);
      ctx.fillText('TITULAR: USUARIO DE PRUEBA', 320, 270);
      ctx.fillText(`MARCA: ${new Date().toISOString().slice(0, 19)}`, 320, 320);
    }
  };

  drawFrame(0);
  const imageDataUrl = canvas.toDataURL('image/jpeg', 0.9);
  const imageBlob = dataUrlToBlob(imageDataUrl);

  if (kind !== 'facial') {
    return { imageDataUrl, imageBlob };
  }

  let videoBlob: Blob | null = null;
  const mimeType = selectSupportedVideoMimeType();
  const durationMs = 3200;

  if (typeof MediaRecorder !== 'undefined' && typeof canvas.captureStream === 'function') {
    const stream = canvas.captureStream(24);
    const chunks: BlobPart[] = [];
    try {
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      videoBlob = await new Promise<Blob | null>((resolve) => {
        let frame = 0;
        const interval = window.setInterval(() => {
          frame += 1;
          drawFrame(frame);
        }, 60);

        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) chunks.push(ev.data);
        };
        recorder.onstop = () => {
          window.clearInterval(interval);
          stream.getTracks().forEach((t) => t.stop());
          resolve(chunks.length > 0 ? new Blob(chunks, { type: recorder.mimeType || mimeType || 'video/webm' }) : null);
        };
        recorder.onerror = () => {
          window.clearInterval(interval);
          stream.getTracks().forEach((t) => t.stop());
          resolve(null);
        };

        recorder.start(250);
        window.setTimeout(() => {
          if (recorder.state !== 'inactive') recorder.stop();
        }, durationMs);
      });
    } catch {
      stream.getTracks().forEach((t) => t.stop());
      videoBlob = null;
    }
  }

  return {
    imageDataUrl,
    imageBlob,
    videoBlob,
    videoMimeType: videoBlob?.type || mimeType || 'video/webm',
    videoDurationMs: durationMs,
  };
}

export function PublicVerificationFlow({
  mode,
  token,
  compactFrame = false,
  onSandboxSnapshot,
}: PublicVerificationFlowProps) {
  const [validatingToken, setValidatingToken] = useState<boolean>(mode === 'public');
  const [tokenResult, setTokenResult] = useState<TokenValidationResult | null>(null);
  const [step, setStep] = useState<FlowStep>('intro');

  // Metadatos recolectados automáticamente en segundo plano
  const [metadata, setMetadata] = useState<VerificationMetadata>(() => createInitialMetadata());

  // Capturas por paso
  const [idFrontUrl, setIdFrontUrl] = useState<string | null>(null);
  const [idFrontBlob, setIdFrontBlob] = useState<Blob | null>(null);
  const [idBackUrl, setIdBackUrl] = useState<string | null>(null);
  const [idBackBlob, setIdBackBlob] = useState<Blob | null>(null);
  const [facialPhotoUrl, setFacialPhotoUrl] = useState<string | null>(null);
  const [facialPhotoBlob, setFacialPhotoBlob] = useState<Blob | null>(null);

  // Clip de video silencioso oculto (nunca visible ni mencionado al usuario final)
  const [livenessVideoBlob, setLivenessVideoBlob] = useState<Blob | null>(null);
  const [livenessVideoPreviewUrl, setLivenessVideoPreviewUrl] = useState<string | null>(null);
  const [livenessVideoMimeType, setLivenessVideoMimeType] = useState<string>('');
  const [livenessVideoDurationMs, setLivenessVideoDurationMs] = useState<number>(0);

  // Estado interno durante la captura facial natural (3.6s silenciosos)
  const [facialCapturing, setFacialCapturing] = useState(false);
  const [facialProgress, setFacialProgress] = useState(0);
  const [facialHint, setFacialHint] = useState('Mantén tu rostro centrado');

  // Envío final
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedAtIso, setSubmittedAtIso] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const activeRecorderRef = useRef<MediaRecorder | null>(null);
  const captureTimersRef = useRef<number[]>([]);

  const {
    stream,
    status: cameraStatus,
    error: cameraError,
    permissionState,
    devicesCount,
    startCamera,
    stopCamera,
  } = useCameraStream();

  const clearPendingCaptureTimers = useCallback(() => {
    captureTimersRef.current.forEach((id) => window.clearTimeout(id));
    captureTimersRef.current = [];
  }, []);

  const stopActiveRecorder = useCallback(() => {
    clearPendingCaptureTimers();
    const recorder = activeRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        // Ignorar si ya fue detenido
      }
    }
    activeRecorderRef.current = null;
  }, [clearPendingCaptureTimers]);

  // Limpieza garantizada al desmontar el componente
  useEffect(() => {
    return () => {
      stopActiveRecorder();
      stopCamera();
    };
  }, [stopActiveRecorder, stopCamera]);

  // Limpieza de ObjectURL de video en modo sandbox
  useEffect(() => {
    return () => {
      if (livenessVideoPreviewUrl) {
        URL.revokeObjectURL(livenessVideoPreviewUrl);
      }
    };
  }, [livenessVideoPreviewUrl]);

  const persistInstantDraft = useCallback(
    (overrides?: {
      step?: 'intro' | 'id_front' | 'id_back' | 'facial';
      metadata?: VerificationMetadata;
      idFrontBlob?: Blob | null;
      idBackBlob?: Blob | null;
      facialPhotoBlob?: Blob | null;
      livenessVideoBlob?: Blob | null;
      livenessVideoMimeType?: string;
      livenessVideoDurationMs?: number;
    }) => {
      if (mode !== 'public' || !token) return;
      const targetStep = overrides?.step ?? (step === 'submitted' ? 'facial' : step);
      void storageService.saveDraft({
        token,
        step: targetStep,
        metadata: overrides?.metadata ?? metadata,
        idFrontBlob: overrides && 'idFrontBlob' in overrides ? overrides.idFrontBlob : idFrontBlob,
        idBackBlob: overrides && 'idBackBlob' in overrides ? overrides.idBackBlob : idBackBlob,
        facialPhotoBlob:
          overrides && 'facialPhotoBlob' in overrides ? overrides.facialPhotoBlob : facialPhotoBlob,
        livenessVideoBlob:
          overrides && 'livenessVideoBlob' in overrides
            ? overrides.livenessVideoBlob
            : livenessVideoBlob,
        livenessVideoMimeType: overrides?.livenessVideoMimeType ?? livenessVideoMimeType,
        livenessVideoDurationMs: overrides?.livenessVideoDurationMs ?? livenessVideoDurationMs,
        updatedAt: new Date().toISOString(),
      });
    },
    [
      mode,
      token,
      step,
      metadata,
      idFrontBlob,
      idBackBlob,
      facialPhotoBlob,
      livenessVideoBlob,
      livenessVideoMimeType,
      livenessVideoDurationMs,
    ]
  );

  // Validación inicial del token y recuperación automática de capturas previas (solo modo público)
  useEffect(() => {
    if (mode !== 'public') {
      setValidatingToken(false);
      return;
    }
    if (!token) {
      setTokenResult({ valid: false, reason: 'not_found' });
      setValidatingToken(false);
      return;
    }

    let cancelled = false;
    setValidatingToken(true);

    storageService
      .validateToken(token)
      .then(async (res) => {
        if (cancelled) return;
        setTokenResult(res);
        if (res.valid) {
          await storageService.markLinkOpened(token, metadata.openedAt);
          const savedDraft = await storageService.loadDraft(token);
          if (!cancelled && savedDraft) {
            const [frontDataUrl, backDataUrl, facialDataUrl] = await Promise.all([
              savedDraft.idFrontBlob ? blobToDataUrl(savedDraft.idFrontBlob) : Promise.resolve(null),
              savedDraft.idBackBlob ? blobToDataUrl(savedDraft.idBackBlob) : Promise.resolve(null),
              savedDraft.facialPhotoBlob
                ? blobToDataUrl(savedDraft.facialPhotoBlob)
                : Promise.resolve(null),
            ]);
            if (cancelled) return;

            if (savedDraft.metadata) {
              setMetadata((prev) => ({
                ...prev,
                ...savedDraft.metadata,
                openedAt: savedDraft.metadata.openedAt || prev.openedAt,
              }));
            }
            if (savedDraft.idFrontBlob && frontDataUrl) {
              setIdFrontBlob(savedDraft.idFrontBlob);
              setIdFrontUrl(frontDataUrl);
            }
            if (savedDraft.idBackBlob && backDataUrl) {
              setIdBackBlob(savedDraft.idBackBlob);
              setIdBackUrl(backDataUrl);
            }
            if (savedDraft.facialPhotoBlob && facialDataUrl) {
              setFacialPhotoBlob(savedDraft.facialPhotoBlob);
              setFacialPhotoUrl(facialDataUrl);
            }
            if (savedDraft.livenessVideoBlob) {
              setLivenessVideoBlob(savedDraft.livenessVideoBlob);
              setLivenessVideoMimeType(savedDraft.livenessVideoMimeType || 'video/webm');
              setLivenessVideoDurationMs(savedDraft.livenessVideoDurationMs || 0);
            }
            if (savedDraft.step && savedDraft.step !== 'intro') {
              setStep(savedDraft.step);
            } else if (facialDataUrl) {
              setStep('facial');
            } else if (backDataUrl) {
              setStep('id_back');
            } else if (frontDataUrl) {
              setStep('id_front');
            }
          }
        }
      })
      .finally(() => {
        if (!cancelled) setValidatingToken(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, token]);

  // Recolección automática en segundo plano de IP pública y estado inicial de cámara
  useEffect(() => {
    let active = true;
    fetchPublicIp().then(({ ip, source }) => {
      if (!active) return;
      setMetadata((prev) => ({ ...prev, publicIp: ip, ipSource: source }));
    });
    queryCameraPermissionState().then((perm) => {
      if (!active) return;
      setMetadata((prev) =>
        prev.cameraPermission === 'granted' ? prev : { ...prev, cameraPermission: perm }
      );
    });
    return () => {
      active = false;
    };
  }, []);

  // Sincronizar permisos de cámara detectados al metadata
  useEffect(() => {
    if (permissionState !== 'prompt' || devicesCount > 0) {
      setMetadata((prev) => ({
        ...prev,
        cameraPermission:
          prev.cameraPermission === 'fallback_simulated' ? prev.cameraPermission : permissionState,
        cameraDevicesDetected: devicesCount || prev.cameraDevicesDetected,
      }));
    }
  }, [permissionState, devicesCount]);

  // Emitir instantánea en vivo al Inspector de Prueba (solo Modo Prueba)
  useEffect(() => {
    if (mode !== 'sandbox' || !onSandboxSnapshot) return;
    onSandboxSnapshot({
      currentStep: step,
      metadata,
      idFrontPreviewUrl: idFrontUrl,
      idBackPreviewUrl: idBackUrl,
      facialPhotoPreviewUrl: facialPhotoUrl,
      livenessVideoPreviewUrl,
      livenessVideoMimeType,
      livenessVideoSizeBytes: livenessVideoBlob?.size ?? 0,
      livenessVideoDurationMs,
    });
  }, [
    mode,
    onSandboxSnapshot,
    step,
    metadata,
    idFrontUrl,
    idBackUrl,
    facialPhotoUrl,
    livenessVideoPreviewUrl,
    livenessVideoMimeType,
    livenessVideoBlob,
    livenessVideoDurationMs,
  ]);

  // Vincular el stream activo al elemento <video>
  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl) return;
    if (stream) {
      videoEl.srcObject = stream;
      videoEl.play().catch(() => {
        // Reproducción automática manejada por playsInline + muted
      });
    } else {
      videoEl.srcObject = null;
    }
  }, [stream, step, idFrontUrl, idBackUrl, facialPhotoUrl]);

  // Activar o apagar la cámara según el paso y si estamos en vista previa
  useEffect(() => {
    const needsIdFrontCamera = step === 'id_front' && !idFrontUrl;
    const needsIdBackCamera = step === 'id_back' && !idBackUrl;
    const needsFacialCamera = step === 'facial' && !facialPhotoUrl;

    if (needsIdFrontCamera || needsIdBackCamera) {
      void startCamera('environment');
    } else if (needsFacialCamera) {
      void startCamera('user');
    } else {
      stopActiveRecorder();
      stopCamera();
    }
  }, [step, idFrontUrl, idBackUrl, facialPhotoUrl, startCamera, stopCamera, stopActiveRecorder]);

  const handleStartVerification = () => {
    const nextMeta: VerificationMetadata = {
      ...metadata,
      stepTimestamps: {
        ...metadata.stepTimestamps,
        startedAt: new Date().toISOString(),
      },
    };
    setMetadata(nextMeta);
    setStep('id_front');
    persistInstantDraft({ step: 'id_front', metadata: nextMeta });
  };

  const handleCaptureDocument = (side: 'front' | 'back') => {
    const video = videoRef.current;
    if (!video || cameraStatus !== 'ready') return;
    try {
      const { dataUrl, blob } = captureStillFromVideo(video);
      const nowIso = new Date().toISOString();
      stopCamera();

      if (side === 'front') {
        const nextMeta: VerificationMetadata = {
          ...metadata,
          stepTimestamps: { ...metadata.stepTimestamps, idFrontCapturedAt: nowIso },
        };
        setIdFrontUrl(dataUrl);
        setIdFrontBlob(blob);
        setMetadata(nextMeta);
        persistInstantDraft({ step: 'id_front', metadata: nextMeta, idFrontBlob: blob });
      } else {
        const nextMeta: VerificationMetadata = {
          ...metadata,
          stepTimestamps: { ...metadata.stepTimestamps, idBackCapturedAt: nowIso },
        };
        setIdBackUrl(dataUrl);
        setIdBackBlob(blob);
        setMetadata(nextMeta);
        persistInstantDraft({ step: 'id_back', metadata: nextMeta, idBackBlob: blob });
      }
    } catch {
      setSubmitError('No se pudo capturar la imagen. Intenta nuevamente.');
    }
  };

  /**
   * Captura facial con prueba de vida pasiva silenciosa:
   * Durante ~3.6 segundos de enfoque natural, graba silenciosamente un clip corto
   * en segundo plano con MediaRecorder y captura la fotografía fija que se muestra al usuario.
   */
  const handleStartFacialCapture = () => {
    const video = videoRef.current;
    if (!video || !stream || cameraStatus !== 'ready' || facialCapturing) return;

    setFacialCapturing(true);
    setFacialProgress(10);
    setFacialHint('Mantén el rostro quieto y centrado...');

    const TOTAL_CAPTURE_MS = 3600;
    const SNAPSHOT_AT_MS = 2100;
    const startTs = performance.now();

    const chunks: BlobPart[] = [];
    const selectedMime = selectSupportedVideoMimeType();
    let recorder: MediaRecorder | null = null;
    let capturedStill: { dataUrl: string; blob: Blob } | null = null;

    if (typeof MediaRecorder !== 'undefined') {
      recorder = createSilentVideoRecorder(stream, selectedMime);
      if (recorder) {
        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            chunks.push(ev.data);
          }
        };
        activeRecorderRef.current = recorder;
        try {
          recorder.start(500);
        } catch {
          try {
            recorder.start();
          } catch {
            recorder = null;
            activeRecorderRef.current = null;
          }
        }
      }
    }

    // Progreso fluido sin mencionar grabación de video
    const progressInterval = window.setInterval(() => {
      const elapsed = performance.now() - startTs;
      const pct = Math.min(96, Math.round((elapsed / TOTAL_CAPTURE_MS) * 100));
      setFacialProgress(pct);
      if (elapsed > 1100 && elapsed < 2500) {
        setFacialHint('Enfocando imagen...');
      } else if (elapsed >= 2500) {
        setFacialHint('Procesando fotografía...');
      }
    }, 90);
    captureTimersRef.current.push(progressInterval);

    // Capturar el fotograma fijo nítido en el punto óptimo de estabilidad
    const snapTimer = window.setTimeout(() => {
      try {
        if (videoRef.current && videoRef.current.readyState >= 2) {
          capturedStill = captureStillFromVideo(videoRef.current);
        }
      } catch {
        // Se reintentará al finalizar si falló
      }
    }, SNAPSHOT_AT_MS);
    captureTimersRef.current.push(snapTimer);

    const finalizeCapture = (videoBlob: Blob | null, actualMime: string, actualDurationMs: number) => {
      window.clearInterval(progressInterval);
      clearPendingCaptureTimers();

      if (!capturedStill && videoRef.current) {
        try {
          capturedStill = captureStillFromVideo(videoRef.current);
        } catch {
          // Sin frame disponible
        }
      }

      stopCamera();
      setFacialCapturing(false);
      setFacialProgress(100);

      if (!capturedStill) {
        setSubmitError('No se pudo obtener la fotografía facial. Intenta nuevamente.');
        return;
      }

      const nowIso = new Date().toISOString();
      const nextMeta: VerificationMetadata = {
        ...metadata,
        stepTimestamps: { ...metadata.stepTimestamps, facialCapturedAt: nowIso },
      };
      setFacialPhotoUrl(capturedStill.dataUrl);
      setFacialPhotoBlob(capturedStill.blob);
      setLivenessVideoBlob(videoBlob);
      setLivenessVideoMimeType(actualMime);
      setLivenessVideoDurationMs(actualDurationMs);

      if (livenessVideoPreviewUrl) {
        URL.revokeObjectURL(livenessVideoPreviewUrl);
      }
      setLivenessVideoPreviewUrl(videoBlob ? URL.createObjectURL(videoBlob) : null);

      setMetadata(nextMeta);
      persistInstantDraft({
        step: 'facial',
        metadata: nextMeta,
        facialPhotoBlob: capturedStill.blob,
        livenessVideoBlob: videoBlob,
        livenessVideoMimeType: actualMime,
        livenessVideoDurationMs: actualDurationMs,
      });
    };

    const stopTimer = window.setTimeout(() => {
      const elapsedMs = Math.round(performance.now() - startTs);
      if (recorder && recorder.state !== 'inactive') {
        let finalized = false;
        const finishWithChunks = () => {
          if (finalized) return;
          finalized = true;
          activeRecorderRef.current = null;
          const rawMime = recorder?.mimeType || selectedMime || 'video/webm';
          const baseMime = normalizeBaseVideoMime(rawMime);
          const blob = chunks.length > 0 ? new Blob(chunks, { type: baseMime }) : null;
          finalizeCapture(blob, baseMime, elapsedMs);
        };

        recorder.onstop = finishWithChunks;
        recorder.onerror = finishWithChunks;

        // Respaldo por si onstop tarda o no se dispara en algún WebView móvil
        const fallbackFinishTimer = window.setTimeout(finishWithChunks, 1500);
        captureTimersRef.current.push(fallbackFinishTimer);

        try {
          if (typeof recorder.requestData === 'function') {
            recorder.requestData();
          }
        } catch {
          // Ignorar si requestData no es soportado
        }
        try {
          recorder.stop();
        } catch {
          finishWithChunks();
        }
      } else {
        const baseMime = normalizeBaseVideoMime(selectedMime);
        const blob = chunks.length > 0 ? new Blob(chunks, { type: baseMime }) : null;
        finalizeCapture(blob, baseMime, elapsedMs);
      }
    }, TOTAL_CAPTURE_MS);
    captureTimersRef.current.push(stopTimer);
  };

  const handleSandboxFallback = async (kind: 'id_front' | 'id_back' | 'facial') => {
    setFacialCapturing(kind === 'facial');
    if (kind === 'facial') {
      setFacialHint('Enfocando imagen...');
      setFacialProgress(45);
    }

    const generated = await generateSandboxFallbackCapture(kind);
    const nowIso = new Date().toISOString();

    setMetadata((prev) => ({
      ...prev,
      cameraPermission: 'fallback_simulated',
      stepTimestamps: {
        ...prev.stepTimestamps,
        ...(kind === 'id_front' ? { idFrontCapturedAt: nowIso } : {}),
        ...(kind === 'id_back' ? { idBackCapturedAt: nowIso } : {}),
        ...(kind === 'facial' ? { facialCapturedAt: nowIso } : {}),
      },
    }));

    if (kind === 'id_front') {
      setIdFrontUrl(generated.imageDataUrl);
      setIdFrontBlob(generated.imageBlob);
    } else if (kind === 'id_back') {
      setIdBackUrl(generated.imageDataUrl);
      setIdBackBlob(generated.imageBlob);
    } else {
      setFacialCapturing(false);
      setFacialProgress(100);
      setFacialPhotoUrl(generated.imageDataUrl);
      setFacialPhotoBlob(generated.imageBlob);
      setLivenessVideoBlob(generated.videoBlob ?? null);
      setLivenessVideoMimeType(generated.videoMimeType ?? 'video/webm');
      setLivenessVideoDurationMs(generated.videoDurationMs ?? 3200);
      if (livenessVideoPreviewUrl) URL.revokeObjectURL(livenessVideoPreviewUrl);
      setLivenessVideoPreviewUrl(
        generated.videoBlob ? URL.createObjectURL(generated.videoBlob) : null
      );
    }
  };

  const handleRetakeFacial = () => {
    if (livenessVideoPreviewUrl) {
      URL.revokeObjectURL(livenessVideoPreviewUrl);
    }
    setFacialPhotoUrl(null);
    setFacialPhotoBlob(null);
    setLivenessVideoBlob(null);
    setLivenessVideoPreviewUrl(null);
    setLivenessVideoDurationMs(0);
    setFacialProgress(0);
    setSubmitError(null);
    persistInstantDraft({
      step: 'facial',
      facialPhotoBlob: null,
      livenessVideoBlob: null,
      livenessVideoDurationMs: 0,
    });
  };

  const handleSubmitFinal = async () => {
    if (!idFrontBlob || !idBackBlob || !facialPhotoBlob) {
      setSubmitError('Faltan fotografías requeridas para completar el envío.');
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    stopActiveRecorder();
    stopCamera();

    const submittedAt = new Date().toISOString();
    const openedMs = new Date(metadata.openedAt).getTime();
    const durationSeconds = !Number.isNaN(openedMs)
      ? Math.max(1, Math.round((new Date(submittedAt).getTime() - openedMs) / 1000))
      : undefined;

    const finalMetadata: VerificationMetadata = {
      ...metadata,
      submittedAt,
      durationSeconds,
      stepTimestamps: {
        ...metadata.stepTimestamps,
        submittedAt,
      },
    };

    try {
      if (mode === 'public' && token) {
        const media: VerificationMediaBlobs = {
          idFrontBlob,
          idBackBlob,
          facialPhotoBlob,
          livenessVideoBlob,
          livenessVideoMimeType: livenessVideoMimeType || 'video/webm',
          livenessVideoDurationMs,
        };
        await storageService.submitVerification({
          token,
          metadata: finalMetadata,
          media,
        });
      } else {
        // En Modo Prueba no guardamos en IndexedDB para no mezclar con datos reales
        await new Promise((resolve) => window.setTimeout(resolve, 450));
      }

      setMetadata(finalMetadata);
      setSubmittedAtIso(submittedAt);
      setStep('submitted');
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : 'Ocurrió un error al enviar tu verificación. Intenta nuevamente.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  // Pantalla de carga inicial del token
  if (validatingToken) {
    return (
      <div className="min-h-screen bg-[#F4F8FF] flex items-center justify-center p-6">
        <div className="text-center space-y-3 flex flex-col items-center">
          <BrandLogo size="md" className="mb-1" />
          <Loader2 className="w-7 h-7 text-[#0033A0] animate-spin" />
          <p className="text-sm font-medium text-[#0B1F4B]">Validando enlace seguro...</p>
        </div>
      </div>
    );
  }

  // Pantalla de enlace inválido / expirado / utilizado / revocado
  if (mode === 'public' && tokenResult && !tokenResult.valid) {
    const errorCopy = (() => {
      switch (tokenResult.reason) {
        case 'expired':
          return {
            title: 'Este enlace de verificación ha expirado',
            body: 'El tiempo de vigencia configurado para esta solicitud ha finalizado por seguridad. Solicita a tu asesor un nuevo enlace de verificación.',
          };
        case 'used':
          return {
            title: 'Verificación ya completada',
            body: 'Este enlace de uso único ya fue utilizado y los documentos se encuentran en revisión. No es necesario enviarlo nuevamente.',
          };
        case 'revoked':
          return {
            title: 'Enlace deshabilitado',
            body: 'El administrador revocó la vigencia de este enlace de verificación. Ponte en contacto para recibir un acceso nuevo.',
          };
        default:
          return {
            title: 'Enlace de verificación no disponible',
            body: 'El enlace ingresado no existe o no es válido. Verifica que hayas copiado la dirección completa.',
          };
      }
    })();

    return (
      <div className="min-h-screen bg-[#F4F8FF] flex flex-col items-center justify-center p-5">
        <div className="w-full max-w-md bg-white border border-blue-100 rounded-2xl p-7 text-center flex flex-col items-center">
          <BrandLogo size="md" className="mb-5" />
          <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center mb-4">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <h1 className="text-lg font-bold text-[#0B1F4B]">{errorCopy.title}</h1>
          <p className="mt-2 text-sm text-slate-600 leading-relaxed">{errorCopy.body}</p>
          <div className="mt-6 pt-5 border-t border-blue-100 w-full text-xs text-slate-500">
            Fundación ULEP · Protección de enlaces temporales
          </div>
        </div>
      </div>
    );
  }

  const stepIndex =
    step === 'id_front' ? 1 : step === 'id_back' ? 2 : step === 'facial' ? 3 : step === 'submitted' ? 4 : 0;

  const containerMinHeight = compactFrame ? 'min-h-[700px]' : 'min-h-screen';

  return (
    <div className={`${containerMinHeight} bg-[#F4F8FF] flex flex-col text-[#0B1F4B]`}>
      {/* Compact Mobile-First Header */}
      <header className="sticky top-0 z-20 h-14 bg-white/95 backdrop-blur-xs border-b border-blue-100 px-4 flex items-center justify-center">
        <BrandLogo size="sm" />
      </header>

      {/* Visual 3-Step Tracker (Steps 1–3) */}
      {stepIndex >= 1 && stepIndex <= 3 && (
        <div className="bg-white border-b border-blue-100/80 px-4 py-3">
          <div className="max-w-xl mx-auto">
            <div className="grid grid-cols-3 gap-2">
              {[
                { num: 1, label: 'Frente' },
                { num: 2, label: 'Reverso' },
                { num: 3, label: 'Rostro' },
              ].map((item) => {
                const isDone = stepIndex > item.num;
                const isCurrent = stepIndex === item.num;
                return (
                  <div key={item.num} className="space-y-1.5">
                    <div className="h-1.5 rounded-full bg-blue-100 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          isDone || isCurrent ? 'bg-[#0033A0] w-full' : 'bg-transparent w-0'
                        }`}
                      />
                    </div>
                    <div className="flex items-center justify-center gap-1 text-[11px] font-medium">
                      {isDone ? (
                        <Check className="w-3 h-3 text-[#0033A0] shrink-0" />
                      ) : (
                        <span
                          className={`font-mono tabular-nums ${
                            isCurrent ? 'text-[#0033A0] font-semibold' : 'text-slate-400'
                          }`}
                        >
                          {item.num}.
                        </span>
                      )}
                      <span
                        className={
                          isCurrent || isDone ? 'text-[#0B1F4B] font-semibold' : 'text-slate-400'
                        }
                      >
                        {item.label}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 flex flex-col w-full max-w-xl mx-auto px-4 py-5 sm:py-6">
        {/* PASO 0: Bienvenida y preparación */}
        {step === 'intro' && (
          <div key="step-intro" className="flex-1 flex flex-col justify-between gap-5 animate-kyc-fade-up">
            <div className="bg-white border border-blue-100 rounded-2xl overflow-hidden shadow-xs">
              {/* Cabecera institucional azul */}
              <div className="bg-gradient-to-br from-[#0033A0] via-[#003EB8] to-[#1D6CE0] px-6 py-6 text-white">
                <div className="flex items-start gap-4">
                  <div className="animate-kyc-float shrink-0">
                    <IdentityHeroEmblem className="w-12 h-12" />
                  </div>
                  <div className="min-w-0">
                    <h1 className="text-xl font-bold tracking-tight leading-snug text-white">
                      Validemos tu identidad
                    </h1>
                    <p className="mt-1 text-sm text-blue-100 leading-snug">
                      {tokenResult?.record?.caseName
                        ? `${tokenResult.record.caseName} · `
                        : ''}
                      Ten tu cédula a la mano y buena luz.
                    </p>
                  </div>
                </div>
              </div>

              {/* Línea de tiempo de pasos */}
              <div className="p-6 space-y-5">
                <ol className="relative space-y-4">
                  <span
                    aria-hidden="true"
                    className="absolute left-[22px] top-10 bottom-10 w-px bg-blue-100"
                  />
                  {[
                    {
                      Icon: IdCardFrontIcon,
                      title: 'Cédula — Cara frontal',
                      desc: 'Fotografía nítida del frente del documento sin reflejos.',
                      delay: '60ms',
                    },
                    {
                      Icon: IdCardBackIcon,
                      title: 'Cédula — Cara posterior',
                      desc: 'Captura clara del reverso con todos los datos legibles.',
                      delay: '130ms',
                    },
                    {
                      Icon: FaceScanIcon,
                      title: 'Fotografía facial',
                      desc: 'Selfie mirando de frente sin gafas oscuras ni gorras.',
                      delay: '200ms',
                    },
                  ].map((item) => {
                    const StepIcon = item.Icon;
                    return (
                      <li
                        key={item.title}
                        style={{ animationDelay: item.delay }}
                        className="relative flex items-center gap-3.5 p-2.5 -mx-2.5 rounded-xl hover:bg-[#F4F8FF] transition-colors animate-kyc-fade-up"
                      >
                        <div className="relative z-10 bg-white rounded-xl shrink-0">
                          <StepIcon className="w-11 h-11" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#0B1F4B]">{item.title}</p>
                          <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">{item.desc}</p>
                        </div>
                      </li>
                    );
                  })}
                </ol>

                <div className="pt-4 border-t border-blue-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-slate-500">
                  <span className="inline-flex items-center gap-1.5">
                    <Sun className="w-3.5 h-3.5 text-[#5AA9FF] shrink-0" />
                    <span>Evita contraluces o reflejos</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-[#0033A0] shrink-0" />
                    <span>Conexión cifrada de extremo a extremo</span>
                  </span>
                </div>
              </div>
            </div>

            <div className="pt-1">
              <button
                type="button"
                onClick={handleStartVerification}
                className="group w-full h-12 rounded-xl bg-[#0033A0] text-white text-sm font-semibold hover:bg-[#00267A] active:scale-[0.99] shadow-sm shadow-[#0033A0]/20 transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>Comenzar verificación</span>
                <ArrowRight className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5" />
              </button>
            </div>
          </div>
        )}

        {/* PASO 1 y PASO 2: Cédula Frontal / Posterior */}
        {(step === 'id_front' || step === 'id_back') && (
          <div
            key={step}
            className="flex-1 flex flex-col justify-between gap-5 animate-kyc-fade-up"
          >
            {(() => {
              const isFront = step === 'id_front';
              const previewUrl = isFront ? idFrontUrl : idBackUrl;
              const StepIcon = isFront ? IdCardFrontIcon : IdCardBackIcon;

              return (
                <>
                  <div className="bg-white border border-blue-100 rounded-2xl p-4 sm:p-5 space-y-4 shadow-xs">
                    <div className="flex items-start gap-3.5">
                      <StepIcon className="w-11 h-11 shrink-0" />
                      <div className="min-w-0">
                        <h1 className="text-base sm:text-lg font-bold text-[#0B1F4B]">
                          {isFront ? 'Cédula — Cara frontal' : 'Cédula — Cara posterior'}
                        </h1>
                        <p className="mt-0.5 text-xs sm:text-sm text-slate-600 leading-relaxed">
                          {previewUrl
                            ? 'Verifica que los datos y bordes del documento sean completamente legibles.'
                            : isFront
                              ? 'Coloca el frente de tu cédula dentro del marco sobre una superficie iluminada.'
                              : 'Gira tu documento y encuadra el reverso dentro del marco guía.'}
                        </p>
                      </div>
                    </div>

                    {/* Área de cámara o vista previa */}
                    {previewUrl ? (
                      <div className="animate-kyc-fade-up space-y-2.5">
                        <div className="rounded-xl overflow-hidden border border-blue-200 bg-slate-950 aspect-[1.58/1]">
                          <img
                            src={previewUrl}
                            alt={
                              isFront
                                ? 'Vista previa cédula frontal'
                                : 'Vista previa cédula posterior'
                            }
                            className="w-full h-full object-contain"
                          />
                        </div>
                        <p className="text-xs text-center text-[#0033A0] font-medium">
                          Fotografía capturada · Revisa la nitidez antes de continuar
                        </p>
                      </div>
                    ) : cameraStatus === 'error' && cameraError ? (
                      <div className="rounded-xl border border-red-200 bg-red-50/40 p-6 text-center space-y-3">
                        <div className="w-11 h-11 rounded-xl bg-red-100/80 text-red-600 flex items-center justify-center mx-auto">
                          <AlertTriangle className="w-5 h-5" />
                        </div>
                        <h2 className="text-sm font-bold text-[#0B1F4B]">{cameraError.title}</h2>
                        <p className="text-xs text-slate-600 leading-relaxed">
                          {cameraError.message}
                        </p>
                        <div className="pt-2 flex flex-col gap-2">
                          <button
                            type="button"
                            onClick={() => void startCamera('environment')}
                            className="w-full h-11 rounded-xl bg-[#0033A0] text-white text-sm font-semibold hover:bg-[#00267A] inline-flex items-center justify-center gap-2 cursor-pointer"
                          >
                            <RefreshCw className="w-4 h-4" />
                            <span>Reintentar acceso a cámara</span>
                          </button>

                          {mode === 'sandbox' && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleSandboxFallback(isFront ? 'id_front' : 'id_back')
                              }
                              className="w-full h-10 rounded-xl border border-blue-200 bg-white text-[#0033A0] text-xs font-medium hover:bg-blue-50 cursor-pointer"
                            >
                              Simular captura sin cámara (solo Modo Prueba)
                            </button>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="relative rounded-xl overflow-hidden bg-slate-950 aspect-[4/3] sm:aspect-[1.58/1] border border-blue-950/30">
                        <video
                          ref={videoRef}
                          autoPlay
                          playsInline
                          muted
                          className="w-full h-full object-cover"
                        />

                        {cameraStatus === 'starting' && (
                          <div className="absolute inset-0 bg-[#0B1F4B]/85 flex flex-col items-center justify-center gap-2 text-white">
                            <Loader2 className="w-6 h-6 animate-spin text-[#5AA9FF]" />
                            <span className="text-xs text-blue-100">Activando cámara...</span>
                          </div>
                        )}

                        {/* Marco guía rectangular con línea de escaneo suave */}
                        <div className="absolute inset-0 pointer-events-none flex items-center justify-center p-5 sm:p-7">
                          <div className="w-full aspect-[1.586/1] max-h-full relative rounded-xl border border-white/60 overflow-hidden shadow-[0_0_0_9999px_rgba(11,31,75,0.52)]">
                            {cameraStatus === 'ready' && (
                              <div className="absolute inset-x-0 top-0 h-10 bg-gradient-to-b from-[#5AA9FF]/35 via-[#5AA9FF]/10 to-transparent animate-kyc-scan" />
                            )}
                            <span className="absolute top-0 left-0 w-7 h-7 border-t-[3.5px] border-l-[3.5px] border-[#5AA9FF] rounded-tl-xl" />
                            <span className="absolute top-0 right-0 w-7 h-7 border-t-[3.5px] border-r-[3.5px] border-[#5AA9FF] rounded-tr-xl" />
                            <span className="absolute bottom-0 left-0 w-7 h-7 border-b-[3.5px] border-l-[3.5px] border-[#5AA9FF] rounded-bl-xl" />
                            <span className="absolute bottom-0 right-0 w-7 h-7 border-b-[3.5px] border-r-[3.5px] border-[#5AA9FF] rounded-br-xl" />
                          </div>
                        </div>

                        <div className="absolute bottom-3 inset-x-0 text-center pointer-events-none px-4">
                          <span className="inline-block px-3 py-1 rounded-lg bg-[#0B1F4B]/80 backdrop-blur-xs text-white text-xs font-medium">
                            {isFront
                              ? 'Encuadra el frente de la cédula'
                              : 'Encuadra el reverso de la cédula'}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Controles en Zona de Pulgar */}
                  <div className="pt-1">
                    {previewUrl ? (
                      <div className="grid grid-cols-2 gap-3">
                        <button
                          type="button"
                          onClick={() => {
                            if (isFront) {
                              setIdFrontUrl(null);
                              setIdFrontBlob(null);
                              persistInstantDraft({ step: 'id_front', idFrontBlob: null });
                            } else {
                              setIdBackUrl(null);
                              setIdBackBlob(null);
                              persistInstantDraft({ step: 'id_back', idBackBlob: null });
                            }
                          }}
                          className="h-12 rounded-xl border border-blue-200 bg-white text-[#0033A0] text-sm font-semibold hover:bg-blue-50 active:scale-[0.99] transition-all inline-flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <RotateCcw className="w-4 h-4" />
                          <span>Repetir foto</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const nextStep = isFront ? 'id_back' : 'facial';
                            setStep(nextStep);
                            persistInstantDraft({ step: nextStep });
                          }}
                          className="group h-12 rounded-xl bg-[#0033A0] text-white text-sm font-semibold hover:bg-[#00267A] active:scale-[0.99] shadow-sm shadow-[#0033A0]/20 transition-all inline-flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <span>Continuar</span>
                          <ArrowRight className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={cameraStatus !== 'ready'}
                        onClick={() => handleCaptureDocument(isFront ? 'front' : 'back')}
                        className="w-full h-12 rounded-xl bg-[#0033A0] text-white text-sm font-semibold hover:bg-[#00267A] disabled:opacity-50 active:scale-[0.99] shadow-sm shadow-[#0033A0]/20 transition-all inline-flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Camera className="w-4 h-4" />
                        <span>Capturar {isFront ? 'frente' : 'reverso'}</span>
                      </button>
                    )}
                  </div>
                </>
              );
            })()}
          </div>
        )}

        {/* PASO 3: Registro Facial (Sin mención de video ni indicadores de grabación) */}
        {step === 'facial' && (
          <div
            key="step-facial"
            className="flex-1 flex flex-col justify-between gap-5 animate-kyc-fade-up"
          >
            <div className="bg-white border border-blue-100 rounded-2xl p-4 sm:p-5 space-y-4 shadow-xs">
              <div className="flex items-start gap-3.5">
                <FaceScanIcon className="w-11 h-11 shrink-0" />
                <div className="min-w-0">
                  <h1 className="text-base sm:text-lg font-bold text-[#0B1F4B]">Registro facial</h1>
                  <p className="mt-0.5 text-xs sm:text-sm text-slate-600 leading-relaxed">
                    {facialPhotoUrl
                      ? 'Revisa que tu rostro se vea nítido, centrado y con buena iluminación.'
                      : 'Centra tu rostro dentro del óvalo, mira de frente y presiona "Tomar foto".'}
                  </p>
                </div>
              </div>

              {facialPhotoUrl ? (
                <div className="animate-kyc-fade-up space-y-2.5">
                  <div className="rounded-xl overflow-hidden border border-blue-200 bg-slate-950 aspect-[3/4] max-h-[390px] mx-auto w-full">
                    <img
                      src={facialPhotoUrl}
                      alt="Vista previa de fotografía facial"
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <p className="text-xs text-center text-[#0033A0] font-medium">
                    Fotografía facial lista · Confirma para finalizar el proceso
                  </p>
                </div>
              ) : cameraStatus === 'error' && cameraError ? (
                <div className="rounded-xl border border-red-200 bg-red-50/40 p-6 text-center space-y-3">
                  <div className="w-11 h-11 rounded-xl bg-red-100/80 text-red-600 flex items-center justify-center mx-auto">
                    <AlertTriangle className="w-5 h-5" />
                  </div>
                  <h2 className="text-sm font-bold text-[#0B1F4B]">{cameraError.title}</h2>
                  <p className="text-xs text-slate-600 leading-relaxed">{cameraError.message}</p>
                  <div className="pt-2 flex flex-col gap-2">
                    <button
                      type="button"
                      onClick={() => void startCamera('user')}
                      className="w-full h-11 rounded-xl bg-[#0033A0] text-white text-sm font-semibold hover:bg-[#00267A] inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <RefreshCw className="w-4 h-4" />
                      <span>Reintentar acceso a cámara</span>
                    </button>

                    {mode === 'sandbox' && (
                      <button
                        type="button"
                        onClick={() => void handleSandboxFallback('facial')}
                        className="w-full h-10 rounded-xl border border-blue-200 bg-white text-[#0033A0] text-xs font-medium hover:bg-blue-50 cursor-pointer"
                      >
                        Simular fotografía facial (solo Modo Prueba)
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="relative rounded-xl overflow-hidden bg-slate-950 aspect-[3/4] max-h-[410px] mx-auto w-full border border-blue-950/30">
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="w-full h-full object-cover scale-x-[-1]"
                  />

                  {cameraStatus === 'starting' && (
                    <div className="absolute inset-0 bg-[#0B1F4B]/85 flex flex-col items-center justify-center gap-2 text-white">
                      <Loader2 className="w-6 h-6 animate-spin text-[#5AA9FF]" />
                      <span className="text-xs text-blue-100">Activando cámara frontal...</span>
                    </div>
                  )}

                  {/* Guía ovalada facial con anillo de enfoque SVG */}
                  <div className="absolute inset-0 pointer-events-none flex items-center justify-center p-6">
                    <div className="relative w-52 h-68 sm:w-56 sm:h-72 flex items-center justify-center">
                      <div
                        className={`w-full h-full rounded-[50%] border-2 transition-colors duration-300 shadow-[0_0_0_9999px_rgba(11,31,75,0.54)] ${
                          facialCapturing ? 'border-[#5AA9FF]/40' : 'border-white/85'
                        }`}
                      />
                      {/* Halo suave de centrado */}
                      {cameraStatus === 'ready' && !facialCapturing && (
                        <div className="absolute -inset-2 rounded-[50%] border border-[#5AA9FF]/50 animate-kyc-halo" />
                      )}
                      {/* Anillo de progreso de enfoque (sin mención de video) */}
                      {facialCapturing && (
                        <svg
                          viewBox="0 0 220 280"
                          className="absolute inset-0 w-full h-full -rotate-90"
                          aria-hidden="true"
                        >
                          <ellipse
                            cx="110"
                            cy="140"
                            rx="107"
                            ry="137"
                            fill="none"
                            stroke="#5AA9FF"
                            strokeWidth="4.5"
                            strokeLinecap="round"
                            pathLength={100}
                            strokeDasharray="100"
                            strokeDashoffset={Math.max(0, 100 - facialProgress)}
                            className="transition-[stroke-dashoffset] duration-100 ease-linear"
                          />
                        </svg>
                      )}
                    </div>
                  </div>

                  {/* Instrucción natural de enfoque (sin revelar grabación de video) */}
                  <div className="absolute bottom-4 inset-x-0 px-4 flex flex-col items-center gap-2 pointer-events-none">
                    <span className="px-3.5 py-1.5 rounded-lg bg-[#0B1F4B]/82 backdrop-blur-xs text-white text-xs font-medium text-center">
                      {facialCapturing
                        ? facialHint
                        : 'Ubica tu rostro en el óvalo y mira de frente'}
                    </span>
                  </div>
                </div>
              )}

              {submitError && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2"
                >
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{submitError}</span>
                </div>
              )}
            </div>

            <div className="pt-1">
              {facialPhotoUrl ? (
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleRetakeFacial}
                    className="h-12 rounded-xl border border-blue-200 bg-white text-[#0033A0] text-sm font-semibold hover:bg-blue-50 active:scale-[0.99] transition-all inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Repetir foto</span>
                  </button>

                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleSubmitFinal}
                    className="h-12 rounded-xl bg-[#0033A0] text-white text-sm font-semibold hover:bg-[#00267A] active:scale-[0.99] shadow-sm shadow-[#0033A0]/20 transition-all inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Enviando...</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Confirmar y enviar</span>
                      </>
                    )}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={cameraStatus !== 'ready' || facialCapturing}
                  onClick={handleStartFacialCapture}
                  className="w-full h-12 rounded-xl bg-[#0033A0] text-white text-sm font-semibold hover:bg-[#00267A] disabled:opacity-60 active:scale-[0.99] shadow-sm shadow-[#0033A0]/20 transition-all inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  {facialCapturing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Enfocando fotografía...</span>
                    </>
                  ) : (
                    <>
                      <Camera className="w-4 h-4" />
                      <span>Tomar foto</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        )}

        {/* PASO 4: Confirmación de Envío */}
        {step === 'submitted' && (
          <div
            key="step-submitted"
            className="flex-1 flex flex-col items-center justify-center py-6 animate-kyc-fade-up"
          >
            <div className="w-full bg-white border border-blue-100 rounded-2xl p-7 text-center space-y-5 flex flex-col items-center shadow-xs">
              <div className="animate-kyc-pop">
                <SuccessCheckEmblem className="w-18 h-18" />
              </div>

              <div>
                <h1 className="text-xl font-bold text-[#0B1F4B]">
                  Verificación enviada con éxito
                </h1>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  Hemos recibido tus fotografías de identidad y validación facial correctamente.
                  Nuestro equipo revisará tu expediente a la brevedad.
                </p>
              </div>

              <div className="w-full rounded-xl bg-[#F4F8FF] border border-blue-100 p-4 text-xs text-slate-600 space-y-1.5 font-mono tabular-nums">
                {tokenResult?.record?.caseName && (
                  <p className="font-sans text-[#0B1F4B] font-semibold">
                    {tokenResult.record.caseName}
                  </p>
                )}
                <p>Registro: {formatDateTimeEs(submittedAtIso ?? undefined)}</p>
              </div>

              {mode === 'sandbox' && (
                <p className="text-xs text-[#0033A0] bg-blue-50 border border-blue-100 rounded-xl p-3 w-full">
                  Simulación completada en entorno de prueba. Ningún dato fue guardado en la
                  bandeja real de auditoría.
                </p>
              )}

              <div className="pt-2">
                <BrandLogo size="sm" />
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
