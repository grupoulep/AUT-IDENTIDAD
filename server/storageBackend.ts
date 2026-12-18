import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { VerificationRecord } from '../src/types/kyc.ts';

export interface StoredSession {
  token: string;
  email: string;
  name: string;
  role: string;
  authenticatedAt: string;
}

export interface StoredMediaManifest {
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

export interface PersistedVerificationRecord extends VerificationRecord {
  mediaManifest?: StoredMediaManifest;
  draftStep?: 'intro' | 'id_front' | 'id_back' | 'facial';
}

export interface ServerStorageBackend {
  readonly mode: 'supabase' | 'local';
  init(): Promise<void>;
  listRecords(): Promise<PersistedVerificationRecord[]>;
  getRecordById(id: string): Promise<PersistedVerificationRecord | null>;
  getRecordByToken(token: string): Promise<PersistedVerificationRecord | null>;
  upsertRecord(record: PersistedVerificationRecord): Promise<void>;
  deleteRecord(id: string): Promise<void>;
  saveMediaFile(recordId: string, fileName: string, buffer: Buffer, mimeType: string): Promise<void>;
  readMediaFile(recordId: string, fileName: string): Promise<Buffer | null>;
  deleteMediaFile(recordId: string, fileName: string): Promise<void>;
  getSession(token: string): Promise<StoredSession | null>;
  saveSession(session: StoredSession): Promise<void>;
  deleteSession(token: string): Promise<void>;
}

const SAFE_ID_REGEX = /^[A-Za-z0-9_-]{8,128}$/;
const SAFE_FILENAME_REGEX = /^[A-Za-z0-9_.-]{1,64}$/;

function assertSafeRecordId(id: string): string {
  if (!SAFE_ID_REGEX.test(id) || id.startsWith('_db')) {
    throw new Error('Identificador de registro no válido.');
  }
  return id;
}

function assertSafeFileName(fileName: string): string {
  if (!SAFE_FILENAME_REGEX.test(fileName) || fileName.includes('..') || fileName.startsWith('.')) {
    throw new Error('Nombre de archivo no válido.');
  }
  return fileName;
}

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

class LocalDiskStorageBackend implements ServerStorageBackend {
  readonly mode = 'local' as const;
  private readonly dataDir: string;
  private readonly mediaDir: string;
  private readonly verificationsFile: string;
  private readonly sessionsFile: string;

  constructor() {
    this.dataDir = resolveWritableDataDir();
    this.mediaDir = path.resolve(this.dataDir, 'media');
    this.verificationsFile = path.resolve(this.dataDir, 'verifications.json');
    this.sessionsFile = path.resolve(this.dataDir, 'sessions.json');
  }

  private ensureDirs(): void {
    fs.mkdirSync(this.dataDir, { recursive: true });
    fs.mkdirSync(this.mediaDir, { recursive: true });
  }

  private resolveConfinedMediaDir(recordId: string): string {
    const safeId = assertSafeRecordId(recordId);
    const resolved = path.resolve(this.mediaDir, safeId);
    if (!resolved.startsWith(this.mediaDir + path.sep)) {
      throw new Error('Ruta de medios fuera de directorio permitido.');
    }
    return resolved;
  }

  private resolveConfinedMediaPath(recordId: string, fileName: string): string {
    const recordDir = this.resolveConfinedMediaDir(recordId);
    const safeFile = assertSafeFileName(fileName);
    const resolved = path.resolve(recordDir, safeFile);
    if (!resolved.startsWith(recordDir + path.sep)) {
      throw new Error('Ruta de archivo fuera de directorio permitido.');
    }
    return resolved;
  }

  private writeJsonAtomic(filePath: string, data: unknown): void {
    this.ensureDirs();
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

  async init(): Promise<void> {
    this.ensureDirs();
  }

  async listRecords(): Promise<PersistedVerificationRecord[]> {
    return readJsonFile<PersistedVerificationRecord[]>(this.verificationsFile, []);
  }

  async getRecordById(id: string): Promise<PersistedVerificationRecord | null> {
    const records = await this.listRecords();
    return records.find((r) => r.id === id) ?? null;
  }

  async getRecordByToken(token: string): Promise<PersistedVerificationRecord | null> {
    const records = await this.listRecords();
    return records.find((r) => r.token === token) ?? null;
  }

  async upsertRecord(record: PersistedVerificationRecord): Promise<void> {
    const records = await this.listRecords();
    const idx = records.findIndex((r) => r.id === record.id);
    if (idx === -1) {
      records.unshift(record);
    } else {
      records[idx] = record;
    }
    this.writeJsonAtomic(this.verificationsFile, records);
  }

  async deleteRecord(id: string): Promise<void> {
    const safeId = assertSafeRecordId(id);
    const records = await this.listRecords();
    const remaining = records.filter((r) => r.id !== safeId);
    this.writeJsonAtomic(this.verificationsFile, remaining);

    const recordMediaDir = this.resolveConfinedMediaDir(safeId);
    if (fs.existsSync(recordMediaDir)) {
      fs.rmSync(recordMediaDir, { recursive: true, force: true });
    }
  }

  async saveMediaFile(
    recordId: string,
    fileName: string,
    buffer: Buffer,
    _mimeType: string
  ): Promise<void> {
    this.ensureDirs();
    const fullPath = this.resolveConfinedMediaPath(recordId, fileName);
    writeBufferAtomic(fullPath, buffer);
  }

  async readMediaFile(recordId: string, fileName: string): Promise<Buffer | null> {
    const fullPath = this.resolveConfinedMediaPath(recordId, fileName);
    if (!fs.existsSync(fullPath)) return null;
    return fs.readFileSync(fullPath);
  }

  async deleteMediaFile(recordId: string, fileName: string): Promise<void> {
    const fullPath = this.resolveConfinedMediaPath(recordId, fileName);
    if (fs.existsSync(fullPath)) {
      fs.rmSync(fullPath, { force: true });
    }
  }

  async getSession(token: string): Promise<StoredSession | null> {
    const sessions = readJsonFile<StoredSession[]>(this.sessionsFile, []);
    return sessions.find((s) => s.token === token) ?? null;
  }

  async saveSession(session: StoredSession): Promise<void> {
    const sessions = readJsonFile<StoredSession[]>(this.sessionsFile, []).slice(-25);
    sessions.push(session);
    this.writeJsonAtomic(this.sessionsFile, sessions);
  }

  async deleteSession(token: string): Promise<void> {
    const sessions = readJsonFile<StoredSession[]>(this.sessionsFile, []);
    const remaining = sessions.filter((s) => s.token !== token);
    this.writeJsonAtomic(this.sessionsFile, remaining);
  }
}

class SupabaseStorageBackend implements ServerStorageBackend {
  readonly mode = 'supabase' as const;
  private readonly client: SupabaseClient;
  private readonly bucket: string;
  private bucketReady = false;
  private writeLock: Promise<void> = Promise.resolve();
  private storageMigrated = false;

  private static readonly FALLBACK_RECORDS_PATH = '_db/verifications.json';
  private static readonly FALLBACK_SESSIONS_PATH = '_db/sessions.json';

  constructor(url: string, serviceRoleKey: string, bucket: string) {
    this.bucket = bucket;
    this.client = createClient(url, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }

  private isMissingTableError(error: { code?: string; message?: string } | null): boolean {
    if (!error) return false;
    return (
      error.code === 'PGRST205' ||
      error.code === '42P01' ||
      /could not find the table|does not exist/i.test(error.message || '')
    );
  }

  private runSerialized<T>(task: () => Promise<T>): Promise<T> {
    const next = this.writeLock.then(task, task);
    this.writeLock = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  private async ensureBucket(): Promise<void> {
    if (this.bucketReady) return;
    try {
      const { data, error } = await this.client.storage.getBucket(this.bucket);
      if (!error && data) {
        this.bucketReady = true;
        return;
      }

      const { error: createErr } = await this.client.storage.createBucket(this.bucket, {
        public: false,
        fileSizeLimit: 52428800,
      });
      if (!createErr || /already exists|duplicate/i.test(createErr.message)) {
        this.bucketReady = true;
      }
    } catch {
      // Si el bucket ya existe vía Supabase Dashboard o schema.sql, las operaciones continúan
    }
  }

  private async readStorageJson<T>(objectPath: string, fallback: T): Promise<T> {
    await this.ensureBucket();
    const { data, error } = await this.client.storage.from(this.bucket).download(objectPath);
    if (error || !data) return fallback;
    try {
      const text = await data.text();
      if (!text.trim()) return fallback;
      return JSON.parse(text) as T;
    } catch {
      return fallback;
    }
  }

  private async writeStorageJson(objectPath: string, payload: unknown): Promise<void> {
    await this.ensureBucket();
    const body = Buffer.from(JSON.stringify(payload, null, 2), 'utf-8');
    const { error } = await this.client.storage.from(this.bucket).upload(objectPath, body, {
      contentType: 'application/json',
      upsert: true,
    });
    if (error) {
      console.error('[Supabase] Error al guardar índice JSON en Storage:', error.message);
      throw new Error('No se pudo guardar el registro en Supabase Storage.');
    }
  }

  private async migrateFallbackRecordsToSqlIfPresent(
    existingIds: Set<string>
  ): Promise<PersistedVerificationRecord[]> {
    if (this.storageMigrated) return [];
    this.storageMigrated = true;

    const fallbackRecords = await this.readStorageJson<PersistedVerificationRecord[]>(
      SupabaseStorageBackend.FALLBACK_RECORDS_PATH,
      []
    );
    if (!fallbackRecords.length) return [];

    const migrated: PersistedVerificationRecord[] = [];
    for (const rec of fallbackRecords) {
      if (!rec?.id || !rec?.token || existingIds.has(rec.id)) continue;
      const { error } = await this.client.from('kyc_verifications').upsert(
        {
          id: rec.id,
          token: rec.token,
          status: rec.status,
          created_at: rec.createdAt || new Date().toISOString(),
          updated_at: new Date().toISOString(),
          payload: rec,
        },
        { onConflict: 'id' }
      );
      if (!error) {
        migrated.push(rec);
      }
    }

    await this.client.storage
      .from(this.bucket)
      .remove([SupabaseStorageBackend.FALLBACK_RECORDS_PATH]);
    return migrated;
  }

  private buildObjectPath(recordId: string, fileName: string): string {
    const safeId = assertSafeRecordId(recordId);
    const safeFile = assertSafeFileName(fileName);
    return `${safeId}/${safeFile}`;
  }

  async init(): Promise<void> {
    // La verificación del bucket se realiza de forma diferida al recibir solicitudes
  }

  async listRecords(): Promise<PersistedVerificationRecord[]> {
    const { data, error } = await this.client
      .from('kyc_verifications')
      .select('payload')
      .order('created_at', { ascending: false });

    if (error) {
      if (this.isMissingTableError(error)) {
        return this.readStorageJson<PersistedVerificationRecord[]>(
          SupabaseStorageBackend.FALLBACK_RECORDS_PATH,
          []
        );
      }
      console.error('[Supabase] Error al listar verificaciones:', error.message);
      throw new Error('No se pudieron consultar las verificaciones.');
    }

    const records = (data ?? [])
      .map((row) => row.payload as PersistedVerificationRecord)
      .filter((item): item is PersistedVerificationRecord => Boolean(item && item.id));

    if (!this.storageMigrated) {
      const migrated = await this.migrateFallbackRecordsToSqlIfPresent(
        new Set(records.map((r) => r.id))
      );
      if (migrated.length > 0) {
        return [...migrated, ...records];
      }
    }

    return records;
  }

  async getRecordById(id: string): Promise<PersistedVerificationRecord | null> {
    const safeId = assertSafeRecordId(id);
    const { data, error } = await this.client
      .from('kyc_verifications')
      .select('payload')
      .eq('id', safeId)
      .maybeSingle();

    if (error) {
      if (this.isMissingTableError(error)) {
        const records = await this.readStorageJson<PersistedVerificationRecord[]>(
          SupabaseStorageBackend.FALLBACK_RECORDS_PATH,
          []
        );
        return records.find((r) => r.id === safeId) ?? null;
      }
      console.error('[Supabase] Error al obtener verificación por ID:', error.message);
      throw new Error('No se pudo consultar el expediente.');
    }

    return (data?.payload as PersistedVerificationRecord | undefined) ?? null;
  }

  async getRecordByToken(token: string): Promise<PersistedVerificationRecord | null> {
    const safeToken = assertSafeRecordId(token);
    const { data, error } = await this.client
      .from('kyc_verifications')
      .select('payload')
      .eq('token', safeToken)
      .maybeSingle();

    if (error) {
      if (this.isMissingTableError(error)) {
        const records = await this.readStorageJson<PersistedVerificationRecord[]>(
          SupabaseStorageBackend.FALLBACK_RECORDS_PATH,
          []
        );
        return records.find((r) => r.token === safeToken) ?? null;
      }
      console.error('[Supabase] Error al obtener verificación por token:', error.message);
      throw new Error('No se pudo consultar el enlace.');
    }

    return (data?.payload as PersistedVerificationRecord | undefined) ?? null;
  }

  async upsertRecord(record: PersistedVerificationRecord): Promise<void> {
    const safeId = assertSafeRecordId(record.id);
    const safeToken = assertSafeRecordId(record.token);

    const { error } = await this.client.from('kyc_verifications').upsert(
      {
        id: safeId,
        token: safeToken,
        status: record.status,
        created_at: record.createdAt || new Date().toISOString(),
        updated_at: new Date().toISOString(),
        payload: record,
      },
      { onConflict: 'id' }
    );

    if (error) {
      if (this.isMissingTableError(error)) {
        await this.runSerialized(async () => {
          const records = await this.readStorageJson<PersistedVerificationRecord[]>(
            SupabaseStorageBackend.FALLBACK_RECORDS_PATH,
            []
          );
          const idx = records.findIndex((r) => r.id === safeId);
          if (idx === -1) {
            records.unshift(record);
          } else {
            records[idx] = record;
          }
          await this.writeStorageJson(SupabaseStorageBackend.FALLBACK_RECORDS_PATH, records);
        });
        return;
      }
      console.error('[Supabase] Error al guardar verificación:', error.message);
      throw new Error('No se pudo guardar el registro.');
    }
  }

  async deleteRecord(id: string): Promise<void> {
    const safeId = assertSafeRecordId(id);

    try {
      await this.ensureBucket();
      const { data: files } = await this.client.storage.from(this.bucket).list(safeId, {
        limit: 100,
      });
      if (files && files.length > 0) {
        const paths = files
          .map((file) => file.name)
          .filter((name) => Boolean(name))
          .map((name) => `${safeId}/${name}`);
        if (paths.length > 0) {
          const { error: removeErr } = await this.client.storage.from(this.bucket).remove(paths);
          if (removeErr) {
            console.error('[Supabase] Error al eliminar archivos del expediente:', removeErr.message);
          }
        }
      }
    } catch (err) {
      console.error('[Supabase] Error limpiando medios al eliminar expediente:', err);
    }

    const { error } = await this.client.from('kyc_verifications').delete().eq('id', safeId);
    if (error) {
      if (this.isMissingTableError(error)) {
        await this.runSerialized(async () => {
          const records = await this.readStorageJson<PersistedVerificationRecord[]>(
            SupabaseStorageBackend.FALLBACK_RECORDS_PATH,
            []
          );
          const remaining = records.filter((r) => r.id !== safeId);
          await this.writeStorageJson(SupabaseStorageBackend.FALLBACK_RECORDS_PATH, remaining);
        });
        return;
      }
      console.error('[Supabase] Error al eliminar verificación:', error.message);
      throw new Error('No se pudo eliminar el expediente.');
    }
  }

  async saveMediaFile(
    recordId: string,
    fileName: string,
    buffer: Buffer,
    mimeType: string
  ): Promise<void> {
    await this.ensureBucket();
    const objectPath = this.buildObjectPath(recordId, fileName);
    const { error } = await this.client.storage.from(this.bucket).upload(objectPath, buffer, {
      contentType: mimeType || 'application/octet-stream',
      upsert: true,
    });

    if (error) {
      console.error('[Supabase] Error al subir archivo multimedia:', error.message);
      throw new Error('No se pudo guardar el archivo multimedia.');
    }
  }

  async readMediaFile(recordId: string, fileName: string): Promise<Buffer | null> {
    await this.ensureBucket();
    const objectPath = this.buildObjectPath(recordId, fileName);
    const { data, error } = await this.client.storage.from(this.bucket).download(objectPath);
    if (error || !data) {
      return null;
    }
    const arrayBuffer = await data.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }

  async deleteMediaFile(recordId: string, fileName: string): Promise<void> {
    await this.ensureBucket();
    const objectPath = this.buildObjectPath(recordId, fileName);
    await this.client.storage.from(this.bucket).remove([objectPath]);
  }

  async getSession(token: string): Promise<StoredSession | null> {
    const { data, error } = await this.client
      .from('kyc_admin_sessions')
      .select('token, email, name, role, authenticated_at')
      .eq('token', token)
      .maybeSingle();

    if (error) {
      if (this.isMissingTableError(error)) {
        const sessions = await this.readStorageJson<StoredSession[]>(
          SupabaseStorageBackend.FALLBACK_SESSIONS_PATH,
          []
        );
        return sessions.find((s) => s.token === token) ?? null;
      }
      console.error('[Supabase] Error al validar sesión:', error.message);
      throw new Error('No se pudo validar la sesión.');
    }

    if (!data) return null;
    return {
      token: data.token,
      email: data.email,
      name: data.name,
      role: data.role,
      authenticatedAt: data.authenticated_at,
    };
  }

  async saveSession(session: StoredSession): Promise<void> {
    const { error } = await this.client.from('kyc_admin_sessions').upsert(
      {
        token: session.token,
        email: session.email,
        name: session.name,
        role: session.role,
        authenticated_at: session.authenticatedAt,
      },
      { onConflict: 'token' }
    );

    if (error) {
      if (this.isMissingTableError(error)) {
        await this.runSerialized(async () => {
          const sessions = (
            await this.readStorageJson<StoredSession[]>(
              SupabaseStorageBackend.FALLBACK_SESSIONS_PATH,
              []
            )
          ).slice(-29);
          sessions.push(session);
          await this.writeStorageJson(SupabaseStorageBackend.FALLBACK_SESSIONS_PATH, sessions);
        });
        return;
      }
      console.error('[Supabase] Error al guardar sesión:', error.message);
      throw new Error('No se pudo iniciar la sesión.');
    }

    // Mantener la tabla de sesiones acotada a las últimas 30 sesiones activas
    const { data: recent } = await this.client
      .from('kyc_admin_sessions')
      .select('token')
      .order('authenticated_at', { ascending: false })
      .range(30, 200);

    if (recent && recent.length > 0) {
      const staleTokens = recent.map((row) => row.token);
      await this.client.from('kyc_admin_sessions').delete().in('token', staleTokens);
    }
  }

  async deleteSession(token: string): Promise<void> {
    const { error } = await this.client.from('kyc_admin_sessions').delete().eq('token', token);
    if (error) {
      if (this.isMissingTableError(error)) {
        await this.runSerialized(async () => {
          const sessions = await this.readStorageJson<StoredSession[]>(
            SupabaseStorageBackend.FALLBACK_SESSIONS_PATH,
            []
          );
          const remaining = sessions.filter((s) => s.token !== token);
          await this.writeStorageJson(SupabaseStorageBackend.FALLBACK_SESSIONS_PATH, remaining);
        });
        return;
      }
      console.error('[Supabase] Error al cerrar sesión:', error.message);
    }
  }
}

function stripSurroundingQuotes(value: string): string {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function normalizeSupabaseUrl(rawValue: string): string | null {
  const cleaned = stripSurroundingQuotes(rawValue);
  if (!cleaned) return null;

  let parsed: URL;
  try {
    parsed = new URL(cleaned);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' || !parsed.hostname) {
    return null;
  }

  const hostLower = parsed.hostname.toLowerCase();

  // Caso 1: URL del panel web de Supabase (https://supabase.com/dashboard/project/<ref>/...)
  if (hostLower === 'supabase.com' || hostLower === 'app.supabase.com') {
    const match = parsed.pathname.match(/\/project\/([a-z0-9]{10,40})/i);
    if (match?.[1]) {
      return `https://${match[1].toLowerCase()}.supabase.co`;
    }
    return null;
  }

  // Caso 2: Endpoint S3 de Supabase Storage (https://<ref>.storage.supabase.co/storage/v1/s3)
  const s3HostMatch = hostLower.match(/^([a-z0-9-]+)\.storage\.supabase\.co$/);
  if (s3HostMatch?.[1]) {
    return `https://${s3HostMatch[1]}.supabase.co`;
  }

  // Caso 3: URL de proyecto Supabase o dominio personalizado (eliminar cualquier ruta extra como /storage/v1 o /rest/v1)
  return parsed.origin;
}

function normalizeBucketName(rawValue: string): string {
  const cleaned = stripSurroundingQuotes(rawValue).replace(/^\/+|\/+$/g, '');
  if (!cleaned) return 'kyc-media';

  // Si pegaron una ruta completa, tomar el último segmento válido
  const candidate = cleaned.includes('/') ? cleaned.split('/').filter(Boolean).pop() || '' : cleaned;
  if (/^[a-z0-9][a-z0-9._-]{1,62}$/i.test(candidate)) {
    return candidate;
  }
  return 'kyc-media';
}

export function createServerStorageBackend(): ServerStorageBackend {
  const rawSupabaseUrl = process.env.SUPABASE_URL || '';
  const serviceRoleKey = stripSurroundingQuotes(process.env.SUPABASE_SERVICE_ROLE_KEY || '');
  const bucket = normalizeBucketName(process.env.SUPABASE_STORAGE_BUCKET || 'kyc-media');

  if (rawSupabaseUrl.trim() && serviceRoleKey) {
    const normalizedUrl = normalizeSupabaseUrl(rawSupabaseUrl);
    if (!normalizedUrl) {
      console.warn(
        '[Fundación ULEP KYC] SUPABASE_URL no tiene formato de URL de proyecto Supabase válido; usando almacenamiento local.'
      );
      return new LocalDiskStorageBackend();
    }
    return new SupabaseStorageBackend(normalizedUrl, serviceRoleKey, bucket);
  }

  return new LocalDiskStorageBackend();
}
