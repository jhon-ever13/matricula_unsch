import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiClient } from '../api/client.ts';
import { UnschShield } from '../components/InstitutionalLayout.tsx';
import { useAuth } from '../context/AuthContext.tsx';

interface ServiceItem {
  name: string;
  subtitle: string;
  icon: string;
  badge?: string;
  featured?: boolean;
  category: 'pregrado' | 'produccion' | 'administrativa' | 'posgrado';
  route?: string;
}

const SERVICES: ServiceItem[] = [
  { name: 'Aula Virtual', subtitle: 'Plataforma Moodle UNSCH', icon: 'laptop_chromebook', category: 'pregrado' },
  { name: 'Intranet', subtitle: 'Historial y Notas', icon: 'devices', category: 'pregrado', route: '/estudiante' },
  { name: 'Matrícula', subtitle: 'Inscripción 2025-I', icon: 'assignment_turned_in', badge: 'ACTIVO', featured: true, category: 'pregrado', route: '/matricula' },
  { name: 'Gestión Docente', subtitle: 'Registro y Asistencia', icon: 'groups', category: 'pregrado' },
  { name: 'Investigación', subtitle: 'Proyectos y Repositorio', icon: 'biotech', category: 'pregrado' },
  { name: 'Tutoría', subtitle: 'Acompañamiento', icon: 'co_present', category: 'pregrado' },
  { name: 'Bolsa de Trabajo', subtitle: 'Pasantías y Prácticas', icon: 'work_history', category: 'pregrado' },
  { name: 'Trámite Doc.', subtitle: 'Expedientes virtuales', icon: 'folder_shared', category: 'pregrado' },
  { name: 'Admisión', subtitle: 'Convocatorias y CEPRE', icon: 'badge', category: 'produccion' },
  { name: 'Grados y Títulos', subtitle: 'Bachiller y Licenciatura', icon: 'school', category: 'pregrado' },
  { name: 'Bienestar Univ.', subtitle: 'Salud y Deportes', icon: 'monitor_heart', category: 'pregrado' },
  { name: 'Comedor Univ.', subtitle: 'Reserva de Raciones', icon: 'restaurant', category: 'pregrado' },
  { name: 'Pagos en Línea', subtitle: 'Validación y Simulador', icon: 'payments', category: 'administrativa', route: '/pagos' },
  { name: 'Centro de Idiomas', subtitle: 'Inglés, Quechua, Francés', icon: 'translate', category: 'produccion' },
  { name: 'Panel OTI', subtitle: 'Gestión Oferta y Vacantes', icon: 'admin_panel_settings', category: 'administrativa', route: '/admin' },
  { name: 'Escuela Posgrado', subtitle: 'Maestrías y Doctorados', icon: 'workspace_premium', category: 'posgrado' },
];

const DEMO_ACCOUNTS = [
  { label: 'Alumno Regular (202100452)', user: '202100452', hint: 'Pago APROBADO • 22 cr.', icon: 'school' },
  { label: 'Tercio Superior (202001108)', user: '202001108', hint: 'Prom. 15.80 • 26 cr.', icon: 'workspace_premium' },
  { label: 'Pago Pendiente (202200890)', user: '202200890', hint: 'Simular pago en /pagos', icon: 'payments' },
  { label: 'Admin OTI (admin.oti)', user: 'admin.oti', hint: 'Oferta, vacantes y auditoría', icon: 'admin_panel_settings' },
];

export function PortalLoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();

  const [identifier, setIdentifier] = useState('202100452');
  const [password, setPassword] = useState('Unsch2025!');
  const [showPass, setShowPass] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<'all' | 'pregrado' | 'produccion' | 'administrativa' | 'posgrado'>('pregrado');
  const [searchTerm, setSearchTerm] = useState('');
  const [portalStats, setPortalStats] = useState<{ totalCursos: number; totalSecciones: number; vacantesDisponibles: number } | null>(null);

  useEffect(() => {
    apiClient
      .getPortalPublic()
      .then((res) => setPortalStats(res.data.estadisticas))
      .catch(() => undefined);
  }, []);

  const executeLogin = async (id: string, pass: string) => {
    setErrorMsg(null);
    setInfoMsg(null);
    setSubmitting(true);
    try {
      const session = await login(id, pass);
      navigate(session.rol === 'ADMIN' ? '/admin' : '/estudiante');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error de autenticación.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeLogin(identifier, password);
  };

  const filteredServices = SERVICES.filter((svc) => {
    const matchesSearch =
      searchTerm.trim() === '' ||
      `${svc.name} ${svc.subtitle}`.toLowerCase().includes(searchTerm.toLowerCase());
    if (searchTerm.trim() !== '') return matchesSearch;
    if (activeTab === 'pregrado' || activeTab === 'all') return true;
    return svc.category === activeTab;
  });

  return (
    <div className="flex flex-col w-full">
      {/* Immersive Hero Banner */}
      <section className="relative w-full bg-granate-deep overflow-hidden">
        <div
          className="absolute inset-0 bg-cover bg-center mix-blend-overlay opacity-30 transform scale-105"
          style={{
            backgroundImage:
              "url('https://lh3.googleusercontent.com/aida-public/AB6AXuDxxgIXpdzpItfUdGda5hnxT0FddB34FtQMFsjM4DtE7jfzuqN4y5uSiqk_zxDD5ZOFGHiPZIyc6yyKGBger1ZSZY7KIKE0cRd0fHiX-c7frtpXS9J8PBChtkTVo7ieKuCiHw60GSbz--HLy19jc1dRW2aOouGhynETxhGtVAo8klZAeCZx2_ha6yVpfOR0DRBiwn_HP8eaIVOCAx5eUqsEs_1Sme9gmYwkVjHGRg')",
          }}
        />
        <img
          src="/logo-unsch.png"
          alt=""
          className="hidden lg:block absolute right-10 -bottom-8 w-64 h-64 object-contain opacity-10 pointer-events-none select-none"
        />
        <div className="absolute -top-24 -right-24 w-96 h-96 rounded-full bg-secondary-container/15 blur-3xl pointer-events-none" />
        <div className="absolute -bottom-20 -left-20 w-80 h-80 rounded-full bg-primary/40 blur-2xl pointer-events-none" />

        <div className="relative max-w-7xl mx-auto px-margin-mobile lg:px-margin py-space-xl text-on-primary">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-space-lg">
            <div className="flex flex-col gap-space-xs max-w-3xl">
              <div className="inline-flex items-center gap-space-xs self-start px-space-sm py-1 rounded-full bg-primary-container/90 backdrop-blur-sm shadow-sm border border-white/10">
                <span className="w-2 h-2 rounded-full bg-secondary-container animate-pulse" />
                <span className="font-label-sm text-label-sm text-secondary-fixed tracking-wide font-semibold uppercase">
                  Proceso de Matrícula 2025-I Vigente
                </span>
                <span className="font-caption text-caption text-primary-fixed-dim px-1.5 py-0.5 rounded bg-black/25">
                  Fase Regular
                </span>
              </div>
              <h1 className="font-headline-xl-mobile lg:font-headline-xl text-headline-xl-mobile lg:text-headline-xl text-on-primary tracking-tight mt-space-xs">
                Portal de Matrícula y Servicios Académicos
              </h1>
              <p className="font-body-lg text-body-lg text-surface-container-high max-w-2xl font-normal leading-relaxed">
                Plataforma central unificada para estudiantes, docentes y personal institucional de la
                Universidad Nacional de San Cristóbal de Huamanga.
              </p>
            </div>

            <div className="hidden md:flex items-center gap-space-md p-space-md rounded-xl bg-surface-container-lowest/10 backdrop-blur-md self-start lg:self-center shadow-lg border border-white/15">
              <div className="w-12 h-12 rounded-lg bg-secondary-container/20 flex items-center justify-center text-secondary-fixed">
                <span className="material-symbols-outlined text-[28px]">verified</span>
              </div>
              <div className="flex flex-col">
                <span className="font-label-sm text-label-sm text-secondary-fixed uppercase tracking-wider font-semibold">
                  Servidores Académicos
                </span>
                <span className="font-title-md text-title-md text-on-primary font-bold">
                  100% Operativo
                </span>
                <span className="font-caption text-caption text-surface-variant tabular-nums">
                  {portalStats
                    ? `${portalStats.totalSecciones} secciones • ${portalStats.vacantesDisponibles} cupos disp.`
                    : 'Conexión cifrada institucional'}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Main Two Columns */}
      <section id="servicios" className="max-w-7xl mx-auto px-margin-mobile lg:px-margin py-space-xl w-full">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter items-start">
          {/* LEFT COLUMN: Login Card (4 Cols) */}
          <div className="lg:col-span-4 w-full flex flex-col gap-space-lg lg:sticky lg:top-24">
            <div className="bg-surface-container-lowest rounded-xl p-space-lg shadow-xl relative overflow-hidden border border-surface-border">
              <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-primary via-secondary to-primary" />

              <div className="flex flex-col items-center text-center mt-space-xs mb-space-md">
                <div className="w-24 h-24 mb-space-sm p-2 rounded-full bg-surface-container-low border border-surface-border flex items-center justify-center shadow-inner">
                  <UnschShield className="w-full h-full object-contain drop-shadow-sm" />
                </div>
                <span className="font-caption text-caption text-on-surface-variant uppercase tracking-widest font-bold">
                  UNSCH • Fundada 1677
                </span>
                <h2 className="font-headline-sm text-headline-sm text-primary font-bold mt-0.5">
                  Acceso Institucional
                </h2>
                <p className="font-body-sm text-body-sm text-on-surface-variant mt-1">
                  Ingresa tus credenciales para gestionar tu matrícula y horarios.
                </p>
              </div>

              {infoMsg && (
                <div className="mb-3 p-3 rounded-lg bg-unsch-amber-bg border border-unsch-amber text-state-warning text-xs font-medium">
                  {infoMsg}
                </div>
              )}

              {user ? (
                <div className="flex flex-col gap-3 p-4 rounded-xl bg-unsch-success-bg border border-unsch-success/30 text-center">
                  <p className="font-label-md font-bold text-state-success">
                    Sesión activa: {user.nombreCompleto}
                  </p>
                  <button
                    type="button"
                    onClick={() => navigate(user.rol === 'ADMIN' ? '/admin' : '/estudiante')}
                    className="w-full h-11 rounded-lg bg-primary-container hover:bg-granate-hover text-on-primary font-label-md font-semibold transition-colors"
                  >
                    Ir a mi Panel ({user.rol === 'ADMIN' ? 'Administrador' : 'Estudiante'})
                  </button>
                </div>
              ) : (
                <form className="flex flex-col gap-space-md" onSubmit={handleLogin}>
                  {errorMsg && (
                    <div
                      role="alert"
                      className="p-3 rounded-lg bg-unsch-alert-bg border border-unsch-alert text-state-danger text-sm font-medium"
                    >
                      {errorMsg}
                    </div>
                  )}

                  <div className="flex flex-col gap-1.5">
                    <label
                      className="font-label-md text-label-md text-on-surface font-semibold flex justify-between"
                      htmlFor="unsch-user"
                    >
                      <span>Código / Usuario</span>
                      <span className="text-on-surface-variant font-caption text-caption">
                        Ej. 202100452
                      </span>
                    </label>
                    <div className="relative flex items-center">
                      <span className="material-symbols-outlined absolute left-3 text-on-surface-variant text-[20px] pointer-events-none">
                        badge
                      </span>
                      <input
                        id="unsch-user"
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        placeholder="Código de estudiante, DNI o usuario"
                        type="text"
                        required
                        className="w-full h-11 pl-10 pr-3 rounded-lg bg-surface-container-low border border-surface-border text-on-surface font-body-md focus:outline-none focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary-container"
                      />
                    </div>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between">
                      <label
                        className="font-label-md text-label-md text-on-surface font-semibold"
                        htmlFor="unsch-pass"
                      >
                        Contraseña
                      </label>
                      <span className="font-caption text-caption text-text-muted">
                        Demo: Unsch2025!
                      </span>
                    </div>
                    <div className="relative flex items-center">
                      <span className="material-symbols-outlined absolute left-3 text-on-surface-variant text-[20px] pointer-events-none">
                        lock
                      </span>
                      <input
                        id="unsch-pass"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••••••"
                        type={showPass ? 'text' : 'password'}
                        required
                        className="w-full h-11 pl-10 pr-10 rounded-lg bg-surface-container-low border border-surface-border text-on-surface font-body-md focus:outline-none focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary-container"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPass((v) => !v)}
                        aria-label="Mostrar u ocultar contraseña"
                        className="absolute right-3 text-on-surface-variant hover:text-on-surface"
                      >
                        <span className="material-symbols-outlined text-[20px]">
                          {showPass ? 'visibility_off' : 'visibility'}
                        </span>
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full h-11 rounded-lg bg-primary-container hover:bg-granate-hover disabled:opacity-60 text-on-primary font-label-md font-semibold transition-all shadow-md hover:shadow-lg flex items-center justify-center gap-space-xs"
                  >
                    <span>{submitting ? 'Verificando...' : 'Ingresar al Sistema'}</span>
                    <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
                  </button>

                  <div className="relative my-1 flex items-center justify-center">
                    <div className="w-full h-px bg-surface-container-highest" />
                    <span className="absolute bg-surface-container-lowest px-3 font-caption text-caption text-on-surface-variant uppercase tracking-wider">
                      o ingresa con
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setInfoMsg(
                        'En modo demostración académica, utiliza tus credenciales de prueba o los botones de acceso rápido.',
                      )
                    }
                    className="w-full h-10 rounded-lg bg-surface-container-low hover:bg-surface-container-high border border-surface-border text-on-surface font-semibold text-xs flex items-center justify-center gap-2 transition-colors"
                  >
                    <span className="material-symbols-outlined text-[18px] text-primary">
                      account_circle
                    </span>
                    <span>Google Workspace (@unsch.edu.pe)</span>
                  </button>

                  <div className="pt-2 border-t border-surface-border">
                    <p className="font-caption text-caption text-text-muted font-bold uppercase tracking-wider mb-2">
                      Cuentas rápidas de prueba (Unsch2025!)
                    </p>
                    <div className="grid grid-cols-1 gap-1.5">
                      {DEMO_ACCOUNTS.map((acc) => (
                        <div
                          key={acc.user}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-surface-container-low border border-surface-border text-xs"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setIdentifier(acc.user);
                              setPassword('Unsch2025!');
                            }}
                            className="text-left flex items-center gap-2 flex-1 min-w-0 hover:text-primary"
                          >
                            <span className="material-symbols-outlined text-[16px] text-primary">
                              {acc.icon}
                            </span>
                            <div className="truncate">
                              <div className="font-semibold text-text-main truncate">{acc.label}</div>
                              <div className="text-[10px] text-text-muted">{acc.hint}</div>
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => void executeLogin(acc.user, 'Unsch2025!')}
                            className="px-2 py-1 rounded bg-primary/10 hover:bg-primary-container hover:text-on-primary text-primary text-[11px] font-bold transition-colors"
                          >
                            Entrar
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </form>
              )}
            </div>

            <div
              id="ayuda-oti"
              className="rounded-xl p-space-md bg-surface-container-low border border-surface-border shadow-sm flex flex-col gap-space-sm"
            >
              <div className="flex items-start gap-space-sm">
                <div className="w-9 h-9 rounded-lg bg-primary-container text-secondary-fixed flex items-center justify-center flex-shrink-0">
                  <span className="material-symbols-outlined text-[20px]">support_agent</span>
                </div>
                <div className="flex flex-col">
                  <span className="font-label-md font-bold text-on-surface">Mesa de Ayuda OTI</span>
                  <span className="font-caption text-caption text-on-surface-variant">
                    Atención continua: 08:00 - 18:00 h
                  </span>
                </div>
              </div>
              <p className="font-body-sm text-body-sm text-on-surface-variant">
                Si presentas inconvenientes con tu código institucional o validación de pago,
                comunícate con soporte técnico.
              </p>
              <div className="flex items-center justify-between pt-1">
                <span className="font-label-sm font-semibold text-primary">oti@unsch.edu.pe</span>
                <span className="font-caption text-state-success font-semibold flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-state-success" /> En línea
                </span>
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN: Services Matrix (8 Cols) */}
          <div className="lg:col-span-8 w-full flex flex-col gap-space-lg">
            <div className="bg-surface-container-lowest rounded-xl p-space-sm shadow-md border border-surface-border flex flex-col sm:flex-row items-center justify-between gap-space-md">
              <div className="flex items-center gap-1 bg-surface-container-low p-1 rounded-lg w-full sm:w-auto overflow-x-auto">
                {[
                  { id: 'pregrado', label: 'Pregrado' },
                  { id: 'produccion', label: 'Centros de Producción' },
                  { id: 'administrativa', label: 'Gestión Administrativa' },
                  { id: 'posgrado', label: 'Posgrado' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() =>
                      setActiveTab(tab.id as 'pregrado' | 'produccion' | 'administrativa' | 'posgrado')
                    }
                    className={
                      activeTab === tab.id
                        ? 'px-space-md py-1.5 rounded-md font-label-md text-label-md font-semibold bg-primary text-on-primary shadow-sm transition-all whitespace-nowrap'
                        : 'px-space-md py-1.5 rounded-md font-label-md text-label-md font-medium text-on-surface-variant hover:text-on-surface transition-all whitespace-nowrap'
                    }
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="relative w-full sm:w-64 flex items-center">
                <span className="material-symbols-outlined absolute left-3 text-on-surface-variant text-[18px] pointer-events-none">
                  search
                </span>
                <input
                  id="serviceSearch"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Buscar trámite o módulo..."
                  type="text"
                  className="w-full h-9 pl-9 pr-3 rounded-lg bg-surface-container-low border border-surface-border text-on-surface font-body-sm focus:outline-none focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary-container"
                />
              </div>
            </div>

            <div className="bg-gradient-to-r from-primary-container via-granate-deep to-primary text-on-primary rounded-xl p-space-md shadow-md flex flex-col md:flex-row items-center justify-between gap-space-md">
              <div className="flex items-center gap-space-md">
                <div className="w-12 h-12 rounded-xl bg-secondary-container/20 flex items-center justify-center flex-shrink-0 text-secondary-fixed">
                  <span className="material-symbols-outlined text-[28px]">how_to_reg</span>
                </div>
                <div className="flex flex-col">
                  <div className="flex items-center gap-2">
                    <span className="font-title-md font-bold text-on-primary">
                      Matrícula Académica 2025-I
                    </span>
                    <span className="px-2 py-0.5 rounded-full font-caption bg-secondary-container text-on-secondary-container font-bold">
                      ¡EN CURSO!
                    </span>
                  </div>
                  <p className="font-body-sm text-surface-container-high">
                    Revisa tu turno de inscripción, valida prerrequisitos y descarga tu constancia
                    electrónica.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  navigate(user ? (user.rol === 'ADMIN' ? '/admin' : '/matricula') : '/')
                }
                className="px-space-md py-2 rounded-lg bg-secondary-container hover:bg-gold-light text-on-secondary-container font-label-md font-bold whitespace-nowrap shadow-sm transition-colors flex items-center gap-1 self-start md:self-auto"
              >
                <span>Iniciar Matrícula</span>
                <span className="material-symbols-outlined text-[18px]">open_in_new</span>
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-space-md">
              {filteredServices.map((svc) => (
                <button
                  key={svc.name}
                  type="button"
                  onClick={() => {
                    if (svc.route) {
                      navigate(user ? svc.route : '/');
                    } else {
                      setInfoMsg(
                        `El acceso "${svc.name}" es referencial en este prototipo. Usa "Matrícula", "Intranet", "Pagos en Línea" o "Panel OTI".`,
                      );
                    }
                  }}
                  className={`group bg-surface-container-lowest hover:bg-surface-bright rounded-xl p-space-md flex flex-col items-center text-center border ${
                    svc.featured
                      ? 'border-secondary-container shadow-md hover:shadow-xl ring-1 ring-secondary-container/50'
                      : 'border-surface-border shadow-sm hover:shadow-lg'
                  } transition-all duration-200 hover:-translate-y-1 relative`}
                >
                  {svc.badge && (
                    <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded text-[10px] font-bold bg-secondary-container text-on-secondary-container">
                      {svc.badge}
                    </span>
                  )}
                  <div
                    className={`w-14 h-14 rounded-2xl flex items-center justify-center mb-space-sm transition-colors ${
                      svc.featured
                        ? 'bg-secondary-container/25 text-secondary'
                        : 'bg-primary/5 group-hover:bg-primary/10 text-primary'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[32px]">{svc.icon}</span>
                  </div>
                  <span
                    className={`font-title-md font-semibold transition-colors ${
                      svc.featured
                        ? 'text-primary font-bold'
                        : 'text-on-surface group-hover:text-primary'
                    }`}
                  >
                    {svc.name}
                  </span>
                  <span className="font-caption text-on-surface-variant mt-1">{svc.subtitle}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Schedule Bento Section & Guides */}
      <section id="cronograma" className="w-full bg-surface-container-low py-space-xl border-t border-surface-border">
        <div className="max-w-7xl mx-auto px-margin-mobile lg:px-margin flex flex-col gap-space-lg">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-space-sm">
            <div>
              <span className="font-caption text-primary uppercase font-bold tracking-widest">
                Cronograma de Inscripción
              </span>
              <h2 className="font-headline-md text-headline-md text-on-surface font-bold">
                Turnos de Matrícula 2025-I
              </h2>
              <p className="font-body-md text-on-surface-variant">
                Conoce el horario y fecha asignada para tu turno según el promedio ponderado
                semestral.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter">
            <div className="bg-surface-container-lowest rounded-xl p-space-lg shadow-sm border border-surface-border flex flex-col justify-between relative overflow-hidden">
              <div className="absolute top-0 left-0 right-0 h-1 bg-secondary" />
              <div>
                <div className="flex items-center justify-between mb-space-sm">
                  <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-secondary-fixed text-on-secondary-fixed">
                    GRUPO DE EXCELENCIA
                  </span>
                  <span className="font-label-sm text-state-success font-bold flex items-center gap-1">
                    <span className="material-symbols-outlined text-[16px]">check_circle</span>{' '}
                    Finalizado
                  </span>
                </div>
                <h3 className="font-title-md font-bold text-on-surface">
                  Ponderados Altos y Primeros Puestos
                </h3>
                <p className="font-body-sm text-on-surface-variant mt-1">
                  Estudiantes con promedio ≥ 14.50 (hasta 26 créditos autorizados).
                </p>
              </div>
              <div className="mt-space-md pt-space-sm bg-surface-container-low p-space-sm rounded-lg flex items-center justify-between">
                <div>
                  <span className="font-caption text-on-surface-variant">Fecha</span>
                  <p className="font-label-md font-bold text-on-surface">17 - 18 Marzo</p>
                </div>
                <div className="text-right">
                  <span className="font-caption text-on-surface-variant">Horario</span>
                  <p className="font-label-md font-bold text-on-surface">08:00 - 23:59 h</p>
                </div>
              </div>
            </div>

            <div className="bg-surface-container-lowest rounded-xl p-space-lg shadow-md border border-primary/30 flex flex-col justify-between relative overflow-hidden">
              <div className="absolute top-0 left-0 right-0 h-1 bg-primary" />
              <div>
                <div className="flex items-center justify-between mb-space-sm">
                  <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-primary text-on-primary">
                    TURNO EN CURSO
                  </span>
                  <span className="font-label-sm text-primary font-bold flex items-center gap-1 animate-pulse">
                    <span className="material-symbols-outlined text-[16px]">radio_button_checked</span>{' '}
                    Activo hoy
                  </span>
                </div>
                <h3 className="font-title-md font-bold text-primary">
                  Estudiantes Regulares UNSCH
                </h3>
                <p className="font-body-sm text-on-surface-variant mt-1">
                  Matrícula por facultades e ingreso correlativo según créditos aprobados.
                </p>
              </div>
              <div className="mt-space-md pt-space-sm bg-primary/5 p-space-sm rounded-lg flex items-center justify-between">
                <div>
                  <span className="font-caption text-on-surface-variant">Fecha</span>
                  <p className="font-label-md font-bold text-primary">19 - 22 Marzo</p>
                </div>
                <div className="text-right">
                  <span className="font-caption text-on-surface-variant">Horario</span>
                  <p className="font-label-md font-bold text-primary">Según Cita Web</p>
                </div>
              </div>
            </div>

            <div className="bg-surface-container-lowest rounded-xl p-space-lg shadow-sm border border-surface-border flex flex-col justify-between relative overflow-hidden">
              <div className="absolute top-0 left-0 right-0 h-1 bg-surface-variant" />
              <div>
                <div className="flex items-center justify-between mb-space-sm">
                  <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-surface-container-high text-on-surface-variant">
                    PRÓXIMA FASE
                  </span>
                  <span className="font-label-sm text-on-surface-variant font-semibold">
                    Pendiente
                  </span>
                </div>
                <h3 className="font-title-md font-bold text-on-surface">
                  Extemporánea y Rectificaciones
                </h3>
                <p className="font-body-sm text-on-surface-variant mt-1">
                  Modificación de asignaturas, desmatriculación y casos especiales autorizados.
                </p>
              </div>
              <div className="mt-space-md pt-space-sm bg-surface-container-low p-space-sm rounded-lg flex items-center justify-between">
                <div>
                  <span className="font-caption text-on-surface-variant">Fecha</span>
                  <p className="font-label-md font-bold text-on-surface">24 - 26 Marzo</p>
                </div>
                <div className="text-right">
                  <span className="font-caption text-on-surface-variant">Horario</span>
                  <p className="font-label-md font-bold text-on-surface">08:30 - 16:00 h</p>
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-space-md">
            <div className="p-space-md bg-surface-container-lowest rounded-xl border border-surface-border flex items-center gap-space-md shadow-sm">
              <div className="w-12 h-12 rounded-lg bg-primary/10 text-primary flex items-center justify-center flex-shrink-0">
                <span className="material-symbols-outlined text-[24px]">picture_as_pdf</span>
              </div>
              <div className="flex flex-col flex-1 min-w-0">
                <span className="font-label-md font-bold text-on-surface truncate">
                  Guía Práctica del Estudiante - Matrícula 2025-I
                </span>
                <span className="font-caption text-on-surface-variant">
                  Reglamento de créditos, prerrequisitos y pagos
                </span>
              </div>
              <span className="px-3 py-1.5 rounded-lg bg-surface-container text-primary text-xs font-semibold">
                Manual PDF
              </span>
            </div>

            <div className="p-space-md bg-surface-container-lowest rounded-xl border border-surface-border flex items-center gap-space-md shadow-sm">
              <div className="w-12 h-12 rounded-lg bg-secondary-container/25 text-secondary flex items-center justify-center flex-shrink-0">
                <span className="material-symbols-outlined text-[24px]">play_circle</span>
              </div>
              <div className="flex flex-col flex-1 min-w-0">
                <span className="font-label-md font-bold text-on-surface truncate">
                  Guía Visual: Armado de Horario Sin Cruces
                </span>
                <span className="font-caption text-on-surface-variant">
                  Diferenciación Teoría (Granate), Lab (Azul) y Taller (Verde)
                </span>
              </div>
              <span className="px-3 py-1.5 rounded-lg bg-surface-container text-secondary text-xs font-semibold">
                Instructivo
              </span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
