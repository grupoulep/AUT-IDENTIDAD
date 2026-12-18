import type { VerificationRecord, VerificationStatus } from '../types/kyc';
import { blobToDataUrl, resolveEffectiveStatus, storageService } from '../services/storageService';
import {
  formatBytes,
  formatDateTimeEs,
  formatDurationSeconds,
  translateCameraPermission,
} from '../services/metadataService';

function escapeHtml(value: string | number | null | undefined): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isSafeImageDataUrl(value: string | null | undefined): value is string {
  return typeof value === 'string' && /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(value);
}

export function buildSafeFilenameSlug(caseName: string, id: string): string {
  const slug = caseName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  return slug || id.slice(0, 8);
}

export function extensionFromMime(mime: string | undefined, fallback: string): string {
  const lower = (mime || '').toLowerCase();
  if (lower.includes('mp4')) return 'mp4';
  if (lower.includes('webm')) return 'webm';
  if (lower.includes('png')) return 'png';
  if (lower.includes('webp')) return 'webp';
  if (lower.includes('jpeg') || lower.includes('jpg')) return 'jpg';
  return fallback;
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function translateStatusLabel(status: VerificationStatus): string {
  switch (status) {
    case 'approved':
      return 'Aprobado';
    case 'rejected':
      return 'Rechazado';
    case 'completed':
      return 'Por revisar';
    case 'pending':
      return 'Pendiente';
    case 'revoked':
      return 'Revocado';
    case 'expired':
    default:
      return 'Expirado';
  }
}

export async function downloadPersonVideo(
  record: VerificationRecord
): Promise<{ ok: boolean; message?: string }> {
  const blobs = await storageService.getMediaBlobs(record.id);
  const videoBlob = blobs?.livenessVideoBlob ?? null;

  if (!videoBlob || videoBlob.size === 0) {
    return {
      ok: false,
      message: 'Este registro no cuenta con un video grabado disponible para descargar.',
    };
  }

  const mime = blobs?.livenessVideoMimeType || videoBlob.type || 'video/webm';
  const ext = extensionFromMime(mime, 'webm');
  const slug = buildSafeFilenameSlug(record.caseName, record.id);
  triggerBlobDownload(videoBlob, `video-${slug}.${ext}`);
  return { ok: true };
}

export async function downloadImageFromObjectUrl(
  objectUrl: string,
  baseName: string
): Promise<void> {
  const response = await fetch(objectUrl);
  const blob = await response.blob();
  const ext = extensionFromMime(blob.type, 'jpg');
  triggerBlobDownload(blob, `${baseName}.${ext}`);
}

export async function downloadPersonRecordJson(record: VerificationRecord): Promise<void> {
  const jsonContent = await storageService.exportVerificationDossierJson(record.id);
  const blob = new Blob([jsonContent], { type: 'application/json;charset=utf-8' });
  const slug = buildSafeFilenameSlug(record.caseName, record.id);
  triggerBlobDownload(blob, `expediente-kyc-${slug}.json`);
}

export async function downloadPersonRecordHtml(record: VerificationRecord): Promise<void> {
  const blobs = record.hasMedia ? await storageService.getMediaBlobs(record.id).catch(() => null) : null;

  let idFrontDataUrl: string | null = null;
  let idBackDataUrl: string | null = null;
  let facialPhotoDataUrl: string | null = null;

  if (blobs) {
    const [front, back, facial] = await Promise.all([
      blobToDataUrl(blobs.idFrontBlob).catch(() => null),
      blobToDataUrl(blobs.idBackBlob).catch(() => null),
      blobToDataUrl(blobs.facialPhotoBlob).catch(() => null),
    ]);
    idFrontDataUrl = isSafeImageDataUrl(front) ? front : null;
    idBackDataUrl = isSafeImageDataUrl(back) ? back : null;
    facialPhotoDataUrl = isSafeImageDataUrl(facial) ? facial : null;
  }

  const effectiveStatus = resolveEffectiveStatus(record);
  const meta = record.metadata;
  const audit = record.audit;
  const videoSize = blobs?.livenessVideoBlob?.size ?? record.mediaSummary?.livenessVideoSizeBytes ?? 0;
  const videoMime = blobs?.livenessVideoMimeType || record.mediaSummary?.livenessVideoMimeType || 'No registrado';
  const generatedAt = formatDateTimeEs(new Date().toISOString());

  const renderPhotoCard = (title: string, dataUrl: string | null) => `
    <div class="photo-card">
      <div class="photo-title">${escapeHtml(title)}</div>
      ${
        dataUrl
          ? `<img src="${dataUrl}" alt="${escapeHtml(title)}" class="photo-img" />`
          : `<div class="photo-empty">Sin imagen adjunta</div>`
      }
    </div>
  `;

  const html = `<!doctype html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Registro KYC — ${escapeHtml(record.caseName)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0B1F4B; background: #F4F8FF; margin: 0; padding: 28px; }
    .container { max-width: 960px; margin: 0 auto; background: #FFFFFF; border: 1px solid #DBEAFE; border-radius: 12px; padding: 28px; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0033A0; padding-bottom: 16px; margin-bottom: 22px; gap: 16px; flex-wrap: wrap; }
    .brand { font-size: 12px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #0033A0; }
    h1 { margin: 6px 0 4px; font-size: 22px; color: #0B1F4B; }
    .sub { font-size: 12px; color: #475569; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    .status { display: inline-block; padding: 6px 12px; border-radius: 6px; font-size: 12px; font-weight: 700; background: #EFF6FF; color: #0033A0; border: 1px solid #BFDBFE; }
    h2 { font-size: 14px; text-transform: uppercase; letter-spacing: 0.04em; color: #0033A0; margin: 24px 0 12px; border-bottom: 1px solid #E2E8F0; padding-bottom: 6px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
    .field { background: #F8FBFF; border: 1px solid #E2E8F0; border-radius: 8px; padding: 10px 12px; }
    .label { font-size: 11px; color: #64748B; margin-bottom: 4px; }
    .value { font-size: 13px; font-weight: 600; color: #0F172A; word-break: break-word; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
    .photos { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 16px; }
    .photo-card { border: 1px solid #CBD5E1; border-radius: 8px; overflow: hidden; background: #0F172A; }
    .photo-title { background: #FFFFFF; padding: 8px 12px; font-size: 12px; font-weight: 600; color: #0B1F4B; border-bottom: 1px solid #E2E8F0; }
    .photo-img { display: block; width: 100%; max-height: 300px; object-fit: contain; background: #0F172A; }
    .photo-empty { padding: 48px 16px; text-align: center; color: #94A3B8; font-size: 12px; background: #F8FAFC; }
    .notes { background: #F8FAFC; border: 1px solid #CBD5E1; border-radius: 8px; padding: 12px; font-size: 13px; white-space: pre-wrap; margin-top: 10px; }
    .footer { margin-top: 28px; padding-top: 14px; border-top: 1px solid #E2E8F0; font-size: 11px; color: #64748B; display: flex; justify-content: space-between; flex-wrap: wrap; gap: 8px; }
    @media print { body { background: #FFFFFF; padding: 0; } .container { border: none; padding: 0; } }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <div>
        <div class="brand">Fundación ULEP · Registro de Verificación de Identidad</div>
        <h1>${escapeHtml(record.caseName)}</h1>
        <div class="sub">ID: ${escapeHtml(record.id)}</div>
      </div>
      <div class="status">${escapeHtml(translateStatusLabel(effectiveStatus))}</div>
    </div>

    <h2>Datos del registro</h2>
    <div class="grid">
      <div class="field">
        <div class="label">Titular / Referencia del caso</div>
        <div class="value">${escapeHtml(record.caseName)}</div>
      </div>
      <div class="field">
        <div class="label">Documento esperado</div>
        <div class="value mono">${escapeHtml(record.expectedDocumentNumber || 'No especificado')}</div>
      </div>
      <div class="field">
        <div class="label">Estado actual</div>
        <div class="value">${escapeHtml(translateStatusLabel(effectiveStatus))}</div>
      </div>
      <div class="field">
        <div class="label">Fecha de creación</div>
        <div class="value mono">${escapeHtml(formatDateTimeEs(record.createdAt))}</div>
      </div>
      <div class="field">
        <div class="label">Vigencia / Expiración</div>
        <div class="value mono">${escapeHtml(formatDateTimeEs(record.expiresAt))}</div>
      </div>
      <div class="field">
        <div class="label">Fecha de envío</div>
        <div class="value mono">${escapeHtml(formatDateTimeEs(record.submittedAt))}</div>
      </div>
      <div class="field">
        <div class="label">Creado por</div>
        <div class="value">${escapeHtml(record.createdBy || 'Administrador')}</div>
      </div>
      <div class="field">
        <div class="label">Video de prueba de vida</div>
        <div class="value mono">${
          videoSize > 0
            ? `${escapeHtml(videoMime)} · ${escapeHtml(formatBytes(videoSize))}`
            : 'No registrado'
        }</div>
      </div>
    </div>

    <h2>Evidencia fotográfica</h2>
    <div class="photos">
      ${renderPhotoCard('Cédula — Cara frontal', idFrontDataUrl)}
      ${renderPhotoCard('Cédula — Cara posterior', idBackDataUrl)}
      ${renderPhotoCard('Fotografía facial', facialPhotoDataUrl)}
    </div>

    <h2>Metadatos y trazabilidad</h2>
    ${
      meta
        ? `<div class="grid">
            <div class="field"><div class="label">Dirección IP pública</div><div class="value mono">${escapeHtml(meta.publicIp)}</div></div>
            <div class="field"><div class="label">Sistema operativo y dispositivo</div><div class="value">${escapeHtml(meta.operatingSystem)} · ${escapeHtml(meta.deviceType)}</div></div>
            <div class="field"><div class="label">Navegador</div><div class="value">${escapeHtml(meta.browser)}</div></div>
            <div class="field"><div class="label">Zona horaria e idioma</div><div class="value">${escapeHtml(meta.timezone)} · ${escapeHtml(meta.language)}</div></div>
            <div class="field"><div class="label">Resolución de pantalla</div><div class="value mono">${escapeHtml(meta.screenResolution)}</div></div>
            <div class="field"><div class="label">Permisos de cámara</div><div class="value">${escapeHtml(translateCameraPermission(meta.cameraPermission))}</div></div>
            <div class="field"><div class="label">Apertura del enlace</div><div class="value mono">${escapeHtml(formatDateTimeEs(meta.openedAt))}</div></div>
            <div class="field"><div class="label">Duración del proceso</div><div class="value mono">${escapeHtml(formatDurationSeconds(meta.durationSeconds))}</div></div>
          </div>
          <div class="notes"><strong>User-Agent:</strong> ${escapeHtml(meta.userAgent)}</div>`
        : `<p style="font-size:13px;color:#64748B;">Aún no hay metadatos registrados para este enlace.</p>`
    }

    <h2>Dictamen de auditoría</h2>
    ${
      audit
        ? `<div class="grid">
            <div class="field"><div class="label">Resolución</div><div class="value">${escapeHtml(translateStatusLabel(audit.status))}</div></div>
            <div class="field"><div class="label">Revisado por</div><div class="value">${escapeHtml(audit.reviewedBy)}</div></div>
            <div class="field"><div class="label">Fecha de dictamen</div><div class="value mono">${escapeHtml(formatDateTimeEs(audit.reviewedAt))}</div></div>
          </div>
          ${audit.notes ? `<div class="notes">${escapeHtml(audit.notes)}</div>` : ''}`
        : `<p style="font-size:13px;color:#64748B;">Sin dictamen registrado todavía.</p>`
    }

    <div class="footer">
      <span>Fundación ULEP — Plataforma de Verificación de Identidad</span>
      <span>Generado: ${escapeHtml(generatedAt)}</span>
    </div>
  </div>
</body>
</html>`;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const slug = buildSafeFilenameSlug(record.caseName, record.id);
  triggerBlobDownload(blob, `registro-${slug}.html`);
}
