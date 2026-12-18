import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, RefreshCw } from 'lucide-react';
import type { AdminSession, CreateLinkInput, VerificationRecord } from './types/kyc';
import {
  getStoredAdminSession,
  logoutAdmin,
  verifyStoredAdminSession,
} from './services/authService';
import {
  computeDashboardMetrics,
  requestDurableBrowserStorage,
  storageService,
  subscribeStorageChanges,
} from './services/storageService';
import { navigateToPath, parseCurrentRoute, type AppRoute } from './utils/router';
import { LoginScreen } from './components/auth/LoginScreen';
import { AdminLayout, type AdminSection } from './components/admin/AdminLayout';
import { VerificationsOverview } from './components/admin/VerificationsOverview';
import { LinkGenerator } from './components/admin/LinkGenerator';
import { AuditDetailView } from './components/admin/AuditDetailView';
import { TestModeSimulator } from './components/admin/TestModeSimulator';
import { PublicVerificationFlow } from './components/public/PublicVerificationFlow';

export default function App() {
  const [route, setRoute] = useState<AppRoute>(() => parseCurrentRoute());
  const [session, setSession] = useState<AdminSession | null>(() => getStoredAdminSession());
  const [activeSection, setActiveSection] = useState<AdminSection>('overview');
  const [records, setRecords] = useState<VerificationRecord[]>([]);
  const [loadingRecords, setLoadingRecords] = useState<boolean>(true);
  const [selectedAuditId, setSelectedAuditId] = useState<string | null>(null);

  // Escuchar cambios de navegación (History API + hash)
  useEffect(() => {
    const syncRoute = () => setRoute(parseCurrentRoute());
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hashchange', syncRoute);
    };
  }, []);

  // Validar sesión existente contra el servidor al cargar la vista administrativa
  useEffect(() => {
    if (route.type !== 'admin') return;
    let active = true;
    verifyStoredAdminSession().then((validSession) => {
      if (!active) return;
      setSession(validSession);
    });
    return () => {
      active = false;
    };
  }, [route.type]);

  // Solicitar almacenamiento persistente del navegador desde el inicio
  useEffect(() => {
    requestDurableBrowserStorage();
  }, []);

  const refreshRecords = useCallback(async (silent = false) => {
    if (!silent) {
      setLoadingRecords(true);
    }
    try {
      const list = await storageService.listVerifications();
      setRecords(list);
    } catch {
      const validSession = await verifyStoredAdminSession();
      if (!validSession) {
        setSession(null);
      }
    } finally {
      if (!silent) {
        setLoadingRecords(false);
      }
    }
  }, []);

  // Cargar registros solo cuando el administrador ha iniciado sesión y está en la vista admin
  useEffect(() => {
    if (route.type === 'admin' && session) {
      void refreshRecords(false);
    }
  }, [route.type, session, refreshRecords]);

  // Sincronización instantánea entre pestañas, al volver al foco y cada 10 s
  useEffect(() => {
    if (route.type !== 'admin' || !session) return;

    const unsubscribe = subscribeStorageChanges(() => {
      void refreshRecords(true);
    });

    const handleFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void refreshRecords(true);
      }
    };

    window.addEventListener('focus', handleFocusOrVisible);
    document.addEventListener('visibilitychange', handleFocusOrVisible);

    const interval = window.setInterval(() => {
      void refreshRecords(true);
    }, 10_000);

    return () => {
      unsubscribe();
      window.removeEventListener('focus', handleFocusOrVisible);
      document.removeEventListener('visibilitychange', handleFocusOrVisible);
      window.clearInterval(interval);
    };
  }, [route.type, session, refreshRecords]);

  const metrics = useMemo(() => computeDashboardMetrics(records), [records]);

  const selectedAuditRecord = useMemo(() => {
    if (!selectedAuditId) return null;
    return records.find((r) => r.id === selectedAuditId) ?? null;
  }, [records, selectedAuditId]);

  const handleLogout = () => {
    logoutAdmin();
    setSession(null);
    setSelectedAuditId(null);
    setActiveSection('overview');
  };

  const handleCreateLink = async (input: CreateLinkInput): Promise<VerificationRecord> => {
    const created = await storageService.createVerificationLink(input);
    await refreshRecords();
    return created;
  };

  const handleRevokeLink = async (id: string) => {
    await storageService.revokeVerificationLink(id);
    await refreshRecords(true);
  };

  const handleDeleteRecord = async (id: string) => {
    await storageService.deleteVerification(id);
    try {
      window.localStorage.removeItem(`ulep_audit_notes_draft_${id}`);
    } catch {
      // Ignorar
    }
    setRecords((prev) => prev.filter((item) => item.id !== id));
    setSelectedAuditId((prev) => (prev === id ? null : prev));
    await refreshRecords(true);
  };

  const handleOpenPublicRoute = (token: string) => {
    navigateToPath(`/verificar/${encodeURIComponent(token)}`);
  };

  const handleDecisionSaved = (updated: VerificationRecord) => {
    setRecords((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
  };

  // RUTA PÚBLICA DE VERIFICACIÓN (/verificar/:token) — accesible sin iniciar sesión
  if (route.type === 'verify') {
    return <PublicVerificationFlow mode="public" token={route.token} />;
  }

  // MÓDULO 1: PROTECCIÓN TOTAL DEL PANEL ADMIN — si no hay sesión, mostrar únicamente Login
  if (!session) {
    return <LoginScreen onLoginSuccess={(newSession) => setSession(newSession)} />;
  }

  // MÓDULO 2: PANEL DE ADMINISTRACIÓN
  const handleSelectSection = (section: AdminSection) => {
    setActiveSection(section);
    setSelectedAuditId(null);
  };

  const headerAction =
    activeSection === 'overview' && !selectedAuditRecord ? (
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => void refreshRecords()}
          title="Actualizar bandeja"
          className="h-9 w-9 rounded-lg border border-blue-200 bg-white text-[#0033A0] hover:bg-blue-50 flex items-center justify-center cursor-pointer"
        >
          <RefreshCw className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => handleSelectSection('generator')}
          className="h-9 px-3.5 rounded-lg bg-[#0033A0] text-white text-xs font-semibold hover:bg-[#00267A] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Nuevo enlace</span>
        </button>
      </div>
    ) : null;

  return (
    <AdminLayout
      session={session}
      activeSection={activeSection}
      pendingReviewCount={metrics.completed}
      breadcrumbDetail={selectedAuditRecord ? `Auditoría: ${selectedAuditRecord.caseName}` : undefined}
      onSelectSection={handleSelectSection}
      onLogout={handleLogout}
      headerAction={headerAction}
    >
      {activeSection === 'overview' &&
        (selectedAuditRecord ? (
          <AuditDetailView
            record={selectedAuditRecord}
            auditorEmail={session.email}
            onBack={() => setSelectedAuditId(null)}
            onDecisionSaved={handleDecisionSaved}
            onDeleteRecord={handleDeleteRecord}
          />
        ) : (
          <VerificationsOverview
            records={records}
            metrics={metrics}
            loading={loadingRecords}
            onOpenAudit={(rec) => setSelectedAuditId(rec.id)}
            onRevokeLink={handleRevokeLink}
            onDeleteRecord={handleDeleteRecord}
            onNavigateToGenerator={() => handleSelectSection('generator')}
            onNavigateToTestMode={() => handleSelectSection('test_mode')}
            onOpenPublicRoute={handleOpenPublicRoute}
          />
        ))}

      {activeSection === 'generator' && (
        <LinkGenerator
          adminEmail={session.email}
          records={records}
          onCreateLink={handleCreateLink}
          onRevokeLink={handleRevokeLink}
          onOpenPublicRoute={handleOpenPublicRoute}
        />
      )}

      {activeSection === 'test_mode' && <TestModeSimulator />}
    </AdminLayout>
  );
}
