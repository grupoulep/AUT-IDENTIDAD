import { useCallback, useEffect, useRef, useState } from 'react';
import type { CameraPermissionState } from '../types/kyc';

export interface CameraStreamError {
  code: 'denied' | 'not_found' | 'in_use' | 'insecure_context' | 'unknown';
  title: string;
  message: string;
}

export interface UseCameraStreamResult {
  stream: MediaStream | null;
  status: 'idle' | 'starting' | 'ready' | 'error';
  error: CameraStreamError | null;
  permissionState: CameraPermissionState;
  devicesCount: number;
  startCamera: (facingMode: 'environment' | 'user') => Promise<MediaStream | null>;
  stopCamera: () => void;
}

function mapCameraError(err: unknown): {
  error: CameraStreamError;
  permission: CameraPermissionState;
} {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return {
      permission: 'unavailable',
      error: {
        code: 'insecure_context',
        title: 'Cámara no disponible en este entorno',
        message:
          'El navegador bloqueó el acceso a la cámara porque la conexión no es segura (HTTPS) o el dispositivo no expone la API multimedia.',
      },
    };
  }

  const domErr = err as DOMException | undefined;
  const name = domErr?.name ?? '';

  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return {
      permission: 'denied',
      error: {
        code: 'denied',
        title: 'Permiso de cámara denegado',
        message:
          'Bloqueaste el acceso a la cámara. Haz clic en el icono de candado o cámara en la barra de direcciones de tu navegador, habilita el permiso de cámara y presiona "Reintentar acceso".',
      },
    };
  }

  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return {
      permission: 'unavailable',
      error: {
        code: 'not_found',
        title: 'No se detectó ninguna cámara',
        message:
          'No encontramos una cámara conectada en este dispositivo. Conecta una cámara web o abre este enlace desde un teléfono móvil.',
      },
    };
  }

  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return {
      permission: 'denied',
      error: {
        code: 'in_use',
        title: 'La cámara está siendo utilizada por otra aplicación',
        message:
          'Cierra otras pestañas o aplicaciones que estén usando la cámara (como videollamadas) e intenta nuevamente.',
      },
    };
  }

  return {
    permission: 'unavailable',
    error: {
      code: 'unknown',
      title: 'No se pudo iniciar la cámara',
      message:
        'Ocurrió un problema inesperado al activar la cámara. Verifica los permisos del navegador e intenta nuevamente.',
    },
  };
}

export function stopMediaStream(stream: MediaStream | null): void {
  if (!stream) return;
  stream.getTracks().forEach((track) => {
    try {
      track.stop();
    } catch {
      // Ignorar si la pista ya estaba detenida
    }
  });
}

export function useCameraStream(): UseCameraStreamResult {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [status, setStatus] = useState<'idle' | 'starting' | 'ready' | 'error'>('idle');
  const [error, setError] = useState<CameraStreamError | null>(null);
  const [permissionState, setPermissionState] = useState<CameraPermissionState>('prompt');
  const [devicesCount, setDevicesCount] = useState<number>(0);

  const activeStreamRef = useRef<MediaStream | null>(null);
  const requestIdRef = useRef<number>(0);
  const mountedRef = useRef<boolean>(true);

  const stopCamera = useCallback(() => {
    requestIdRef.current += 1;
    if (activeStreamRef.current) {
      stopMediaStream(activeStreamRef.current);
      activeStreamRef.current = null;
    }
    if (mountedRef.current) {
      setStream(null);
      setStatus('idle');
    }
  }, []);

  const startCamera = useCallback(
    async (facingMode: 'environment' | 'user'): Promise<MediaStream | null> => {
      // Apaga cualquier stream anterior antes de solicitar uno nuevo
      if (activeStreamRef.current) {
        stopMediaStream(activeStreamRef.current);
        activeStreamRef.current = null;
      }

      const currentReqId = ++requestIdRef.current;

      if (mountedRef.current) {
        setStream(null);
        setError(null);
        setStatus('starting');
      }

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        const mapped = mapCameraError(null);
        if (mountedRef.current && requestIdRef.current === currentReqId) {
          setError(mapped.error);
          setPermissionState(mapped.permission);
          setStatus('error');
        }
        return null;
      }

      const primaryConstraints: MediaStreamConstraints = {
        audio: false,
        video: {
          facingMode: { ideal: facingMode },
          width: { ideal: facingMode === 'environment' ? 1920 : 1280 },
          height: { ideal: facingMode === 'environment' ? 1080 : 720 },
        },
      };

      const fallbackConstraints: MediaStreamConstraints = {
        audio: false,
        video: true,
      };

      try {
        let obtainedStream: MediaStream;
        try {
          obtainedStream = await navigator.mediaDevices.getUserMedia(primaryConstraints);
        } catch (primaryErr) {
          const errName = (primaryErr as DOMException)?.name;
          if (errName === 'OverconstrainedError' || errName === 'ConstraintNotSatisfiedError') {
            obtainedStream = await navigator.mediaDevices.getUserMedia(fallbackConstraints);
          } else {
            throw primaryErr;
          }
        }

        // Si el componente se desmontó o hubo una nueva solicitud mientras esperábamos, apagar inmediatamente
        if (!mountedRef.current || requestIdRef.current !== currentReqId) {
          stopMediaStream(obtainedStream);
          return null;
        }

        let detectedCount = 1;
        try {
          const devices = await navigator.mediaDevices.enumerateDevices();
          detectedCount = devices.filter((d) => d.kind === 'videoinput').length;
        } catch {
          // Ignorar error de enumeración
        }

        activeStreamRef.current = obtainedStream;
        setStream(obtainedStream);
        setDevicesCount(detectedCount);
        setPermissionState('granted');
        setError(null);
        setStatus('ready');
        return obtainedStream;
      } catch (err) {
        if (!mountedRef.current || requestIdRef.current !== currentReqId) {
          return null;
        }
        const mapped = mapCameraError(err);
        setError(mapped.error);
        setPermissionState(mapped.permission);
        setStatus('error');
        return null;
      }
    },
    []
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestIdRef.current += 1;
      if (activeStreamRef.current) {
        stopMediaStream(activeStreamRef.current);
        activeStreamRef.current = null;
      }
    };
  }, []);

  return {
    stream,
    status,
    error,
    permissionState,
    devicesCount,
    startCamera,
    stopCamera,
  };
}
