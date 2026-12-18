import type {
  AuditDecision,
  CreateLinkInput,
  DashboardMetrics,
  SubmitVerificationInput,
  TokenValidationResult,
  VerificationMediaBlobs,
  VerificationMediaUrls,
  VerificationRecord,
  VerificationStatus,
} from '../types/kyc';
import { getStoredAccessToken } from './authService';

/**
 * Interfaz desacoplada de persistencia KYC.
 *
 * Opera automáticamente contra el backend REST (`/api/*` en `server.ts`) para que
 * los enlaces `/verificar/:token` funcionen en cualquier navegador o dispositivo
 * móvil, e incluye respaldo automático en `IndexedDB` si se despliega solo el
 * frontend estático.
 */
export interface IVerificationStorageAdapter {
  createVerificationLink(input: CreateLinkInput): Promise<VerificationRecord>;
  listVerifications(): Promise<VerificationRecord[]>;
  getVerificationById(id: string): Promise<VerificationRecord | null>;
  getVerificationByToken(token: string): Promise<VerificationRecord | null>;
  validateToken(token: string): Promise<TokenValidationResult>;
  markLinkOpened(token: string, openedAt: string): Promise<void>;
  submitVerification(input: SubmitVerificationInput): Promise<VerificationRecord>;
  revokeVerificationLink(id: string): Promise<VerificationRecord>;
  saveAuditDecision(id: string, decision: AuditDecision): Promise<VerificationRecord>;
  deleteVerification(id: string): Promise<void>;
  getMediaBlobs(verificationId: string): Promise<VerificationMediaBlobs | null>;
  getMediaUrls(verificationId: string): Promise<VerificationMediaUrls | null>;
  exportVerificationDossierJson(verificationId: string): Promise<string>;
}

const DB_NAME = 'veriguard_kyc_db';
const DB_VERSION = 1;
const STORE_VERIFICATIONS = 'verifications';
const STORE_MEDIA = 'media_assets';

interface StoredMediaEntry {
  verificationId: string;
  idFrontBlob: Blob;
  idBackBlob: Blob;
  facialPhotoBlob: Blob;
  livenessVideoBlob: Blob | null;
  livenessVideoMimeType: string;
  livenessVideoDurationMs: number;
  savedAt: string;
}

function generateCryptoToken(byteLength = 24): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function generateRecordId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `kyc_${Date.now()}_${generateCryptoToken(8)}`;
}

export function resolveEffectiveStatus(
  record: VerificationRecord,
  nowMs = Date.now()
): VerificationStatus {
  if (record.status === 'pending') {
    const expiresMs = new Date(record.expiresAt).getTime();
    if (!Number.isNaN(expiresMs) && nowMs >= expiresMs) {
      return 'expired';
    }
  }
  return record.status;
}

export function computeDashboardMetrics(records: VerificationRecord[]): DashboardMetrics {
  const nowMs = Date.now();
  const metrics: DashboardMetrics = {
    total: records.length,
    pending: 0,
    completed: 0,
    approved: 0,
    rejected: 0,
    expired: 0,
  };

  for (const record of records) {
    const status = resolveEffectiveStatus(record, nowMs);
    if (status === 'pending') metrics.pending += 1;
    else if (status === 'completed') metrics.completed += 1;
    else if (status === 'approved') metrics.approved += 1;
    else if (status === 'rejected') metrics.rejected += 1;
    else if (status === 'expired' || status === 'revoked') metrics.expired += 1;
  }

  return metrics;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('No se pudo serializar el archivo binario.'));
      }
    };
    reader.onerror = () => reject(new Error('Error leyendo archivo binario.'));
    reader.readAsDataURL(blob);
  });
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64Data] = dataUrl.split(',');
  const mimeMatch = header.match(/data:(.*?);base64/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  const binary = atob(base64Data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

class IndexedDBStorageAdapter implements IVerificationStorageAdapter {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private openDb(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;

    this.dbPromise = new Promise((resolve, reject) => {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_VERIFICATIONS)) {
          const store = db.createObjectStore(STORE_VERIFICATIONS, { keyPath: 'id' });
          store.createIndex('token', 'token', { unique: true });
          store.createIndex('createdAt', 'createdAt', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_MEDIA)) {
          db.createObjectStore(STORE_MEDIA, { keyPath: 'verificationId' });
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        this.dbPromise = null;
        reject(request.error ?? new Error('No se pudo abrir IndexedDB.'));
      };
    });

    return this.dbPromise;
  }

  private async runTx<T>(
    storeNames: string | string[],
    mode: IDBTransactionMode,
    executor: (tx: IDBTransaction) => Promise<T> | IDBRequest<T>
  ): Promise<T> {
    const db = await this.openDb();
    const tx = db.transaction(storeNames, mode);
    const result = executor(tx);

    if (result instanceof Promise) {
      return result;
    }

    return new Promise<T>((resolve, reject) => {
      result.onsuccess = () => resolve(result.result);
      result.onerror = () => reject(result.error ?? new Error('Error en transacción IndexedDB.'));
    });
  }

  async createVerificationLink(input: CreateLinkInput): Promise<VerificationRecord> {
    const now = new Date();
    const expires = new Date(now.getTime() + Math.max(1, input.validityMinutes) * 60_000);

    const record: VerificationRecord = {
      id: generateRecordId(),
      token: generateCryptoToken(24),
      caseName: input.caseName.trim(),
      expectedDocumentNumber: input.expectedDocumentNumber?.trim() || undefined,
      createdAt: now.toISOString(),
      expiresAt: expires.toISOString(),
      validityMinutes: input.validityMinutes,
      singleUse: input.singleUse,
      status: 'pending',
      createdBy: input.createdBy,
      hasMedia: false,
    };

    await this.runTx(STORE_VERIFICATIONS, 'readwrite', (tx) =>
      tx.objectStore(STORE_VERIFICATIONS).put(record)
    );

    return record;
  }

  async listVerifications(): Promise<VerificationRecord[]> {
    const records = await this.runTx<VerificationRecord[]>(
      STORE_VERIFICATIONS,
      'readonly',
      (tx) => tx.objectStore(STORE_VERIFICATIONS).getAll()
    );

    const nowMs = Date.now();
    return records
      .map((rec) => ({
        ...rec,
        status: resolveEffectiveStatus(rec, nowMs),
      }))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  async getVerificationById(id: string): Promise<VerificationRecord | null> {
    const record = await this.runTx<VerificationRecord | undefined>(
      STORE_VERIFICATIONS,
      'readonly',
      (tx) => tx.objectStore(STORE_VERIFICATIONS).get(id)
    );
    if (!record) return null;
    return { ...record, status: resolveEffectiveStatus(record) };
  }

  async getVerificationByToken(token: string): Promise<VerificationRecord | null> {
    const record = await this.runTx<VerificationRecord | undefined>(
      STORE_VERIFICATIONS,
      'readonly',
      (tx) => tx.objectStore(STORE_VERIFICATIONS).index('token').get(token)
    );
    if (!record) return null;
    return { ...record, status: resolveEffectiveStatus(record) };
  }

  async validateToken(token: string): Promise<TokenValidationResult> {
    const record = await this.getVerificationByToken(token);
    if (!record) {
      return { valid: false, reason: 'not_found' };
    }

    if (record.status === 'revoked') {
      return { valid: false, reason: 'revoked', record };
    }

    if (
      record.singleUse &&
      (record.status === 'completed' || record.status === 'approved' || record.status === 'rejected')
    ) {
      return { valid: false, reason: 'used', record };
    }

    const expiresMs = new Date(record.expiresAt).getTime();
    if (Date.now() >= expiresMs) {
      return { valid: false, reason: 'expired', record: { ...record, status: 'expired' } };
    }

    return { valid: true, record };
  }

  async markLinkOpened(token: string, openedAt: string): Promise<void> {
    const record = await this.getVerificationByToken(token);
    if (!record || record.openedAt) return;

    const updated: VerificationRecord = { ...record, openedAt };
    await this.runTx(STORE_VERIFICATIONS, 'readwrite', (tx) =>
      tx.objectStore(STORE_VERIFICATIONS).put(updated)
    );
  }

  async submitVerification(input: SubmitVerificationInput): Promise<VerificationRecord> {
    const validation = await this.validateToken(input.token);
    if (!validation.valid || !validation.record) {
      throw new Error('El enlace de verificación ya no está disponible o expiró.');
    }

    const existing = validation.record;
    const submittedAt = input.metadata.submittedAt || new Date().toISOString();
    const openedMs = new Date(input.metadata.openedAt).getTime();
    const submittedMs = new Date(submittedAt).getTime();
    const durationSeconds =
      !Number.isNaN(openedMs) && !Number.isNaN(submittedMs)
        ? Math.max(1, Math.round((submittedMs - openedMs) / 1000))
        : undefined;

    const updatedRecord: VerificationRecord = {
      ...existing,
      status: 'completed',
      openedAt: existing.openedAt || input.metadata.openedAt,
      submittedAt,
      hasMedia: true,
      metadata: {
        ...input.metadata,
        submittedAt,
        durationSeconds,
      },
      mediaSummary: {
        livenessVideoMimeType: input.media.livenessVideoMimeType,
        livenessVideoDurationMs: input.media.livenessVideoDurationMs,
        livenessVideoSizeBytes: input.media.livenessVideoBlob?.size ?? 0,
      },
    };

    const mediaEntry: StoredMediaEntry = {
      verificationId: existing.id,
      idFrontBlob: input.media.idFrontBlob,
      idBackBlob: input.media.idBackBlob,
      facialPhotoBlob: input.media.facialPhotoBlob,
      livenessVideoBlob: input.media.livenessVideoBlob,
      livenessVideoMimeType: input.media.livenessVideoMimeType,
      livenessVideoDurationMs: input.media.livenessVideoDurationMs,
      savedAt: submittedAt,
    };

    const db = await this.openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_VERIFICATIONS, STORE_MEDIA], 'readwrite');
      tx.objectStore(STORE_VERIFICATIONS).put(updatedRecord);
      tx.objectStore(STORE_MEDIA).put(mediaEntry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('No se pudo guardar la verificación.'));
      tx.onabort = () =>
        reject(tx.error ?? new Error('Transacción cancelada al guardar verificación.'));
    });

    return updatedRecord;
  }

  async revokeVerificationLink(id: string): Promise<VerificationRecord> {
    const existing = await this.getVerificationById(id);
    if (!existing) {
      throw new Error('Registro de verificación no encontrado.');
    }

    const updated: VerificationRecord = {
      ...existing,
      status: 'revoked',
      revokedAt: new Date().toISOString(),
    };

    await this.runTx(STORE_VERIFICATIONS, 'readwrite', (tx) =>
      tx.objectStore(STORE_VERIFICATIONS).put(updated)
    );

    return updated;
  }

  async saveAuditDecision(id: string, decision: AuditDecision): Promise<VerificationRecord> {
    const existing = await this.getVerificationById(id);
    if (!existing) {
      throw new Error('Registro de verificación no encontrado.');
    }

    const updated: VerificationRecord = {
      ...existing,
      status: decision.status,
      audit: decision,
    };

    await this.runTx(STORE_VERIFICATIONS, 'readwrite', (tx) =>
      tx.objectStore(STORE_VERIFICATIONS).put(updated)
    );

    return updated;
  }

  async deleteVerification(id: string): Promise<void> {
    const db = await this.openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_VERIFICATIONS, STORE_MEDIA], 'readwrite');
      tx.objectStore(STORE_VERIFICATIONS).delete(id);
      tx.objectStore(STORE_MEDIA).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Error al eliminar verificación.'));
    });
  }

  async getMediaBlobs(verificationId: string): Promise<VerificationMediaBlobs | null> {
    const entry = await this.runTx<StoredMediaEntry | undefined>(
      STORE_MEDIA,
      'readonly',
      (tx) => tx.objectStore(STORE_MEDIA).get(verificationId)
    );

    if (!entry) return null;

    return {
      idFrontBlob: entry.idFrontBlob,
      idBackBlob: entry.idBackBlob,
      facialPhotoBlob: entry.facialPhotoBlob,
      livenessVideoBlob: entry.livenessVideoBlob,
      livenessVideoMimeType: entry.livenessVideoMimeType,
      livenessVideoDurationMs: entry.livenessVideoDurationMs,
    };
  }

  async getMediaUrls(verificationId: string): Promise<VerificationMediaUrls | null> {
    const blobs = await this.getMediaBlobs(verificationId);
    if (!blobs) return null;

    return {
      idFrontUrl: URL.createObjectURL(blobs.idFrontBlob),
      idBackUrl: URL.createObjectURL(blobs.idBackBlob),
      facialPhotoUrl: URL.createObjectURL(blobs.facialPhotoBlob),
      livenessVideoUrl: blobs.livenessVideoBlob
        ? URL.createObjectURL(blobs.livenessVideoBlob)
        : null,
      livenessVideoMimeType: blobs.livenessVideoMimeType,
      livenessVideoDurationMs: blobs.livenessVideoDurationMs,
      livenessVideoSizeBytes: blobs.livenessVideoBlob?.size ?? 0,
    };
  }

  async exportVerificationDossierJson(verificationId: string): Promise<string> {
    const record = await this.getVerificationById(verificationId);
    if (!record) {
      throw new Error('Expediente no encontrado para exportación.');
    }

    const blobs = await this.getMediaBlobs(verificationId);
    let assets: Record<string, string | null> | null = null;

    if (blobs) {
      assets = {
        idFrontDataUrl: await blobToDataUrl(blobs.idFrontBlob),
        idBackDataUrl: await blobToDataUrl(blobs.idBackBlob),
        facialPhotoDataUrl: await blobToDataUrl(blobs.facialPhotoBlob),
        livenessVideoDataUrl: blobs.livenessVideoBlob
          ? await blobToDataUrl(blobs.livenessVideoBlob)
          : null,
        livenessVideoMimeType: blobs.livenessVideoMimeType,
      };
    }

    const dossier = {
      schemaVersion: '1.0',
      exportedAt: new Date().toISOString(),
      verification: record,
      assets,
    };

    return JSON.stringify(dossier, null, 2);
  }
}

export class RestApiStorageAdapter implements IVerificationStorageAdapter {
  private readonly fallback = new IndexedDBStorageAdapter();
  private readonly baseUrl: string;

  constructor(baseUrl = '/api') {
    this.baseUrl = baseUrl;
  }

  private buildHeaders(includeJson = true): HeadersInit {
    const token = getStoredAccessToken();
    return {
      ...(includeJson ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  }

  private async requestJson<T>(url: string, init?: RequestInit): Promise<T | null> {
    let response: Response;
    try {
      response = await fetch(url, init);
    } catch {
      return null;
    }

    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return null;
    }

    const data = (await response.json()) as T & { error?: string };
    if (!response.ok) {
      throw new Error(data.error || `Error del servidor (${response.status}).`);
    }
    return data;
  }

  async createVerificationLink(input: CreateLinkInput): Promise<VerificationRecord> {
    const res = await this.requestJson<{ record: VerificationRecord }>(
      `${this.baseUrl}/admin/verifications`,
      {
        method: 'POST',
        headers: this.buildHeaders(),
        body: JSON.stringify(input),
      }
    );
    if (!res) return this.fallback.createVerificationLink(input);
    return res.record;
  }

  async listVerifications(): Promise<VerificationRecord[]> {
    const res = await this.requestJson<{ records: VerificationRecord[] }>(
      `${this.baseUrl}/admin/verifications`,
      { headers: this.buildHeaders(false) }
    );
    if (!res) return this.fallback.listVerifications();
    return res.records;
  }

  async getVerificationById(id: string): Promise<VerificationRecord | null> {
    const res = await this.requestJson<{ record: VerificationRecord }>(
      `${this.baseUrl}/admin/verifications/${encodeURIComponent(id)}`,
      { headers: this.buildHeaders(false) }
    );
    if (!res) return this.fallback.getVerificationById(id);
    return res.record;
  }

  async getVerificationByToken(token: string): Promise<VerificationRecord | null> {
    const validation = await this.validateToken(token);
    return validation.record ?? null;
  }

  async validateToken(token: string): Promise<TokenValidationResult> {
    const res = await this.requestJson<TokenValidationResult>(
      `${this.baseUrl}/public/verifications/${encodeURIComponent(token)}`
    );
    if (!res) return this.fallback.validateToken(token);
    return res;
  }

  async markLinkOpened(token: string, openedAt: string): Promise<void> {
    const res = await this.requestJson<{ ok: boolean }>(
      `${this.baseUrl}/public/verifications/${encodeURIComponent(token)}/opened`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ openedAt }),
      }
    );
    if (!res) return this.fallback.markLinkOpened(token, openedAt);
  }

  async submitVerification(input: SubmitVerificationInput): Promise<VerificationRecord> {
    const [idFrontDataUrl, idBackDataUrl, facialPhotoDataUrl, livenessVideoDataUrl] =
      await Promise.all([
        blobToDataUrl(input.media.idFrontBlob),
        blobToDataUrl(input.media.idBackBlob),
        blobToDataUrl(input.media.facialPhotoBlob),
        input.media.livenessVideoBlob
          ? blobToDataUrl(input.media.livenessVideoBlob)
          : Promise.resolve(null),
      ]);

    const res = await this.requestJson<{ record: VerificationRecord }>(
      `${this.baseUrl}/public/verifications/${encodeURIComponent(input.token)}/submit`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          metadata: input.metadata,
          media: {
            idFrontDataUrl,
            idBackDataUrl,
            facialPhotoDataUrl,
            livenessVideoDataUrl,
            livenessVideoMimeType: input.media.livenessVideoMimeType,
            livenessVideoDurationMs: input.media.livenessVideoDurationMs,
          },
        }),
      }
    );
    if (!res) return this.fallback.submitVerification(input);
    return res.record;
  }

  async revokeVerificationLink(id: string): Promise<VerificationRecord> {
    const res = await this.requestJson<{ record: VerificationRecord }>(
      `${this.baseUrl}/admin/verifications/${encodeURIComponent(id)}/revoke`,
      {
        method: 'POST',
        headers: this.buildHeaders(false),
      }
    );
    if (!res) return this.fallback.revokeVerificationLink(id);
    return res.record;
  }

  async saveAuditDecision(id: string, decision: AuditDecision): Promise<VerificationRecord> {
    const res = await this.requestJson<{ record: VerificationRecord }>(
      `${this.baseUrl}/admin/verifications/${encodeURIComponent(id)}/decision`,
      {
        method: 'POST',
        headers: this.buildHeaders(),
        body: JSON.stringify(decision),
      }
    );
    if (!res) return this.fallback.saveAuditDecision(id, decision);
    return res.record;
  }

  async deleteVerification(id: string): Promise<void> {
    const res = await this.requestJson<{ ok: boolean }>(
      `${this.baseUrl}/admin/verifications/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
        headers: this.buildHeaders(false),
      }
    );
    if (!res) return this.fallback.deleteVerification(id);
  }

  private async fetchAssetBlob(verificationId: string, asset: string): Promise<Blob | null> {
    try {
      const res = await fetch(
        `${this.baseUrl}/admin/verifications/${encodeURIComponent(verificationId)}/media/${asset}`,
        { headers: this.buildHeaders(false) }
      );
      if (!res.ok) return null;
      return await res.blob();
    } catch {
      return null;
    }
  }

  async getMediaBlobs(verificationId: string): Promise<VerificationMediaBlobs | null> {
    const record = await this.getVerificationById(verificationId);
    if (!record) return this.fallback.getMediaBlobs(verificationId);

    const [idFrontBlob, idBackBlob, facialPhotoBlob, livenessVideoBlob] = await Promise.all([
      this.fetchAssetBlob(verificationId, 'idFront'),
      this.fetchAssetBlob(verificationId, 'idBack'),
      this.fetchAssetBlob(verificationId, 'facialPhoto'),
      this.fetchAssetBlob(verificationId, 'livenessVideo'),
    ]);

    if (!idFrontBlob || !idBackBlob || !facialPhotoBlob) {
      return this.fallback.getMediaBlobs(verificationId);
    }

    return {
      idFrontBlob,
      idBackBlob,
      facialPhotoBlob,
      livenessVideoBlob,
      livenessVideoMimeType:
        record.mediaSummary?.livenessVideoMimeType || livenessVideoBlob?.type || 'video/webm',
      livenessVideoDurationMs: record.mediaSummary?.livenessVideoDurationMs || 0,
    };
  }

  async getMediaUrls(verificationId: string): Promise<VerificationMediaUrls | null> {
    const blobs = await this.getMediaBlobs(verificationId);
    if (!blobs) return null;

    return {
      idFrontUrl: URL.createObjectURL(blobs.idFrontBlob),
      idBackUrl: URL.createObjectURL(blobs.idBackBlob),
      facialPhotoUrl: URL.createObjectURL(blobs.facialPhotoBlob),
      livenessVideoUrl: blobs.livenessVideoBlob
        ? URL.createObjectURL(blobs.livenessVideoBlob)
        : null,
      livenessVideoMimeType: blobs.livenessVideoMimeType,
      livenessVideoDurationMs: blobs.livenessVideoDurationMs,
      livenessVideoSizeBytes: blobs.livenessVideoBlob?.size ?? 0,
    };
  }

  async exportVerificationDossierJson(verificationId: string): Promise<string> {
    const res = await this.requestJson<Record<string, unknown>>(
      `${this.baseUrl}/admin/verifications/${encodeURIComponent(verificationId)}/export`,
      { headers: this.buildHeaders(false) }
    );
    if (!res) return this.fallback.exportVerificationDossierJson(verificationId);
    return JSON.stringify(res, null, 2);
  }
}

const API_ORIGIN = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

export const storageService: IVerificationStorageAdapter = new RestApiStorageAdapter(
  `${API_ORIGIN}/api`
);

export function revokeMediaUrls(urls: VerificationMediaUrls | null): void {
  if (!urls) return;
  URL.revokeObjectURL(urls.idFrontUrl);
  URL.revokeObjectURL(urls.idBackUrl);
  URL.revokeObjectURL(urls.facialPhotoUrl);
  if (urls.livenessVideoUrl) {
    URL.revokeObjectURL(urls.livenessVideoUrl);
  }
}

export function buildPublicVerificationUrl(token: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const rawBase = import.meta.env.BASE_URL || '/';
  const normalizedBase =
    rawBase === '/' || rawBase === './'
      ? '/'
      : `${rawBase.startsWith('/') ? rawBase : `/${rawBase}`}`.replace(/\/?$/, '/');
  return `${origin}${normalizedBase}verificar/${encodeURIComponent(token)}`;
}
