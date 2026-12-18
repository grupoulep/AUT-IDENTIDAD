import React, { useState } from 'react';
import {
  LayoutDashboard,
  Link2,
  Smartphone,
  LogOut,
  Menu,
  X,
} from 'lucide-react';
import type { AdminSession } from '../../types/kyc';
import { BrandLogo } from '../BrandLogo';

export type AdminSection = 'overview' | 'generator' | 'test_mode';

interface AdminLayoutProps {
  session: AdminSession;
  activeSection: AdminSection;
  pendingReviewCount: number;
  breadcrumbDetail?: string;
  onSelectSection: (section: AdminSection) => void;
  onLogout: () => void;
  headerAction?: React.ReactNode;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{
  id: AdminSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Bandeja KYC', icon: LayoutDashboard },
  { id: 'generator', label: 'Generar Enlace', icon: Link2 },
  { id: 'test_mode', label: 'Modo Prueba', icon: Smartphone },
];

const SECTION_TITLES: Record<AdminSection, string> = {
  overview: 'Resumen y Bandeja de Verificaciones',
  generator: 'Generador de Enlaces Únicos',
  test_mode: 'Modo Prueba (Simulador de Usuario)',
};

export function AdminLayout({
  session,
  activeSection,
  pendingReviewCount,
  breadcrumbDetail,
  onSelectSection,
  onLogout,
  headerAction,
  children,
}: AdminLayoutProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleNavClick = (section: AdminSection) => {
    onSelectSection(section);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen bg-[#F4F8FF] flex text-[#0B1F4B]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white border-r border-blue-100 z-30">
        <div className="h-20 px-5 flex items-center justify-center border-b border-blue-100 shrink-0">
          <BrandLogo size="md" />
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1.5 overflow-y-auto" aria-label="Navegación principal">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  isActive
                    ? 'bg-[#0033A0] text-white'
                    : 'text-slate-600 hover:bg-blue-50 hover:text-[#0033A0]'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {item.id === 'overview' && pendingReviewCount > 0 && (
                  <span
                    className={`font-mono text-xs tabular-nums ${
                      isActive ? 'text-blue-200' : 'text-[#0033A0] font-semibold'
                    }`}
                  >
                    {pendingReviewCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-blue-100">
          <div className="mb-3 px-2">
            <p className="text-sm font-semibold text-[#0B1F4B] truncate">{session.name}</p>
            <p className="text-xs text-slate-500 truncate">{session.email}</p>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium text-slate-600 hover:text-red-700 hover:bg-red-50 transition-colors whitespace-nowrap cursor-pointer"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>Cerrar sesión</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#0B1F4B]/35 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] bg-white h-full flex flex-col border-r border-blue-100 z-10">
            <div className="h-18 px-5 flex items-center justify-between border-b border-blue-100">
              <BrandLogo size="sm" />
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Cerrar menú"
                className="w-10 h-10 flex items-center justify-center rounded-lg text-slate-500 hover:bg-blue-50 hover:text-[#0033A0]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <nav className="flex-1 px-3 py-4 space-y-1.5">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavClick(item.id)}
                    className={`w-full flex items-center justify-between gap-3 px-3.5 py-3 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-[#0033A0] text-white'
                        : 'text-slate-600 hover:bg-blue-50 hover:text-[#0033A0]'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </span>
                    {item.id === 'overview' && pendingReviewCount > 0 && (
                      <span className="font-mono text-xs tabular-nums">{pendingReviewCount}</span>
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="p-4 border-t border-blue-100">
              <p className="text-sm font-semibold text-[#0B1F4B] truncate px-2">{session.name}</p>
              <p className="text-xs text-slate-500 truncate px-2 mb-3">{session.email}</p>
              <button
                type="button"
                onClick={onLogout}
                className="w-full flex items-center gap-2 px-3 py-2.5 rounded-lg text-sm font-medium text-slate-600 hover:text-red-700 hover:bg-red-50 transition-colors"
              >
                <LogOut className="w-4 h-4" />
                <span>Cerrar sesión</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 h-16 bg-white/95 backdrop-blur-xs border-b border-blue-100 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir menú de navegación"
              className="lg:hidden w-10 h-10 -ml-2 flex items-center justify-center rounded-lg text-[#0033A0] hover:bg-blue-50 shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="font-semibold text-[#0B1F4B] truncate">
                {SECTION_TITLES[activeSection]}
              </span>
              {breadcrumbDetail && (
                <>
                  <span className="text-blue-200 shrink-0">/</span>
                  <span className="text-[#0033A0] font-medium truncate">{breadcrumbDetail}</span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">{headerAction}</div>
        </header>

        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
