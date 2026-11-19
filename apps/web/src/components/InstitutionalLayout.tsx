import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.tsx';

export function UnschShield({ className = 'h-10 w-10 object-contain' }: { className?: string }) {
  const [imgError, setImgError] = useState(false);

  if (imgError) {
    return (
      <svg viewBox="0 0 64 72" className={className} aria-label="Escudo institucional UNSCH">
        <path
          d="M8 6h48v34c0 16-24 26-24 26S8 56 8 40V6z"
          fill="#6B1119"
          stroke="#FECE57"
          strokeWidth="3"
        />
        <text
          x="32"
          y="33"
          textAnchor="middle"
          fill="#FECE57"
          fontSize="12"
          fontWeight="700"
          fontFamily="Inter, sans-serif"
        >
          UNSCH
        </text>
        <text
          x="32"
          y="48"
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize="8"
          fontWeight="600"
          fontFamily="Inter, sans-serif"
        >
          1677
        </text>
      </svg>
    );
  }

  return (
    <img
      src="/logo-unsch.png"
      alt="Escudo Oficial de la Universidad Nacional de San Cristóbal de Huamanga"
      className={className}
      onError={() => setImgError(true)}
    />
  );
}

function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');
}

export function StudentProcessStepper() {
  const { user, payment, receipt } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  if (!user || user.rol !== 'ESTUDIANTE') return null;

  const payOk = payment?.estado === 'APROBADO';
  const hasMat = Boolean(receipt);
  const steps = [
    { path: '/estudiante', label: '1. Ficha Académica', icon: 'person', done: true },
    { path: '/pagos', label: '2. Pago Matrícula', icon: 'payments', done: payOk },
    { path: '/matricula', label: '3. Selección y Horario', icon: 'calendar_view_week', done: hasMat },
    { path: '/constancia', label: '4. Constancia Oficial', icon: 'verified', done: hasMat },
  ];

  return (
    <div className="no-print bg-surface-container-lowest border-b border-surface-border">
      <div className="max-w-7xl mx-auto px-margin-mobile lg:px-margin py-3 flex flex-wrap items-center justify-between gap-2">
        {steps.map((st, idx) => {
          const current = location.pathname === st.path;
          return (
            <React.Fragment key={st.path}>
              <button
                type="button"
                onClick={() => navigate(st.path)}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  current
                    ? 'bg-primary-container text-on-primary shadow-sm'
                    : st.done
                      ? 'bg-unsch-success-bg text-state-success hover:opacity-90'
                      : 'bg-surface-container-low text-text-muted hover:bg-surface-container-high'
                }`}
              >
                <span className="material-symbols-outlined text-[16px]">
                  {st.done && !current ? 'check_circle' : st.icon}
                </span>
                <span>{st.label}</span>
              </button>
              {idx < steps.length - 1 && (
                <span className="hidden md:inline text-text-muted">›</span>
              )}
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
}

export function InstitutionalLayout({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const isActive = (path: string) => location.pathname === path;

  const navItems = user
    ? user.rol === 'ADMIN'
      ? [
          { path: '/', label: 'Portal', icon: 'home' },
          { path: '/admin', label: 'Panel Administrador', icon: 'admin_panel_settings' },
        ]
      : [
          { path: '/', label: 'Inicio', icon: 'home' },
          { path: '/estudiante', label: 'Mi Resumen', icon: 'person' },
          { path: '/matricula', label: 'Matrícula', icon: 'assignment_turned_in' },
          { path: '/pagos', label: 'Pagos', icon: 'payments' },
          { path: '/constancia', label: 'Constancia', icon: 'verified' },
        ]
    : [
        { path: '/', label: 'Inicio', icon: 'home' },
        { path: '/#servicios', label: 'Matrícula', icon: 'assignment_turned_in' },
        { path: '/#cronograma', label: 'Calendario', icon: 'calendar_month' },
        { path: '/#ayuda-oti', label: 'Mesa de Ayuda', icon: 'support_agent' },
      ];

  return (
    <div className="min-h-screen flex flex-col bg-surface text-on-surface">
      <header className="fixed top-0 left-0 right-0 z-50 bg-surface/95 backdrop-blur-xl shadow-[0_1px_10px_rgba(0,0,0,0.06)] border-b border-surface-border">
        <div className="h-20 max-w-7xl mx-auto px-margin-mobile lg:px-margin flex items-center justify-between gap-space-md">
          <Link to="/" className="flex items-center gap-3 min-w-0">
            <UnschShield className="h-11 w-11 object-contain flex-shrink-0 drop-shadow-sm" />
            <div className="flex flex-col min-w-0">
              <span className="font-label-md text-label-md text-primary font-extrabold tracking-tight truncate">
                UNIVERSIDAD NACIONAL DE SAN CRISTÓBAL DE HUAMANGA
              </span>
              <span className="font-caption text-caption text-on-surface-variant flex items-center gap-1.5">
                <span className="inline-block w-2 h-2 rounded-full bg-state-success animate-pulse" />
                Portal Académico • Semestre 2025-I • Primum Vivere Deinde Philosophari
              </span>
            </div>
          </Link>

          <nav className="hidden lg:flex items-center gap-1.5">
            {navItems.map((item) => {
              const active = isActive(item.path);
              const baseCls = active
                ? 'px-3.5 py-2 transition-colors bg-primary-container text-on-primary font-semibold rounded-lg text-sm flex items-center gap-1.5 shadow-sm'
                : 'px-3.5 py-2 font-label-md text-sm text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface rounded-lg transition-colors flex items-center gap-1.5';
              if (item.path.includes('#')) {
                return (
                  <a key={item.path} href={item.path} className={baseCls}>
                    <span className="material-symbols-outlined text-[18px]">{item.icon}</span>
                    <span>{item.label}</span>
                  </a>
                );
              }
              return (
                <Link key={item.path} to={item.path} className={baseCls}>
                  <span className="material-symbols-outlined text-[18px]">{item.icon}</span>
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-space-sm">
            {user ? (
              <>
                <div className="hidden sm:flex flex-col text-right">
                  <span className="font-label-sm text-label-sm font-bold text-on-surface">
                    {user.nombreCompleto}
                  </span>
                  <span className="font-caption text-caption text-on-surface-variant">
                    {user.rol === 'ADMIN' ? 'Administrador OTI' : `Código ${user.username}`}
                  </span>
                </div>
                <div className="w-9 h-9 rounded-full bg-primary-container text-secondary-fixed font-bold text-xs flex items-center justify-center shadow-sm">
                  {getInitials(user.nombreCompleto)}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    logout();
                    navigate('/');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-surface-container-high hover:bg-primary hover:text-on-primary text-on-surface font-label-sm text-xs font-bold transition-colors flex items-center gap-1"
                >
                  <span className="material-symbols-outlined text-[16px]">logout</span>
                  <span className="hidden sm:inline">Salir</span>
                </button>
              </>
            ) : (
              <>
                <div className="hidden sm:flex flex-col text-right">
                  <span className="font-label-sm text-label-sm font-semibold text-on-surface">
                    Atención y Soporte
                  </span>
                  <span className="font-caption text-caption text-on-surface-variant">
                    soporte@unsch.edu.pe
                  </span>
                </div>
                <div className="w-9 h-9 rounded-full bg-primary flex items-center justify-center shadow-sm">
                  <span className="material-symbols-outlined text-on-primary text-[18px]">
                    person
                  </span>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="w-full pt-20 flex-1 bg-surface">{children}</main>

      <footer className="w-full bg-surface-container-low mt-space-xl border-t border-surface-border">
        <div className="max-w-7xl mx-auto px-margin-mobile lg:px-margin py-space-xl">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-gutter">
            <div className="flex flex-col gap-space-sm">
              <div className="flex items-center gap-2.5">
                <UnschShield className="h-9 w-9 object-contain" />
                <span className="font-title-md text-title-md text-primary font-bold">
                  UNSCH Digital
                </span>
              </div>
              <p className="font-body-sm text-body-sm text-on-surface-variant">
                Prototipo académico no oficial para la gestión de matrícula, control atómico de
                vacantes y seguimiento curricular.
              </p>
              <span className="font-caption italic text-primary font-semibold">
                Primum Vivere Deinde Philosophari • 1677
              </span>
            </div>
            <div className="flex flex-col gap-space-sm">
              <span className="font-label-md text-label-md text-on-surface font-semibold">
                Canales de Atención
              </span>
              <span className="font-body-sm text-body-sm text-on-surface-variant">
                Mesa de Partes Virtual
              </span>
              <span className="font-body-sm text-body-sm text-on-surface-variant">
                Unidad de Matrícula y Registros
              </span>
              <span className="font-body-sm text-body-sm text-on-surface-variant">
                Oficina de Tecnologías de la Información
              </span>
            </div>
            <div className="flex flex-col gap-space-sm">
              <span className="font-label-md text-label-md text-on-surface font-semibold">
                Normativa y Arquitectura
              </span>
              <span className="font-body-sm text-body-sm text-on-surface-variant">
                Reglamento de Matrícula 2025
              </span>
              <span className="font-body-sm text-body-sm text-on-surface-variant">
                Arquitectura Modular SDD + D1
              </span>
              <span className="font-body-sm text-body-sm text-on-surface-variant">
                Control Atómico de Vacantes
              </span>
            </div>
            <div className="flex flex-col gap-space-sm">
              <span className="font-label-md text-label-md text-on-surface font-semibold">
                Periodo Vigente
              </span>
              <div className="p-space-sm bg-surface-container rounded-lg border border-surface-border">
                <span className="font-label-sm text-label-sm font-semibold text-secondary-container bg-primary px-space-xs py-0.5 rounded">
                  ACTIVO
                </span>
                <p className="font-body-sm text-body-sm text-on-surface mt-space-xs font-semibold">
                  Semestre Académico 2025-I
                </p>
                <p className="font-caption text-caption text-on-surface-variant">Ayacucho, Perú</p>
              </div>
            </div>
          </div>
          <div className="mt-space-lg pt-space-md border-t border-surface-border flex flex-col sm:flex-row justify-between items-center gap-space-sm">
            <span className="font-caption text-caption text-on-surface-variant">
              © 2025 Prototipo Académico UNSCH — Arquitectura de Software.
            </span>
            <span className="font-caption text-caption text-on-surface-variant">
              Demostración académica con datos sintéticos (no conecta a sistemas reales).
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
