import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiClient } from '../api/client.ts';
import { UnschShield } from '../components/InstitutionalLayout.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import type { PublicPortalInfo } from '../shared.ts';

interface QuickModule {
  name: string;
  icon: string;
  featured?: boolean;
  route?: string;
}

const QUICK_MODULES: QuickModule[] = [
  { name: 'Matrícula', icon: 'assignment_turned_in', featured: true, route: '/matricula' },
  { name: 'Mi Ficha', icon: 'badge', route: '/estudiante' },
  { name: 'Pagos', icon: 'payments', route: '/pagos' },
  { name: 'Constancia', icon: 'verified', route: '/constancia' },
  { name: 'Panel OTI', icon: 'admin_panel_settings', route: '/admin' },
  { name: 'Aula Virtual', icon: 'laptop_chromebook' },
];

const conditions = { REGULAR: 'Regular', TERCIO_SUPERIOR: 'Tercio superior', OBSERVADO: 'Observado' };
const limaDateTime = new Intl.DateTimeFormat('es-PE', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Lima', hourCycle: 'h23',
});

export function PortalLoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [portal, setPortal] = useState<PublicPortalInfo | null>(null);
  const [portalError, setPortalError] = useState(false);
  const period = portal?.periodo;
  const periodStatus = period?.estado === 'ACTIVO' ? 'Periodo activo' : period?.estado === 'CERRADO' ? 'Periodo cerrado'
    : period ? 'Periodo en preparación' : 'Sin periodo publicado';

  useEffect(() => {
    apiClient
      .getPortalPublic()
      .then((res) => setPortal(res.data))
      .catch(() => setPortalError(true));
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

  return (
    <div className="flex flex-col w-full">
      {/* Hero Compacto */}
      <section className="relative w-full bg-gradient-to-r from-granate-deep via-primary-container to-primary overflow-hidden">
        <img
          src="/logo-unsch.png"
          alt=""
          className="hidden lg:block absolute right-10 -bottom-10 w-52 h-52 object-contain opacity-10 pointer-events-none select-none"
        />
        <div className="relative max-w-7xl mx-auto px-margin-mobile lg:px-margin py-6 lg:py-8 text-on-primary flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex flex-col gap-1.5">
            <div className="inline-flex items-center gap-2 self-start px-3 py-0.5 rounded-full bg-white/10 border border-white/15 text-xs font-semibold text-secondary-fixed">
              <span className="w-2 h-2 rounded-full bg-secondary-container animate-pulse" />
              <span>{period ? `Semestre ${period.codigo} · ${period.fase}` : 'Demostración académica'}</span>
            </div>
            <h1 className="text-2xl lg:text-3xl font-bold tracking-tight">
              Portal de Matrícula y Servicios Académicos
            </h1>
          </div>

          {period?.estado === 'ACTIVO' && portal && <div className="inline-flex items-center gap-3 px-4 py-2.5 rounded-xl bg-white/10 backdrop-blur-sm border border-white/15 self-start md:self-center">
            <span className="material-symbols-outlined text-secondary-fixed text-[24px]">verified</span>
            <div className="flex flex-col leading-tight">
              <span className="text-xs font-bold text-white">Oferta académica</span>
              <span className="text-[11px] text-white/80 tabular-nums">
                {portal.estadisticas.totalSecciones} secciones · {portal.estadisticas.vacantesDisponibles} cupos
              </span>
            </div>
          </div>}
        </div>
      </section>

      {/* Contenido Principal Limpio */}
      <section id="servicios" className="max-w-7xl mx-auto px-margin-mobile lg:px-margin py-8 w-full">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* IZQUIERDA (5 cols): Acceso Institucional */}
          <div className="lg:col-span-5 w-full">
            <div className="bg-surface-container-lowest rounded-xl p-6 shadow-lg relative overflow-hidden border border-surface-border">
              <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-primary via-secondary to-primary" />

              <div className="flex items-center gap-3.5 mb-5">
                <div className="w-14 h-14 p-1.5 rounded-full bg-surface-container-low border border-surface-border flex items-center justify-center flex-shrink-0">
                  <UnschShield className="w-full h-full" />
                </div>
                <div>
                  <span className="text-[11px] text-text-muted uppercase tracking-wider font-bold">
                    UNSCH • 1677
                  </span>
                  <h2 className="text-lg text-primary font-bold">Acceso Institucional</h2>
                </div>
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="mb-4 p-3 rounded-lg bg-unsch-alert-bg border border-unsch-alert text-state-danger text-xs font-semibold"
                >
                  {errorMsg}
                </div>
              )}

              {infoMsg && (
                <div className="mb-4 p-3 rounded-lg bg-unsch-amber-bg border border-unsch-amber text-state-warning text-xs font-medium">
                  {infoMsg}
                </div>
              )}

              {user ? (
                <div className="flex flex-col gap-3 p-4 rounded-xl bg-unsch-success-bg border border-unsch-success text-center">
                  <p className="text-sm font-bold text-state-success">{user.nombreCompleto}</p>
                  <button
                    type="button"
                    onClick={() => navigate(user.rol === 'ADMIN' ? '/admin' : '/estudiante')}
                    className="w-full h-10 rounded-lg bg-primary-container hover:bg-granate-hover text-on-primary font-semibold text-sm transition-colors"
                  >
                    Ir a mi Panel
                  </button>
                </div>
              ) : (
                <form onSubmit={handleLogin} className="flex flex-col gap-3.5">
                  <div className="rounded-lg bg-surface-container-low p-3 text-sm text-on-surface">
                    <strong>Demostración académica independiente</strong>
                    <p>Usa solo una cuenta de prueba. No ingreses tu contraseña institucional. Los pagos son simulados.</p>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-xs text-on-surface font-semibold" htmlFor="unsch-user">
                      Código / Usuario
                    </label>
                    <div className="relative flex items-center">
                      <span className="material-symbols-outlined absolute left-3 text-on-surface-variant text-[18px] pointer-events-none">
                        badge
                      </span>
                      <input
                        id="unsch-user"
                        type="text"
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        required
                        autoComplete="username"
                        className="w-full h-10 pl-9 pr-3 rounded-lg bg-surface-container-low border border-surface-border text-on-surface text-sm focus:outline-none focus:bg-white focus:ring-2 focus:ring-primary-container"
                      />
                    </div>
                  </div>

                  <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between">
                      <label className="text-xs text-on-surface font-semibold" htmlFor="unsch-pass">
                        Contraseña
                      </label>
                    </div>
                    <div className="relative flex items-center">
                      <span className="material-symbols-outlined absolute left-3 text-on-surface-variant text-[18px] pointer-events-none">
                        lock
                      </span>
                      <input
                        id="unsch-pass"
                        type={showPass ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                        autoComplete="current-password"
                        placeholder="••••••••"
                        className="w-full h-10 pl-9 pr-9 rounded-lg bg-surface-container-low border border-surface-border text-on-surface text-sm focus:outline-none focus:bg-white focus:ring-2 focus:ring-primary-container"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPass((p) => !p)}
                        aria-label="Mostrar u ocultar contraseña"
                        className="absolute right-2.5 text-on-surface-variant hover:text-on-surface"
                      >
                        <span className="material-symbols-outlined text-[18px]">
                          {showPass ? 'visibility_off' : 'visibility'}
                        </span>
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full h-10 rounded-lg bg-primary-container hover:bg-granate-hover disabled:opacity-60 text-on-primary font-semibold text-sm shadow-sm transition-all flex items-center justify-center gap-1.5 mt-1"
                  >
                    <span>{submitting ? 'Ingresando...' : 'Ingresar al Sistema'}</span>
                    <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
                  </button>


                </form>
              )}
            </div>
          </div>

          {/* DERECHA (7 cols): Accesos + Turnos concisos */}
          <div className="lg:col-span-7 w-full flex flex-col gap-5">
            <div className="bg-gradient-to-r from-primary-container to-granate-deep text-on-primary rounded-xl p-5 shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div className="w-11 h-11 rounded-xl bg-secondary-container/20 flex items-center justify-center flex-shrink-0 text-secondary-fixed">
                  <span className="material-symbols-outlined text-[26px]">how_to_reg</span>
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-base font-bold">Matrícula en línea{period ? ` · ${period.codigo}` : ''}</span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] bg-secondary-container text-on-secondary-container font-bold">
                      {portalError ? 'Periodo no disponible' : portal ? periodStatus : 'Consultando periodo…'}
                    </span>
                  </div>
                  <span className="text-xs text-white/80">
                    Selección de cursos, horario y constancia de demostración.
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  user
                    ? navigate(user.rol === 'ADMIN' ? '/admin' : '/matricula')
                    : setInfoMsg('Inicia sesión a la izquierda para continuar con tu matrícula.')
                }
                className="px-4 py-2 rounded-lg bg-secondary-container hover:bg-gold-light text-on-secondary-container font-bold text-xs whitespace-nowrap transition-colors flex items-center gap-1 self-start sm:self-auto"
              >
                <span>Ir a Matrícula</span>
                <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {QUICK_MODULES.map((svc) => (
                <button
                  key={svc.name}
                  type="button"
                  onClick={() => {
                    if (svc.route) {
                      if (user) {
                        navigate(svc.route);
                      } else {
                        setInfoMsg(`Inicia sesión para ingresar a ${svc.name}.`);
                      }
                    } else {
                      setInfoMsg(`El módulo "${svc.name}" es informativo en este prototipo.`);
                    }
                  }}
                  className={`group bg-surface-container-lowest hover:bg-surface-bright rounded-xl p-4 flex items-center gap-3 border text-left transition-all ${
                    svc.featured
                      ? 'border-secondary-container shadow-sm ring-1 ring-secondary-container/40'
                      : 'border-surface-border hover:border-primary/40 shadow-sm'
                  }`}
                >
                  <div
                    className={`w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0 ${
                      svc.featured
                        ? 'bg-secondary-container/25 text-secondary'
                        : 'bg-primary/5 text-primary group-hover:bg-primary/10'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[22px]">{svc.icon}</span>
                  </div>
                  <span
                    className={`text-sm font-semibold ${
                      svc.featured ? 'text-primary font-bold' : 'text-on-surface group-hover:text-primary'
                    }`}
                  >
                    {svc.name}
                  </span>
                </button>
              ))}
            </div>

            <div
              id="cronograma"
              className="bg-surface-container-lowest rounded-xl p-5 border border-surface-border shadow-sm"
            >
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-bold text-text-main flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[18px] text-primary">calendar_month</span>
                  Turnos de matrícula{period ? ` · ${period.codigo}` : ''}
                </h2>
                <span className="text-[11px] font-semibold text-text-muted">Hora de Lima</span>
              </div>
              {portal?.turnos.length ? (
                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {portal.turnos.map((turn) => (
                    <li key={turn.id} className="rounded-lg border border-surface-border bg-surface-container-low p-3">
                      <h3 className="text-sm font-bold text-text-main">
                        {turn.cohorte === 'INGRESANTE' ? 'Ingresantes' : 'Regulares'} · {conditions[turn.condicionAcademica]}
                      </h3>
                      <p className="mt-1 text-xs text-text-muted">
                        Inicio <time dateTime={turn.inicioIso}>{limaDateTime.format(new Date(turn.inicioIso))}</time>
                      </p>
                      <p className="text-xs text-text-muted">
                        Cierre <time dateTime={turn.cierreIso}>{limaDateTime.format(new Date(turn.cierreIso))}</time>
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-text-muted" role="status">
                  {portalError ? 'No se pudo consultar el cronograma.' : portal ? 'Todavía no hay turnos publicados.' : 'Cargando cronograma…'}
                </p>
              )}
            </div>

            <div
              id="ayuda-oti"
              className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-xl bg-surface-container-low border border-surface-border text-xs text-text-muted"
            >
              <span className="flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[16px] text-primary">support_agent</span>
                Soporte OTI: <strong className="text-primary">oti@unsch.edu.pe</strong>
              </span>
              <span className="text-[11px]">Prototipo académico con datos sintéticos</span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
