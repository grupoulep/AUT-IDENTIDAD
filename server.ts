import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import type {
  AuditDecision,
  VerificationMetadata,
  VerificationRecord,
  VerificationStatus,
} from './src/types/kyc.ts';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

function resolveWritableDataDir(): string {
  const defaultDir = path.resolve(process.cwd(), 'data');
  const configured = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : '';
  if (!configured) return defaultDir;
  try {
    fs.mkdirSync(configured, { recursive: true });
    fs.accessSync(configured, fs.constants.W_OK);
    return configured;
  } catch {
    return defaultDir;
  }
}

const DATA_DIR = resolveWritableDataDir();
const MEDIA_DIR = path.join(DATA_DIR, 'media');
const VERIFICATIONS_FILE = path.join(DATA_DIR, 'verifications.json');
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');
const DEFAULT_ALLOWED_ORIGINS = ['https://kyc.fundacionulep.fun'];
const CORS_ORIGINS = Array.from(
  new Set([
    ...DEFAULT_ALLOWED_ORIGINS,
    ...(process.env.CORS_ORIGIN || '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  ])
);

const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'fundacionulep@gmail.com').trim().toLowerCase();
const ADMIN_PASSWORD_ENV = process.env.ADMIN_PASSWORD;
const DEFAULT_PASSWORD_SALT = 'ulep-kyc-v1:';
const DEFAULT_PASSWORD_HASH = 'c4268e2f3e6c55357ddb7edad3a9d6bb21334aa6e34c76d309f5c45dd003c95f';
const ADMIN_NAME = process.env.ADMIN_NAME || 'Fundación ULEP';
const ADMIN_ROLE = process.env.ADMIN_ROLE || 'Administrador de Cumplimiento KYC';

function verifyAdminPassword(candidate: string): boolean {
  if (typeof candidate !== 'string' || !candidate) return false;
  if (ADMIN_PASSWORD_ENV) {
    const a = crypto.createHash('sha256').update(candidate).digest();
    const b = crypto.createHash('sha256').update(ADMIN_PASSWORD_ENV).digest();
    return crypto.timingSafeEqual(a, b);
  }
  const actual = crypto
    .createHash('sha256')
    .update(`${DEFAULT_PASSWORD_SALT}${candidate}`)
    .digest();
  const expected = Buffer.from(DEFAULT_PASSWORD_HASH, 'hex');
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

interface StoredSession {
  token: string;
  email: string;
  name: string;
  role: string;
  authenticatedAt: string;
}

interface StoredMediaManifest {
  idFrontFile: string | null;
  idFrontMime: string;
  idBackFile: string | null;
  idBackMime: string;
  facialPhotoFile: string | null;
  facialPhotoMime: string;
  livenessVideoFile: string | null;
  livenessVideoMime: string;
  livenessVideoDurationMs: number;
  livenessVideoSizeBytes: number;
}

interface PersistedVerificationRecord extends VerificationRecord {
  mediaManifest?: StoredMediaManifest;
  draftStep?: 'intro' | 'id_front' | 'id_back' | 'facial';
}

function ensureStorageDirs(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
}

function writeBufferAtomic(filePath: string, buffer: Buffer): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  const fd = fs.openSync(tempPath, 'w');
  try {
    fs.writeSync(fd, buffer);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tempPath, filePath);
}

function readJsonFile<T>(filePath: string, fallback: T): T {
  const candidates = [filePath, `${filePath}.bak`];
  for (const candidate of candidates) {
    try {
      if (!fs.existsSync(candidate)) continue;
      const raw = fs.readFileSync(candidate, 'utf-8');
      if (!raw.trim()) continue;
      return JSON.parse(raw) as T;
    } catch {
      // Intentar recuperar desde respaldo .bak
    }
  }
  return fallback;
}

function writeJsonAtomic(filePath: string, data: unknown): void {
  ensureStorageDirs();
  const payload = Buffer.from(JSON.stringify(data, null, 2), 'utf-8');
  if (fs.existsSync(filePath)) {
    try {
      fs.copyFileSync(filePath, `${filePath}.bak`);
    } catch {
      // Continuar con escritura principal atómica
    }
  }
  writeBufferAtomic(filePath, payload);
}

function loadRecords(): PersistedVerificationRecord[] {
  return readJsonFile<PersistedVerificationRecord[]>(VERIFICATIONS_FILE, []);
}

function saveRecords(records: PersistedVerificationRecord[]): void {
  writeJsonAtomic(VERIFICATIONS_FILE, records);
}

function loadSessions(): StoredSession[] {
  return readJsonFile<StoredSession[]>(SESSIONS_FILE, []);
}

function saveSessions(sessions: StoredSession[]): void {
  writeJsonAtomic(SESSIONS_FILE, sessions);
}

function resolveEffectiveStatus(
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

function stripInternalFields(record: PersistedVerificationRecord): VerificationRecord {
  const { mediaManifest: _manifest, draftStep: _draftStep, ...publicFields } = record;
  return {
    ...publicFields,
    status: resolveEffectiveStatus(publicFields),
  };
}

function isSafeId(value: string): boolean {
  return /^[A-Za-z0-9_-]{8,128}$/.test(value);
}

function generateCryptoToken(byteLength = 24): string {
  return crypto.randomBytes(byteLength).toString('base64url');
}

function parseDataUrl(dataUrl: string): { mime: string; buffer: Buffer } | null {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) return null;
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return null;
  const header = dataUrl.slice(5, commaIdx);
  if (!/;base64$/i.test(header)) return null;
  const rawMime = header.replace(/;base64$/i, '').trim();
  const baseMime = (rawMime.split(';')[0] || 'application/octet-stream').trim();
  const base64Payload = dataUrl.slice(commaIdx + 1);
  if (!base64Payload) return null;
  return {
    mime: baseMime,
    buffer: Buffer.from(base64Payload, 'base64'),
  };
}

function extensionForMime(mime: string, fallbackExt: string): string {
  const lower = mime.toLowerCase();
  if (lower.includes('jpeg') || lower.includes('jpg')) return 'jpg';
  if (lower.includes('png')) return 'png';
  if (lower.includes('webp')) return 'webp';
  if (lower.includes('webm')) return 'webm';
  if (lower.includes('mp4')) return 'mp4';
  return fallbackExt;
}

function extractClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  if (Array.isArray(forwarded) && forwarded.length > 0) {
    return forwarded[0].trim();
  }
  return req.socket.remoteAddress || 'No disponible';
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice('Bearer '.length).trim() || null;
}

interface AuthedRequest extends Request {
  adminSession?: StoredSession;
}

function requireAdminAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Sesión administrativa requerida.' });
    return;
  }

  const sessions = loadSessions();
  const found = sessions.find((s) => s.token === token);
  if (!found) {
    res.status(401).json({ error: 'Sesión expirada o no válida. Inicia sesión nuevamente.' });
    return;
  }

  req.adminSession = found;
  next();
}

async function startServer(): Promise<void> {
  ensureStorageDirs();

  const app = express();
  app.set('trust proxy', true);
  if (CORS_ORIGINS.length > 0) {
    app.use((req, res, next) => {
      const origin = req.headers.origin;
      if (origin && (CORS_ORIGINS.includes('*') || CORS_ORIGINS.includes(origin))) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
      }
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
      next();
    });
  }
  app.use(express.json({ limit: '65mb' }));

  // Healthcheck
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // --- AUTH ENDPOINTS ---
  app.post('/api/auth/login', (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (email !== ADMIN_EMAIL || !verifyAdminPassword(password)) {
      res.status(401).json({
        error: 'Credenciales incorrectas. Verifica el correo electrónico y la contraseña.',
      });
      return;
    }

    const session: StoredSession = {
      token: generateCryptoToken(32),
      email: ADMIN_EMAIL,
      name: ADMIN_NAME,
      role: ADMIN_ROLE,
      authenticatedAt: new Date().toISOString(),
    };

    const sessions = loadSessions().slice(-25);
    sessions.push(session);
    saveSessions(sessions);

    res.json({
      session: {
        email: session.email,
        name: session.name,
        role: session.role,
        authenticatedAt: session.authenticatedAt,
        accessToken: session.token,
      },
    });
  });

  app.get('/api/auth/me', requireAdminAuth, (req: AuthedRequest, res) => {
    const s = req.adminSession!;
    res.json({
      session: {
        email: s.email,
        name: s.name,
        role: s.role,
        authenticatedAt: s.authenticatedAt,
        accessToken: s.token,
      },
    });
  });

  app.post('/api/auth/logout', (req, res) => {
    const token = extractBearerToken(req);
    if (token) {
      const remaining = loadSessions().filter((s) => s.token !== token);
      saveSessions(remaining);
    }
    res.json({ ok: true });
  });

  // --- ADMIN PROTECTED ENDPOINTS ---
  app.get('/api/admin/verifications', requireAdminAuth, (_req, res) => {
    const records = loadRecords()
      .map(stripInternalFields)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    res.json({ records });
  });

  app.post('/api/admin/verifications', requireAdminAuth, (req: AuthedRequest, res) => {
    const caseName = typeof req.body?.caseName === 'string' ? req.body.caseName.trim() : '';
    const expectedDocumentNumber =
      typeof req.body?.expectedDocumentNumber === 'string'
        ? req.body.expectedDocumentNumber.trim() || undefined
        : undefined;
    const validityMinutes = Number(req.body?.validityMinutes);
    const singleUse = req.body?.singleUse !== false;

    if (!caseName) {
      res.status(400).json({ error: 'El nombre o referencia del caso es obligatorio.' });
      return;
    }
    if (!Number.isFinite(validityMinutes) || validityMinutes < 1 || validityMinutes > 43200) {
      res.status(400).json({ error: 'Tiempo de vigencia fuera de rango válido.' });
      return;
    }

    const now = new Date();
    const expires = new Date(now.getTime() + Math.round(validityMinutes) * 60_000);

    const record: PersistedVerificationRecord = {
      id: crypto.randomUUID(),
      token: generateCryptoToken(24),
      caseName,
      expectedDocumentNumber,
      createdAt: now.toISOString(),
      expiresAt: expires.toISOString(),
      validityMinutes: Math.round(validityMinutes),
      singleUse,
      status: 'pending',
      createdBy: req.adminSession!.email,
      hasMedia: false,
    };

    const records = loadRecords();
    records.unshift(record);
    saveRecords(records);

    res.status(201).json({ record: stripInternalFields(record) });
  });

  app.get('/api/admin/verifications/:id', requireAdminAuth, (req, res) => {
    const id = req.params.id;
    if (!isSafeId(id)) {
      res.status(400).json({ error: 'Identificador no válido.' });
      return;
    }
    const found = loadRecords().find((r) => r.id === id);
    if (!found) {
      res.status(404).json({ error: 'Registro no encontrado.' });
      return;
    }
    res.json({ record: stripInternalFields(found) });
  });

  app.post('/api/admin/verifications/:id/revoke', requireAdminAuth, (req, res) => {
    const id = req.params.id;
    if (!isSafeId(id)) {
      res.status(400).json({ error: 'Identificador no válido.' });
      return;
    }
    const records = loadRecords();
    const index = records.findIndex((r) => r.id === id);
    if (index === -1) {
      res.status(404).json({ error: 'Registro no encontrado.' });
      return;
    }

    records[index] = {
      ...records[index],
      status: 'revoked',
      revokedAt: new Date().toISOString(),
    };
    saveRecords(records);

    res.json({ record: stripInternalFields(records[index]) });
  });

  app.post('/api/admin/verifications/:id/decision', requireAdminAuth, (req: AuthedRequest, res) => {
    const id = req.params.id;
    if (!isSafeId(id)) {
      res.status(400).json({ error: 'Identificador no válido.' });
      return;
    }
    const status = req.body?.status;
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';

    if (status !== 'approved' && status !== 'rejected') {
      res.status(400).json({ error: 'Estado de dictamen no válido.' });
      return;
    }
    if (status === 'rejected' && !notes) {
      res.status(400).json({ error: 'Debes indicar un motivo al rechazar la verificación.' });
      return;
    }

    const records = loadRecords();
    const index = records.findIndex((r) => r.id === id);
    if (index === -1) {
      res.status(404).json({ error: 'Registro no encontrado.' });
      return;
    }

    const decision: AuditDecision = {
      status,
      reviewedBy: req.adminSession!.email,
      reviewedAt: new Date().toISOString(),
      notes,
    };

    records[index] = {
      ...records[index],
      status,
      audit: decision,
    };
    saveRecords(records);

    res.json({ record: stripInternalFields(records[index]) });
  });

  app.delete('/api/admin/verifications/:id', requireAdminAuth, (req, res) => {
    const id = req.params.id;
    if (!isSafeId(id)) {
      res.status(400).json({ error: 'Identificador no válido.' });
      return;
    }
    const records = loadRecords();
    const remaining = records.filter((r) => r.id !== id);
    saveRecords(remaining);

    const recordMediaDir = path.join(MEDIA_DIR, path.basename(id));
    if (fs.existsSync(recordMediaDir)) {
      fs.rmSync(recordMediaDir, { recursive: true, force: true });
    }
    res.json({ ok: true });
  });

  app.get('/api/admin/verifications/:id/media/:asset', requireAdminAuth, (req, res) => {
    const { id, asset } = req.params;
    if (!isSafeId(id)) {
      res.status(400).json({ error: 'Identificador no válido.' });
      return;
    }
    const found = loadRecords().find((r) => r.id === id);
    if (!found?.mediaManifest) {
      res.status(404).json({ error: 'Archivo multimedia no encontrado.' });
      return;
    }

    const manifest = found.mediaManifest;
    let fileName: string | null = null;
    let mimeType = 'application/octet-stream';

    if (asset === 'idFront') {
      fileName = manifest.idFrontFile;
      mimeType = manifest.idFrontMime;
    } else if (asset === 'idBack') {
      fileName = manifest.idBackFile;
      mimeType = manifest.idBackMime;
    } else if (asset === 'facialPhoto') {
      fileName = manifest.facialPhotoFile;
      mimeType = manifest.facialPhotoMime;
    } else if (asset === 'livenessVideo') {
      fileName = manifest.livenessVideoFile;
      mimeType = manifest.livenessVideoMime || 'video/webm';
    } else {
      res.status(400).json({ error: 'Tipo de recurso no soportado.' });
      return;
    }

    if (!fileName) {
      res.status(404).json({ error: 'Recurso no disponible para este expediente.' });
      return;
    }

    const fullPath = path.join(MEDIA_DIR, path.basename(id), path.basename(fileName));
    if (!fs.existsSync(fullPath)) {
      res.status(404).json({ error: 'Archivo físico no encontrado.' });
      return;
    }

    res.setHeader('Content-Type', mimeType);
    res.sendFile(fullPath);
  });

  app.get('/api/admin/verifications/:id/export', requireAdminAuth, (req, res) => {
    const id = req.params.id;
    if (!isSafeId(id)) {
      res.status(400).json({ error: 'Identificador no válido.' });
      return;
    }
    const found = loadRecords().find((r) => r.id === id);
    if (!found) {
      res.status(404).json({ error: 'Expediente no encontrado.' });
      return;
    }

    let assets: Record<string, string | null> | null = null;
    if (found.mediaManifest) {
      const baseDir = path.join(MEDIA_DIR, path.basename(id));
      const readDataUrl = (file: string | null, mime: string): string | null => {
        if (!file) return null;
        const p = path.join(baseDir, path.basename(file));
        if (!fs.existsSync(p)) return null;
        return `data:${mime};base64,${fs.readFileSync(p).toString('base64')}`;
      };

      assets = {
        idFrontDataUrl: readDataUrl(found.mediaManifest.idFrontFile, found.mediaManifest.idFrontMime),
        idBackDataUrl: readDataUrl(found.mediaManifest.idBackFile, found.mediaManifest.idBackMime),
        facialPhotoDataUrl: readDataUrl(
          found.mediaManifest.facialPhotoFile,
          found.mediaManifest.facialPhotoMime
        ),
        livenessVideoDataUrl: readDataUrl(
          found.mediaManifest.livenessVideoFile,
          found.mediaManifest.livenessVideoMime || 'video/webm'
        ),
        livenessVideoMimeType: found.mediaManifest.livenessVideoMime,
      };
    }

    res.json({
      schemaVersion: '1.0',
      exportedAt: new Date().toISOString(),
      verification: stripInternalFields(found),
      assets,
    });
  });

  // --- PUBLIC VERIFICATION ENDPOINTS (/verificar/:token) ---
  app.get('/api/public/verifications/:token', (req, res) => {
    const token = req.params.token;
    if (!isSafeId(token)) {
      res.json({ valid: false, reason: 'not_found' });
      return;
    }

    const found = loadRecords().find((r) => r.token === token);
    if (!found) {
      res.json({ valid: false, reason: 'not_found' });
      return;
    }

    const effective = resolveEffectiveStatus(found);
    const sanitizedRecord = {
      id: found.id,
      token: found.token,
      caseName: found.caseName,
      createdAt: found.createdAt,
      expiresAt: found.expiresAt,
      validityMinutes: found.validityMinutes,
      singleUse: found.singleUse,
      status: effective,
      createdBy: '',
      hasMedia: found.hasMedia,
    };

    if (effective === 'revoked') {
      res.json({ valid: false, reason: 'revoked', record: sanitizedRecord });
      return;
    }

    if (
      found.singleUse &&
      (effective === 'completed' || effective === 'approved' || effective === 'rejected')
    ) {
      res.json({ valid: false, reason: 'used', record: sanitizedRecord });
      return;
    }

    const expiresMs = new Date(found.expiresAt).getTime();
    if (Date.now() >= expiresMs) {
      res.json({ valid: false, reason: 'expired', record: { ...sanitizedRecord, status: 'expired' } });
      return;
    }

    res.json({ valid: true, record: sanitizedRecord });
  });

  app.post('/api/public/verifications/:token/opened', (req, res) => {
    const token = req.params.token;
    if (!isSafeId(token)) {
      res.status(400).json({ error: 'Token no válido.' });
      return;
    }

    const records = loadRecords();
    const idx = records.findIndex((r) => r.token === token);
    if (idx !== -1 && !records[idx].openedAt) {
      records[idx] = {
        ...records[idx],
        openedAt:
          typeof req.body?.openedAt === 'string'
            ? req.body.openedAt
            : new Date().toISOString(),
      };
      saveRecords(records);
    }
    res.json({ ok: true });
  });

  // Restauración idempotente de registros/archivos desde respaldo local del navegador
  app.post('/api/admin/verifications/sync', requireAdminAuth, (req, res) => {
    const incomingRecord = req.body?.record as VerificationRecord | undefined;
    if (!incomingRecord || !isSafeId(incomingRecord.id) || !isSafeId(incomingRecord.token)) {
      res.status(400).json({ error: 'Registro de sincronización no válido.' });
      return;
    }

    const records = loadRecords();
    const existingIdx = records.findIndex(
      (r) => r.id === incomingRecord.id || r.token === incomingRecord.token
    );

    const recordMediaDir = path.join(MEDIA_DIR, path.basename(incomingRecord.id));
    let manifest: StoredMediaManifest | undefined =
      existingIdx !== -1 ? records[existingIdx].mediaManifest : undefined;

    const mediaPayload = req.body?.media as
      | {
          idFrontDataUrl?: string | null;
          idBackDataUrl?: string | null;
          facialPhotoDataUrl?: string | null;
          livenessVideoDataUrl?: string | null;
          livenessVideoMimeType?: string;
          livenessVideoDurationMs?: number;
        }
      | undefined;

    if (mediaPayload) {
      fs.mkdirSync(recordMediaDir, { recursive: true });
      const nextManifest: StoredMediaManifest = manifest ?? {
        idFrontFile: null,
        idFrontMime: 'image/jpeg',
        idBackFile: null,
        idBackMime: 'image/jpeg',
        facialPhotoFile: null,
        facialPhotoMime: 'image/jpeg',
        livenessVideoFile: null,
        livenessVideoMime: mediaPayload.livenessVideoMimeType || 'video/webm',
        livenessVideoDurationMs: Number(mediaPayload.livenessVideoDurationMs) || 0,
        livenessVideoSizeBytes: 0,
      };

      const idFrontParsed = mediaPayload.idFrontDataUrl
        ? parseDataUrl(mediaPayload.idFrontDataUrl)
        : null;
      if (idFrontParsed) {
        const file = `id_front.${extensionForMime(idFrontParsed.mime, 'jpg')}`;
        writeBufferAtomic(path.join(recordMediaDir, file), idFrontParsed.buffer);
        nextManifest.idFrontFile = file;
        nextManifest.idFrontMime = idFrontParsed.mime;
      }

      const idBackParsed = mediaPayload.idBackDataUrl
        ? parseDataUrl(mediaPayload.idBackDataUrl)
        : null;
      if (idBackParsed) {
        const file = `id_back.${extensionForMime(idBackParsed.mime, 'jpg')}`;
        writeBufferAtomic(path.join(recordMediaDir, file), idBackParsed.buffer);
        nextManifest.idBackFile = file;
        nextManifest.idBackMime = idBackParsed.mime;
      }

      const facialParsed = mediaPayload.facialPhotoDataUrl
        ? parseDataUrl(mediaPayload.facialPhotoDataUrl)
        : null;
      if (facialParsed) {
        const file = `facial_photo.${extensionForMime(facialParsed.mime, 'jpg')}`;
        writeBufferAtomic(path.join(recordMediaDir, file), facialParsed.buffer);
        nextManifest.facialPhotoFile = file;
        nextManifest.facialPhotoMime = facialParsed.mime;
      }

      const videoParsed = mediaPayload.livenessVideoDataUrl
        ? parseDataUrl(mediaPayload.livenessVideoDataUrl)
        : null;
      if (videoParsed) {
        const mime = mediaPayload.livenessVideoMimeType || videoParsed.mime || 'video/webm';
        const file = `liveness_video.${extensionForMime(mime, 'webm')}`;
        writeBufferAtomic(path.join(recordMediaDir, file), videoParsed.buffer);
        nextManifest.livenessVideoFile = file;
        nextManifest.livenessVideoMime = mime;
        nextManifest.livenessVideoDurationMs = Number(mediaPayload.livenessVideoDurationMs) || 0;
        nextManifest.livenessVideoSizeBytes = videoParsed.buffer.length;
      }

      manifest = nextManifest;
    }

    const hasRestoredMedia = Boolean(
      manifest && (manifest.idFrontFile || manifest.idBackFile || manifest.facialPhotoFile)
    );

    if (existingIdx === -1) {
      records.unshift({
        ...incomingRecord,
        hasMedia: incomingRecord.hasMedia || hasRestoredMedia,
        mediaManifest: manifest,
      });
      saveRecords(records);
      res.status(201).json({ record: stripInternalFields(records[0]) });
      return;
    }

    const current = records[existingIdx];
    records[existingIdx] = {
      ...current,
      hasMedia: current.hasMedia || hasRestoredMedia,
      mediaManifest: manifest ?? current.mediaManifest,
      metadata: current.metadata ?? incomingRecord.metadata,
      audit: current.audit ?? incomingRecord.audit,
    };
    saveRecords(records);
    res.json({ record: stripInternalFields(records[existingIdx]) });
  });

  // Guardado instantáneo incremental por paso mientras el usuario captura sus fotos
  app.post('/api/public/verifications/:token/draft', (req, res) => {
    const token = req.params.token;
    if (!isSafeId(token)) {
      res.status(400).json({ error: 'Token no válido.' });
      return;
    }

    const records = loadRecords();
    const index = records.findIndex((r) => r.token === token);
    if (index === -1) {
      res.status(404).json({ error: 'Enlace no encontrado.' });
      return;
    }

    const existing = records[index];
    const effective = resolveEffectiveStatus(existing);
    if (
      effective === 'revoked' ||
      effective === 'expired' ||
      (existing.singleUse &&
        (effective === 'completed' || effective === 'approved' || effective === 'rejected'))
    ) {
      res.status(409).json({ error: 'El enlace ya no admite cambios.' });
      return;
    }

    const recordMediaDir = path.join(MEDIA_DIR, path.basename(existing.id));
    fs.mkdirSync(recordMediaDir, { recursive: true });

    const manifest: StoredMediaManifest = existing.mediaManifest
      ? { ...existing.mediaManifest }
      : {
          idFrontFile: null,
          idFrontMime: 'image/jpeg',
          idBackFile: null,
          idBackMime: 'image/jpeg',
          facialPhotoFile: null,
          facialPhotoMime: 'image/jpeg',
          livenessVideoFile: null,
          livenessVideoMime: 'video/webm',
          livenessVideoDurationMs: 0,
          livenessVideoSizeBytes: 0,
        };

    const mediaBody = req.body?.media ?? {};
    const idFrontParsed = mediaBody.idFrontDataUrl ? parseDataUrl(mediaBody.idFrontDataUrl) : null;
    if (idFrontParsed) {
      const file = `id_front.${extensionForMime(idFrontParsed.mime, 'jpg')}`;
      writeBufferAtomic(path.join(recordMediaDir, file), idFrontParsed.buffer);
      manifest.idFrontFile = file;
      manifest.idFrontMime = idFrontParsed.mime;
    } else if (mediaBody.clearIdFront === true) {
      manifest.idFrontFile = null;
    }

    const idBackParsed = mediaBody.idBackDataUrl ? parseDataUrl(mediaBody.idBackDataUrl) : null;
    if (idBackParsed) {
      const file = `id_back.${extensionForMime(idBackParsed.mime, 'jpg')}`;
      writeBufferAtomic(path.join(recordMediaDir, file), idBackParsed.buffer);
      manifest.idBackFile = file;
      manifest.idBackMime = idBackParsed.mime;
    } else if (mediaBody.clearIdBack === true) {
      manifest.idBackFile = null;
    }

    const facialParsed = mediaBody.facialPhotoDataUrl
      ? parseDataUrl(mediaBody.facialPhotoDataUrl)
      : null;
    if (facialParsed) {
      const file = `facial_photo.${extensionForMime(facialParsed.mime, 'jpg')}`;
      writeBufferAtomic(path.join(recordMediaDir, file), facialParsed.buffer);
      manifest.facialPhotoFile = file;
      manifest.facialPhotoMime = facialParsed.mime;
    } else if (mediaBody.clearFacial === true) {
      manifest.facialPhotoFile = null;
      manifest.livenessVideoFile = null;
      manifest.livenessVideoSizeBytes = 0;
      manifest.livenessVideoDurationMs = 0;
    }

    const videoParsed = mediaBody.livenessVideoDataUrl
      ? parseDataUrl(mediaBody.livenessVideoDataUrl)
      : null;
    if (videoParsed) {
      const mime =
        typeof mediaBody.livenessVideoMimeType === 'string' && mediaBody.livenessVideoMimeType
          ? mediaBody.livenessVideoMimeType
          : videoParsed.mime || 'video/webm';
      const file = `liveness_video.${extensionForMime(mime, 'webm')}`;
      writeBufferAtomic(path.join(recordMediaDir, file), videoParsed.buffer);
      manifest.livenessVideoFile = file;
      manifest.livenessVideoMime = mime;
      manifest.livenessVideoDurationMs = Number(mediaBody.livenessVideoDurationMs) || 0;
      manifest.livenessVideoSizeBytes = videoParsed.buffer.length;
    }

    const stepCandidate = req.body?.step;
    const validStep =
      stepCandidate === 'intro' ||
      stepCandidate === 'id_front' ||
      stepCandidate === 'id_back' ||
      stepCandidate === 'facial'
        ? stepCandidate
        : existing.draftStep;

    const incomingMeta = req.body?.metadata as VerificationMetadata | undefined;
    const serverFallbackIp = extractClientIp(req);
    const mergedMeta = incomingMeta
      ? {
          ...incomingMeta,
          publicIp:
            incomingMeta.ipSource === 'ipify' &&
            incomingMeta.publicIp &&
            !incomingMeta.publicIp.includes('Consultando')
              ? incomingMeta.publicIp
              : serverFallbackIp,
          openedAt: existing.openedAt || incomingMeta.openedAt,
        }
      : existing.metadata;

    records[index] = {
      ...existing,
      openedAt: existing.openedAt || incomingMeta?.openedAt || new Date().toISOString(),
      metadata: mergedMeta,
      hasMedia: Boolean(manifest.idFrontFile || manifest.idBackFile || manifest.facialPhotoFile),
      mediaManifest: manifest,
      mediaSummary: {
        livenessVideoMimeType: manifest.livenessVideoMime,
        livenessVideoDurationMs: manifest.livenessVideoDurationMs,
        livenessVideoSizeBytes: manifest.livenessVideoSizeBytes,
      },
      draftStep: validStep,
    };
    saveRecords(records);

    res.json({ ok: true });
  });

  app.get('/api/public/verifications/:token/draft', (req, res) => {
    const token = req.params.token;
    if (!isSafeId(token)) {
      res.status(404).json({ draft: null });
      return;
    }

    const found = loadRecords().find((r) => r.token === token);
    if (!found || !found.mediaManifest) {
      res.json({ draft: null });
      return;
    }

    const effective = resolveEffectiveStatus(found);
    if (effective !== 'pending') {
      res.json({ draft: null });
      return;
    }

    const baseDir = path.join(MEDIA_DIR, path.basename(found.id));
    const readDataUrl = (file: string | null, mime: string): string | null => {
      if (!file) return null;
      const full = path.join(baseDir, path.basename(file));
      if (!fs.existsSync(full)) return null;
      return `data:${mime};base64,${fs.readFileSync(full).toString('base64')}`;
    };

    res.json({
      draft: {
        token: found.token,
        step: found.draftStep || 'intro',
        metadata: found.metadata ?? null,
        idFrontDataUrl: readDataUrl(found.mediaManifest.idFrontFile, found.mediaManifest.idFrontMime),
        idBackDataUrl: readDataUrl(found.mediaManifest.idBackFile, found.mediaManifest.idBackMime),
        facialPhotoDataUrl: readDataUrl(
          found.mediaManifest.facialPhotoFile,
          found.mediaManifest.facialPhotoMime
        ),
        livenessVideoDataUrl: readDataUrl(
          found.mediaManifest.livenessVideoFile,
          found.mediaManifest.livenessVideoMime || 'video/webm'
        ),
        livenessVideoMimeType: found.mediaManifest.livenessVideoMime,
        livenessVideoDurationMs: found.mediaManifest.livenessVideoDurationMs,
      },
    });
  });

  app.post('/api/public/verifications/:token/submit', (req, res) => {
    const token = req.params.token;
    if (!isSafeId(token)) {
      res.status(400).json({ error: 'Token de verificación no válido.' });
      return;
    }

    const records = loadRecords();
    const index = records.findIndex((r) => r.token === token);
    if (index === -1) {
      res.status(404).json({ error: 'El enlace de verificación no existe.' });
      return;
    }

    const existing = records[index];
    const effective = resolveEffectiveStatus(existing);
    if (effective === 'revoked') {
      res.status(410).json({ error: 'Este enlace fue revocado por el administrador.' });
      return;
    }
    if (
      existing.singleUse &&
      (effective === 'completed' || effective === 'approved' || effective === 'rejected')
    ) {
      res.status(409).json({ error: 'Este enlace de uso único ya fue utilizado.' });
      return;
    }
    if (Date.now() >= new Date(existing.expiresAt).getTime()) {
      res.status(410).json({ error: 'El enlace de verificación ha expirado.' });
      return;
    }

    const metadata = req.body?.metadata as VerificationMetadata | undefined;
    const idFrontParsed = parseDataUrl(req.body?.media?.idFrontDataUrl);
    const idBackParsed = parseDataUrl(req.body?.media?.idBackDataUrl);
    const facialParsed = parseDataUrl(req.body?.media?.facialPhotoDataUrl);
    const videoParsed = req.body?.media?.livenessVideoDataUrl
      ? parseDataUrl(req.body.media.livenessVideoDataUrl)
      : null;

    if (!metadata || !idFrontParsed || !idBackParsed || !facialParsed) {
      res.status(400).json({
        error: 'Faltan fotografías o metadatos requeridos para completar la verificación.',
      });
      return;
    }

    const recordMediaDir = path.join(MEDIA_DIR, path.basename(existing.id));
    fs.mkdirSync(recordMediaDir, { recursive: true });

    const idFrontFile = `id_front.${extensionForMime(idFrontParsed.mime, 'jpg')}`;
    const idBackFile = `id_back.${extensionForMime(idBackParsed.mime, 'jpg')}`;
    const facialPhotoFile = `facial_photo.${extensionForMime(facialParsed.mime, 'jpg')}`;

    writeBufferAtomic(path.join(recordMediaDir, idFrontFile), idFrontParsed.buffer);
    writeBufferAtomic(path.join(recordMediaDir, idBackFile), idBackParsed.buffer);
    writeBufferAtomic(path.join(recordMediaDir, facialPhotoFile), facialParsed.buffer);

    let livenessVideoFile: string | null = null;
    const livenessVideoMime =
      typeof req.body?.media?.livenessVideoMimeType === 'string' &&
      req.body.media.livenessVideoMimeType
        ? req.body.media.livenessVideoMimeType
        : videoParsed?.mime || 'video/webm';
    const livenessVideoDurationMs = Number(req.body?.media?.livenessVideoDurationMs) || 0;
    let livenessVideoSizeBytes = 0;

    if (videoParsed) {
      livenessVideoFile = `liveness_video.${extensionForMime(livenessVideoMime, 'webm')}`;
      writeBufferAtomic(path.join(recordMediaDir, livenessVideoFile), videoParsed.buffer);
      livenessVideoSizeBytes = videoParsed.buffer.length;
    }

    const submittedAt = metadata.submittedAt || new Date().toISOString();
    const openedAt = existing.openedAt || metadata.openedAt || submittedAt;
    const openedMs = new Date(openedAt).getTime();
    const submittedMs = new Date(submittedAt).getTime();
    const durationSeconds =
      !Number.isNaN(openedMs) && !Number.isNaN(submittedMs)
        ? Math.max(1, Math.round((submittedMs - openedMs) / 1000))
        : metadata.durationSeconds;

    const serverFallbackIp = extractClientIp(req);
    const resolvedPublicIp =
      metadata.ipSource === 'ipify' && metadata.publicIp && !metadata.publicIp.includes('Consultando')
        ? metadata.publicIp
        : serverFallbackIp;

    const updatedRecord: PersistedVerificationRecord = {
      ...existing,
      status: 'completed',
      openedAt,
      submittedAt,
      hasMedia: true,
      metadata: {
        ...metadata,
        publicIp: resolvedPublicIp,
        openedAt,
        submittedAt,
        durationSeconds,
      },
      mediaSummary: {
        livenessVideoMimeType: livenessVideoMime,
        livenessVideoDurationMs,
        livenessVideoSizeBytes,
      },
      mediaManifest: {
        idFrontFile,
        idFrontMime: idFrontParsed.mime,
        idBackFile,
        idBackMime: idBackParsed.mime,
        facialPhotoFile,
        facialPhotoMime: facialParsed.mime,
        livenessVideoFile,
        livenessVideoMime,
        livenessVideoDurationMs,
        livenessVideoSizeBytes,
      },
    };

    records[index] = updatedRecord;
    saveRecords(records);

    res.json({ record: stripInternalFields(updatedRecord) });
  });

  // --- FRONTEND SERVING (Vite dev middleware o dist/ estático en producción) ---
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Fundación ULEP KYC] Servidor escuchando en http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Error al iniciar el servidor:', err);
  process.exit(1);
});
