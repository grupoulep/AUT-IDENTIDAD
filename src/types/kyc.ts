export type VerificationStatus =
  | 'pending'
  | 'completed'
  | 'approved'
  | 'rejected'
  | 'expired'
  | 'revoked';

export type CameraPermissionState =
  | 'granted'
  | 'denied'
  | 'prompt'
  | 'unavailable'
  | 'fallback_simulated';

export interface StepTimestamps {
  startedAt?: string;
  idFrontCapturedAt?: string;
  idBackCapturedAt?: string;
  facialCapturedAt?: string;
  submittedAt?: string;
}

export interface VerificationMetadata {
  publicIp: string;
  ipSource: 'ipify' | 'fallback';
  timezone: string;
  language: string;
  operatingSystem: string;
  browser: string;
  deviceType: 'Móvil' | 'Tablet' | 'Escritorio';
  userAgent: string;
  screenResolution: string;
  viewportSize: string;
  openedAt: string;
  submittedAt?: string;
  durationSeconds?: number;
  cameraPermission: CameraPermissionState;
  cameraDevicesDetected?: number;
  stepTimestamps: StepTimestamps;
}

export interface VerificationMediaBlobs {
  idFrontBlob: Blob;
  idBackBlob: Blob;
  facialPhotoBlob: Blob;
  livenessVideoBlob: Blob | null;
  livenessVideoMimeType: string;
  livenessVideoDurationMs: number;
}

export interface VerificationMediaUrls {
  idFrontUrl: string;
  idBackUrl: string;
  facialPhotoUrl: string;
  livenessVideoUrl: string | null;
  livenessVideoMimeType: string;
  livenessVideoDurationMs: number;
  livenessVideoSizeBytes: number;
}

export interface AuditDecision {
  status: 'approved' | 'rejected';
  reviewedBy: string;
  reviewedAt: string;
  notes: string;
}

export interface VerificationRecord {
  id: string;
  token: string;
  caseName: string;
  expectedDocumentNumber?: string;
  createdAt: string;
  expiresAt: string;
  validityMinutes: number;
  singleUse: boolean;
  status: VerificationStatus;
  createdBy: string;
  openedAt?: string;
  submittedAt?: string;
  revokedAt?: string;
  metadata?: VerificationMetadata;
  hasMedia: boolean;
  mediaSummary?: {
    livenessVideoMimeType: string;
    livenessVideoDurationMs: number;
    livenessVideoSizeBytes: number;
  };
  audit?: AuditDecision;
}

export interface CreateLinkInput {
  caseName: string;
  expectedDocumentNumber?: string;
  validityMinutes: number;
  singleUse: boolean;
  createdBy: string;
}

export interface SubmitVerificationInput {
  token: string;
  metadata: VerificationMetadata;
  media: VerificationMediaBlobs;
}

export interface TokenValidationResult {
  valid: boolean;
  reason?: 'not_found' | 'expired' | 'used' | 'revoked';
  record?: VerificationRecord;
}

export interface AdminSession {
  email: string;
  name: string;
  role: string;
  authenticatedAt: string;
  /** Campo reservado para token JWT al conectar con un backend real */
  accessToken: string;
}

export interface DashboardMetrics {
  total: number;
  pending: number;
  completed: number;
  approved: number;
  rejected: number;
  expired: number;
}

export interface TestSimulationSnapshot {
  currentStep: 'intro' | 'id_front' | 'id_back' | 'facial' | 'submitted';
  metadata: VerificationMetadata;
  idFrontPreviewUrl: string | null;
  idBackPreviewUrl: string | null;
  facialPhotoPreviewUrl: string | null;
  livenessVideoPreviewUrl: string | null;
  livenessVideoMimeType: string;
  livenessVideoSizeBytes: number;
  livenessVideoDurationMs: number;
}

export interface VerificationDraft {
  token: string;
  step: 'intro' | 'id_front' | 'id_back' | 'facial';
  metadata: VerificationMetadata;
  idFrontBlob?: Blob | null;
  idBackBlob?: Blob | null;
  facialPhotoBlob?: Blob | null;
  livenessVideoBlob?: Blob | null;
  livenessVideoMimeType?: string;
  livenessVideoDurationMs?: number;
  updatedAt: string;
}
