import React, { useCallback, useState } from 'react';
import {
  Smartphone,
  Monitor,
  RotateCcw,
  PanelRightClose,
  PanelRightOpen,
  VolumeX,
} from 'lucide-react';
import type { TestSimulationSnapshot } from '../../types/kyc';
import { PublicVerificationFlow } from '../public/PublicVerificationFlow';
import {
  formatBytes,
  formatDateTimeEs,
  translateCameraPermission,
} from '../../services/metadataService';

const STEP_LABELS: Record<TestSimulationSnapshot['currentStep'], string> = {
  intro: 'Bienvenida',
  id_front: 'Paso 1 · Cédula frontal',
  id_back: 'Paso 2 · Cédula posterior',
  facial: 'Paso 3 · Registro facial',
  submitted: 'Paso 4 · Enviado (sandbox)',
};

export function TestModeSimulator() {
  const [viewportMode, setViewportMode] = useState<'mobile' | 'desktop'>('mobile');
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(true);
  const [simulationKey, setSimulationKey] = useState<number>(1);
  const [snapshot, setSnapshot] = useState<TestSimulationSnapshot | null>(null);

  const handleReset = () => {
    setSnapshot(null);
    setSimulationKey((prev) => prev + 1);
  };

  const handleSnapshot = useCallback((next: TestSimulationSnapshot) => {
    setSnapshot(next);
  }, []);

  return (
    <div className="space-y-5">
      {/* Barra de controles del simulador */}
      <div className="bg-white border border-blue-100 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[#0B1F4B]">
            Simulador interactivo de experiencia del usuario
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Entorno aislado: no consume tokens reales ni mezcla datos con la bandeja de auditoría.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Selector Vista Móvil vs Escritorio */}
          <div className="flex items-center gap-1 p-1 bg-blue-50/70 rounded-lg">
            <button
              type="button"
              onClick={() => setViewportMode('mobile')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                viewportMode === 'mobile'
                  ? 'bg-[#0033A0] text-white shadow-xs'
                  : 'text-slate-600 hover:text-[#0033A0]'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>Vista Móvil</span>
            </button>
            <button
              type="button"
              onClick={() => setViewportMode('desktop')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                viewportMode === 'desktop'
                  ? 'bg-[#0033A0] text-white shadow-xs'
                  : 'text-slate-600 hover:text-[#0033A0]'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
              <span>Vista Escritorio</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleReset}
            className="h-9 px-3.5 rounded-lg border border-blue-200 bg-white text-[#0033A0] text-xs font-medium hover:bg-blue-50 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reiniciar simulación</span>
          </button>

          <button
            type="button"
            onClick={() => setInspectorOpen((prev) => !prev)}
            className="h-9 px-3.5 rounded-lg bg-[#0033A0] text-white text-xs font-medium hover:bg-[#00267A] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            {inspectorOpen ? (
              <>
                <PanelRightClose className="w-3.5 h-3.5" />
                <span>Ocultar Inspector</span>
              </>
            ) : (
              <>
                <PanelRightOpen className="w-3.5 h-3.5" />
                <span>Inspector de Prueba</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Lienzo principal + Panel colapsable Inspector de Prueba */}
      <div className="flex flex-col xl:flex-row gap-6 items-start">
        {/* Vista previa simulada */}
        <div className="flex-1 w-full min-w-0 flex justify-center">
          {viewportMode === 'mobile' ? (
            <div className="w-full max-w-[404px] bg-slate-900 rounded-[40px] p-3 shadow-xl border border-slate-800">
              {/* Notch superior sutil */}
              <div className="w-28 h-5 bg-slate-950 rounded-b-2xl mx-auto mb-1.5 flex items-center justify-center">
                <div className="w-10 h-1 rounded-full bg-slate-800" />
              </div>
              <div className="rounded-[28px] overflow-hidden bg-slate-50 h-[720px] overflow-y-auto">
                <PublicVerificationFlow
                  key={simulationKey}
                  mode="sandbox"
                  compactFrame
                  onSandboxSnapshot={handleSnapshot}
                />
              </div>
            </div>
          ) : (
            <div className="w-full bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
              <div className="h-10 bg-slate-100 border-b border-slate-200 px-4 flex items-center gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-slate-300" />
                  <span className="w-2.5 h-2.5 rounded-full bg-slate-300" />
                  <span className="w-2.5 h-2.5 rounded-full bg-slate-300" />
                </div>
                <div className="ml-3 flex-1 max-w-md h-6 rounded bg-white border border-slate-200 px-2.5 flex items-center font-mono text-[11px] text-slate-500 truncate">
                  {typeof window !== 'undefined' ? window.location.origin : ''}/verificar/modo-prueba-sandbox
                </div>
              </div>
              <div className="max-h-[760px] overflow-y-auto">
                <PublicVerificationFlow
                  key={simulationKey}
                  mode="sandbox"
                  compactFrame
                  onSandboxSnapshot={handleSnapshot}
                />
              </div>
            </div>
          )}
        </div>

        {/* Panel lateral colapsable: Inspector de Prueba */}
        {inspectorOpen && (
          <aside className="w-full xl:w-[380px] shrink-0 bg-white border border-blue-100 rounded-xl p-5 space-y-5">
            <div className="pb-3 border-b border-blue-100 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#0B1F4B]">Inspector de Prueba</h3>
                <p className="text-xs text-slate-500">
                  Telemetría y capturas ocultas en tiempo real
                </p>
              </div>
              {snapshot && (
                <span className="text-xs font-medium text-[#0033A0] whitespace-nowrap">
                  {STEP_LABELS[snapshot.currentStep]}
                </span>
              )}
            </div>

            {snapshot ? (
              <>
                {/* Metadatos en tiempo real */}
                <div className="space-y-2.5">
                  <h4 className="text-xs font-semibold text-slate-700">
                    Metadatos capturados automáticamente
                  </h4>
                  <dl className="space-y-2 text-xs">
                    <div className="flex justify-between gap-3 py-1 border-b border-slate-100">
                      <dt className="text-slate-500">IP pública</dt>
                      <dd className="font-mono text-slate-900 text-right tabular-nums truncate">
                        {snapshot.metadata.publicIp}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3 py-1 border-b border-slate-100">
                      <dt className="text-slate-500">Sistema / Equipo</dt>
                      <dd className="text-slate-900 text-right">
                        {snapshot.metadata.operatingSystem} · {snapshot.metadata.deviceType}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3 py-1 border-b border-slate-100">
                      <dt className="text-slate-500">Navegador</dt>
                      <dd className="text-slate-900 text-right">{snapshot.metadata.browser}</dd>
                    </div>
                    <div className="flex justify-between gap-3 py-1 border-b border-slate-100">
                      <dt className="text-slate-500">Zona horaria</dt>
                      <dd className="font-mono text-slate-900 text-right">
                        {snapshot.metadata.timezone}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3 py-1 border-b border-slate-100">
                      <dt className="text-slate-500">Permiso cámara</dt>
                      <dd className="text-slate-900 text-right">
                        {translateCameraPermission(snapshot.metadata.cameraPermission)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3 py-1">
                      <dt className="text-slate-500">Apertura</dt>
                      <dd className="font-mono text-slate-900 text-right tabular-nums">
                        {formatDateTimeEs(snapshot.metadata.openedAt)}
                      </dd>
                    </div>
                  </dl>
                </div>

                {/* Fotografías capturadas */}
                <div className="space-y-2.5 pt-2 border-t border-slate-100">
                  <h4 className="text-xs font-semibold text-slate-700">
                    Fotografías recolectadas
                  </h4>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { label: 'Frontal', url: snapshot.idFrontPreviewUrl },
                      { label: 'Posterior', url: snapshot.idBackPreviewUrl },
                      { label: 'Facial', url: snapshot.facialPhotoPreviewUrl },
                    ].map((asset) => (
                      <div key={asset.label} className="space-y-1">
                        <div className="aspect-[4/3] rounded-lg border border-slate-200 bg-slate-50 overflow-hidden flex items-center justify-center">
                          {asset.url ? (
                            <img
                              src={asset.url}
                              alt={`Captura ${asset.label}`}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span className="text-[11px] text-slate-400">Pendiente</span>
                          )}
                        </div>
                        <span className="block text-[11px] text-slate-600 text-center">
                          {asset.label}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Clip silencioso de prueba de vida */}
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-700 inline-flex items-center gap-1.5">
                      <span>Video silencioso oculto</span>
                      <VolumeX className="w-3.5 h-3.5 text-slate-400" />
                    </span>
                    {snapshot.livenessVideoSizeBytes > 0 && (
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {formatBytes(snapshot.livenessVideoSizeBytes)} ·{' '}
                        {(snapshot.livenessVideoDurationMs / 1000).toFixed(1)}s
                      </span>
                    )}
                  </div>

                  {snapshot.livenessVideoPreviewUrl ? (
                    <div className="rounded-lg overflow-hidden border border-slate-200 bg-slate-950">
                      <video
                        src={snapshot.livenessVideoPreviewUrl}
                        controls
                        muted
                        playsInline
                        className="w-full aspect-[4/3] object-contain"
                      />
                      <div className="px-2.5 py-1.5 bg-slate-900 text-[11px] font-mono text-slate-300 flex items-center justify-between">
                        <span>{snapshot.livenessVideoMimeType || 'video/webm'}</span>
                        <span>Capturado en segundo plano</span>
                      </div>
                    </div>
                  ) : (
                    <div className="p-4 rounded-lg border border-dashed border-slate-200 bg-slate-50 text-xs text-slate-500 text-center">
                      Se grabará automáticamente de forma silenciosa al completar el Paso 3 (Registro
                      facial).
                    </div>
                  )}
                </div>
              </>
            ) : (
              <p className="text-xs text-slate-500">Inicializando telemetría de simulación...</p>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
