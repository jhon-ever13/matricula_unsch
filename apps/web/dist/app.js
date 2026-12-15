// Sistema de Matrícula UNSCH — Portal Institucional & Flujo Completo
const TOKEN_KEY = 'unsch_auth_token';

const state = {
  route: window.location.pathname || '/',
  token: localStorage.getItem(TOKEN_KEY),
  user: null,
  profile: null,
  payment: null,
  startingPayment: false,
  receipt: null,
  portal: null,
  portalError: false,
  courses: [],
  offerReason: null,
  draftVersion: null,
  alternatives: null,
  selectedIds: [],
  search: '',
  cicloFilter: 'ALL',
  activeTab: 'pregrado',
  serviceSearch: '',
  showPass: false,
  loginIdentifier: '',
  loginPassword: '',
  adminOverview: null,
  admFacultadId: 1,
  admEscuelaId: 1,
  admPlanId: null,
  admSerieFilter: null,
  admCourseSearch: '',
  admCourseParity: 'TODOS',
  admSecSelectedCursoId: null,
  admActiveTab: 'secciones',
  admTurns: {
    periodId: null, cohort: 'REGULAR', condition: 'REGULAR',
    periods: [], windows: null, request: 0, loadError: '',
    saving: false, draft: null, notice: null,
  },
  showFacultiesGrid: false,
  flashError: null,
  flashSuccess: null,
  infoNotice: null,
  showModal: false,
  idempotencyKey: crypto.randomUUID(),
};

function navigate(path) {
  window.history.pushState({}, '', path);
  state.route = path;
  state.flashError = null;
  state.flashSuccess = null;
  state.infoNotice = null;
  void loadRouteData().then(render);
}

window.addEventListener('popstate', () => {
  state.route = window.location.pathname || '/';
  void loadRouteData().then(render);
});

async function api(path, options = {}) {
  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  if (state.token) headers.set('Authorization', `Bearer ${state.token}`);
  const res = await fetch(path, { ...options, headers });
  if (res.ok && res.headers.get('Content-Type') === 'application/pdf') return res;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.message || 'Error en la solicitud.'), { status: res.status, code: data.code, details: data.details });
  return data;
}

let loadingIzipay = null;
function loadIzipaySdk() {
  if (window.Izipay) return Promise.resolve(window.Izipay);
  loadingIzipay ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://sandbox-checkout.izipay.pe/payments/v1/js/index.js';
    const fail = () => {
      script.remove();
      reject(new Error('No se pudo cargar el formulario de Izipay.'));
    };
    script.onerror = fail;
    script.onload = () => window.Izipay ? resolve(window.Izipay) : fail();
    document.head.append(script);
  }).catch((error) => {
    loadingIzipay = null;
    throw error;
  });
  return loadingIzipay;
}

async function openIzipayCheckout() {
  state.startingPayment = true;
  state.flashSuccess = null;
  state.flashError = null;
  render();
  try {
    const Izipay = await loadIzipaySdk();
    const { checkout } = await api('/api/payments/izipay/checkout', { method: 'POST', body: JSON.stringify({ montoEsperado: state.payment.monto }) });
    const form = new Izipay({ config: checkout.config });
    await form.LoadForm({
      authorization: checkout.authorization,
      keyRSA: checkout.keyRSA,
      callbackResponse: async (result) => {
        try {
          if (typeof result?.payloadHttp === 'string' && typeof result?.signature === 'string') {
            await api('/api/payments/izipay/result', {
              method: 'POST',
              body: JSON.stringify({ payloadHttp: result.payloadHttp, signature: result.signature }),
            });
          }
        } catch {
          state.flashSuccess = 'Consulta el estado mientras Izipay confirma la operación.';
        } finally {
          await loadSession();
          if (state.route === '/pagos') render();
        }
      },
    });
  } catch (error) {
    state.flashError = error instanceof Error ? error.message : 'No se pudo abrir el formulario de Izipay.';
  } finally {
    await loadSession();
    state.startingPayment = false;
    if (state.route === '/pagos') render();
  }
}

async function loadAdminWindows() {
  const turns = state.admTurns;
  const request = ++turns.request;
  turns.periodId ??= state.adminOverview.periodo.id;
  turns.windows = null;
  turns.loadError = '';
  try {
    const [periods, result] = await Promise.all([
      api('/api/admin/periods'),
      api(`/api/admin/windows?periodoId=${turns.periodId}`),
    ]);
    if (request !== turns.request) return;
    turns.periods = periods.periods;
    turns.windows = result.windows;
  } catch (error) {
    if (request === turns.request) turns.loadError = error.message;
  }
}

function toLimaIso(local) {
  const [time = '', fraction] = local.split('.');
  const withSeconds = time.length === 16 ? `${time}:00` : time;
  return `${withSeconds}${fraction ? `.${fraction.padEnd(3, '0')}` : ''}-05:00`;
}

function parseMinutes(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function evaluateLocalSelection(sections) {
  const approved = new Set(state.profile?.aprobadosCursoIds || []);
  const issues = [];
  const paymentStatus = state.payment?.estado || 'PENDIENTE';
  if (paymentStatus !== 'APROBADO') {
    issues.push(`El requisito de pago está en estado ${paymentStatus}. Debe estar APROBADO.`);
  }
  if (sections.length === 0) issues.push('Selecciona al menos una sección para confirmar.');

  const creditsByCourse = new Map();
  const electives = new Set();
  for (const s of sections) {
    if (!creditsByCourse.has(s.cursoId)) creditsByCourse.set(s.cursoId, s.creditos);
    if (s.tipoCurso === 'ELECTIVO') electives.add(s.cursoId);
    if (approved.has(s.cursoId)) issues.push(`${s.cursoCodigo} ya figura como aprobado en tu Kardex.`);
    if (s.vacantesDisponibles <= 0) issues.push(`Sección ${s.cursoCodigo} ${s.codigoSeccion} sin vacantes.`);
    const requirement = s.requisitoCreditos;
    if (requirement?.aprobados != null && requirement.aprobados < requirement.minimo) {
      issues.push(`${s.cursoCodigo} requiere ${requirement.minimo} créditos aprobados. Tienes ${requirement.aprobados}.`);
    }
    if (s.requisitos.some((r) => r.cumplido === false)) {
      issues.push(`Prerrequisito pendiente para ${s.cursoCodigo}.`);
    }
  }
  const maxElectives = state.profile?.maxElectivosPorPeriodo;
  if (maxElectives != null && electives.size > maxElectives) {
    issues.push(maxElectives === 1
      ? 'Tu plan permite elegir un electivo por periodo.'
      : `Tu plan permite elegir hasta ${maxElectives} electivos por periodo.`);
  }
  const totalCredits = Array.from(creditsByCourse.values()).reduce((a, b) => a + b, 0);
  const maxCredits = state.profile?.creditosMaximos || 22;
  if (totalCredits > maxCredits) issues.push(`Excedes el límite de ${maxCredits} créditos.`);

  for (let i = 0; i < sections.length; i++) {
    for (let j = i + 1; j < sections.length; j++) {
      const a = sections[i];
      const b = sections[j];
      if (a.cursoId === b.cursoId) {
        issues.push(`Curso duplicado: ${a.cursoCodigo}`);
      }
    }
  }
  return { eligible: issues.length === 0, totalCredits, maxCredits, paymentStatus, issues, approved };
}

async function loadSession() {
  if (!state.token) {
    state.user = null;
    state.profile = null;
    state.payment = null;
    state.receipt = null;
    return;
  }
  try {
    const me = await api('/api/auth/me');
    state.user = me.user;
    state.profile = me.profile;
    state.payment = me.payment;
    state.receipt = me.receipt;
  } catch (error) {
    if (error.status === 401) {
      state.token = null;
      state.user = null;
      state.profile = null;
      state.payment = null;
      state.receipt = null;
      localStorage.removeItem(TOKEN_KEY);
    }
  }
}

async function loadRouteData() {
  await loadSession();
  if (!state.user && state.route !== '/') {
    state.route = '/';
    window.history.replaceState({}, '', '/');
  }
  if (state.route === '/') {
    try {
      const res = await api('/api/public/portal');
      state.portal = res.data;
      state.portalError = false;
    } catch {
      state.portal = null;
      state.portalError = true;
    }
  }
  if (state.route === '/matricula' && state.user?.rol === 'ESTUDIANTE') {
    const res = await api('/api/offerings');
    state.courses = res.data.courses;
    state.offerReason = res.data.turnReason;
    if (state.profile) {
      state.profile.creditosMaximos = res.data.creditosMaximos;
      state.profile.creditosAprobados = res.data.creditosAprobados;
      state.profile.maxElectivosPorPeriodo = res.data.maxElectivosPorPeriodo;
    }
    try {
      const { draft } = await api('/api/enrollments/draft');
      state.selectedIds = draft.validSeccionIds;
      state.draftVersion = draft.version;
      if (draft.unavailableSeccionIds.length) {
        state.infoNotice = `${draft.unavailableSeccionIds.length} secciones del borrador cambiaron o se agotaron.`;
      }
    } catch {
      state.draftVersion = null;
      state.infoNotice = 'No se pudo recuperar el borrador.';
    }
  }
  if (state.route === '/admin' && state.user?.rol === 'ADMIN') {
    const params = new URLSearchParams();
    if (state.admFacultadId) params.set('facultadId', String(state.admFacultadId));
    if (state.admEscuelaId) params.set('escuelaId', String(state.admEscuelaId));
    if (state.admPlanId) params.set('planId', String(state.admPlanId));
    if (state.admSerieFilter) params.set('serie', String(state.admSerieFilter));
    const qs = params.toString();
    const res = await api(`/api/admin/overview${qs ? `?${qs}` : ''}`);
    state.adminOverview = res.data;
    if (res.data.filtros?.facultadId) state.admFacultadId = res.data.filtros.facultadId;
    if (res.data.filtros?.escuelaId) state.admEscuelaId = res.data.filtros.escuelaId;
    if (res.data.filtros?.planId) state.admPlanId = res.data.filtros.planId;
    const sectionCourses = res.data.cursos.filter((course) => course.ubicacionConfirmada);
    if (!sectionCourses.some((course) => course.id === state.admSecSelectedCursoId)) {
      state.admSecSelectedCursoId = sectionCourses[0]?.id ?? null;
    }
    if (state.admActiveTab === 'turnos' && !state.admTurns.saving) await loadAdminWindows();
  }
}

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function logoHtml(cls = 'h-10 w-10 object-contain') {
  return `<img src="/logo-unsch.png" alt="Escudo Oficial UNSCH" class="${cls}" />`;
}

function getInitials(name) {
  return String(name || 'US')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');
}

function qrSealSvg(code) {
  return `<svg width="74" height="74" viewBox="0 0 74 74" class="border border-surface-border rounded-lg p-1 bg-white" aria-label="Sello QR ${esc(code)}">
    <rect x="4" y="4" width="20" height="20" fill="none" stroke="#490009" stroke-width="4"/>
    <rect x="10" y="10" width="8" height="8" fill="#490009"/>
    <rect x="50" y="4" width="20" height="20" fill="none" stroke="#490009" stroke-width="4"/>
    <rect x="56" y="10" width="8" height="8" fill="#490009"/>
    <rect x="4" y="50" width="20" height="20" fill="none" stroke="#490009" stroke-width="4"/>
    <rect x="10" y="56" width="8" height="8" fill="#490009"/>
    <path d="M30 8h6v6h-6zM38 14h6v6h-6zM30 24h12v6H30zM8 32h10v6H8zM24 34h8v8h-8zM38 34h12v6H38zM54 32h14v8H54zM32 48h8v8h-8zM46 46h10v10H46zM60 50h10v18H60zM32 62h18v8H32z" fill="#6B1119"/>
  </svg>`;
}

function renderHeader() {
  const nav = state.user
    ? state.user.rol === 'ADMIN'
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

  return `
  <header class="site-header fixed top-0 left-0 right-0 z-50 bg-surface/95 backdrop-blur-xl shadow-[0_1px_10px_rgba(0,0,0,0.06)] border-b border-surface-border">
    <div class="h-20 max-w-7xl mx-auto px-4 lg:px-8 flex items-center justify-between gap-4">
      <a href="/" data-nav="/" class="flex items-center gap-3 min-w-0">
        ${logoHtml('h-11 w-11 object-contain flex-shrink-0 drop-shadow-sm')}
        <div class="flex flex-col min-w-0">
          <span class="text-sm text-primary font-extrabold tracking-tight truncate">
            UNIVERSIDAD NACIONAL DE SAN CRISTÓBAL DE HUAMANGA
          </span>
          <span class="text-[11px] text-on-surface-variant flex items-center gap-1.5">
            <span class="inline-block w-2 h-2 rounded-full bg-unsch-success animate-pulse"></span>
            Portal académico de demostración
          </span>
        </div>
      </a>

      <nav class="hidden lg:flex items-center gap-1.5">
        ${nav
          .map((item) => {
            const active = state.route === item.path;
            const baseCls = active
              ? 'px-3.5 py-2 rounded-lg bg-primary-container text-white font-semibold text-sm flex items-center gap-1.5 shadow-sm'
              : 'px-3.5 py-2 rounded-lg text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface font-medium text-sm flex items-center gap-1.5 transition-colors';
            return item.path.includes('#')
              ? `<a href="${item.path}" class="${baseCls}"><span class="material-symbols-outlined text-[18px]">${item.icon}</span><span>${item.label}</span></a>`
              : `<a href="${item.path}" data-nav="${item.path}" class="${baseCls}"><span class="material-symbols-outlined text-[18px]">${item.icon}</span><span>${item.label}</span></a>`;
          })
          .join('')}
      </nav>

      <div class="flex items-center gap-3">
        ${
          state.user
            ? `<div class="hidden sm:flex flex-col text-right">
                <span class="text-xs font-bold text-on-surface">${esc(state.user.nombreCompleto)}</span>
                <span class="text-[11px] text-text-muted">${state.user.rol === 'ADMIN' ? 'Administrador OTI' : `Código ${esc(state.user.username)}`}</span>
              </div>
              <div class="w-9 h-9 rounded-full bg-primary-container text-secondary-fixed font-bold text-xs flex items-center justify-center shadow-sm">
                ${getInitials(state.user.nombreCompleto)}
              </div>
              <button id="logoutBtn" type="button" class="px-3 py-1.5 rounded-lg bg-surface-container-high hover:bg-primary hover:text-white text-xs font-bold transition-colors flex items-center gap-1">
                <span class="material-symbols-outlined text-[16px]">logout</span>
                <span class="hidden sm:inline">Salir</span>
              </button>`
            : `<div class="hidden sm:flex flex-col text-right">
                <span class="text-xs font-semibold text-on-surface">Atención y Soporte</span>
                <span class="text-[11px] text-text-muted">soporte@unsch.edu.pe</span>
              </div>
              <div class="w-9 h-9 rounded-full bg-primary text-white flex items-center justify-center shadow-sm">
                <span class="material-symbols-outlined text-[18px]">person</span>
              </div>`
        }
      </div>
    </div>
  </header>`;
}

function renderStepper() {
  if (!state.user || state.user.rol !== 'ESTUDIANTE') return '';
  const payOk = state.payment?.estado === 'APROBADO';
  const hasMat = Boolean(state.receipt);
  const steps = [
    { path: '/estudiante', label: '1. Ficha Académica', icon: 'person', done: true },
    { path: '/matricula', label: '2. Selección y Horario', icon: 'calendar_view_week', done: hasMat },
    { path: '/pagos', label: '3. Pago Matrícula', icon: 'payments', done: payOk },
    { path: '/constancia', label: '4. Constancia de matrícula', icon: 'verified', done: hasMat },
  ];
  return `
  <div class="no-print bg-surface-container-lowest border-b border-surface-border">
    <div class="max-w-7xl mx-auto px-4 lg:px-8 py-3 flex flex-wrap items-center justify-between gap-2">
      ${steps
        .map((st) => {
          const cur = state.route === st.path;
          return `<button type="button" data-nav="${st.path}" class="flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
            cur
              ? 'bg-primary-container text-white shadow-sm'
              : st.done
                ? 'bg-unsch-success-bg text-state-success hover:opacity-90'
                : 'bg-surface-container-low text-text-muted hover:bg-surface-container-high'
          }">
            <span class="material-symbols-outlined text-[16px]">${st.done && !cur ? 'check_circle' : st.icon}</span>
            <span>${st.label}</span>
          </button>`;
        })
        .join('<span class="hidden md:inline text-text-muted">›</span>')}
    </div>
  </div>`;
}

function renderScheduleGrid(sections) {
  const days = ['LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES', 'SABADO'];
  const labels = { LUNES: 'Lunes', MARTES: 'Martes', MIERCOLES: 'Miércoles', JUEVES: 'Jueves', VIERNES: 'Viernes', SABADO: 'Sábado' };
  const hours = Array.from({ length: 14 }, (_, i) => 7 + i);
  const startMin = 7 * 60;
  const rowH = 40;

  return `
  <div class="card-elevated p-5">
    <div class="flex flex-wrap items-center justify-between gap-2 mb-4">
      <div>
        <h3 class="text-base font-bold text-text-main">Grilla Semanal de Horarios</h3>
        <p class="text-xs text-text-muted">Vista consolidada Lunes a Sábado • Tipología de clases UNSCH</p>
      </div>
      <div class="flex flex-wrap gap-2 text-[11px] font-bold">
        <span class="px-2.5 py-1 rounded bg-unsch-granate text-white">Teoría</span>
        <span class="px-2.5 py-1 rounded bg-unsch-lab-bg text-unsch-lab-dark border border-unsch-lab">Práctica / Lab</span>
        <span class="px-2.5 py-1 rounded bg-unsch-taller-bg text-unsch-taller border border-unsch-taller">Seminario / Taller</span>
      </div>
    </div>
    <div class="schedule-grid-wrap">
      <div class="schedule-grid border-b border-surface-border pb-2 mb-1">
        <div class="text-[11px] font-semibold text-text-muted text-center">Hora</div>
        ${days.map((d) => `<div class="text-xs font-bold text-text-main text-center">${labels[d]}</div>`).join('')}
      </div>
      <div class="schedule-grid">
        <div>${hours.map((h) => `<div class="schedule-hour-cell tabular-nums">${String(h).padStart(2, '0')}:00</div>`).join('')}</div>
        ${days
          .map((d) => {
            const blocks = [];
            for (const s of sections) {
              for (const h of s.horarios) {
                if (h.diaSemana === d) blocks.push({ s, h });
              }
            }
            return `<div class="schedule-day-col">
              ${hours.map(() => `<div style="height:40px;border-top:1px solid rgba(226,232,240,0.45);"></div>`).join('')}
              ${blocks
                .map(({ s, h }) => {
                  const top = ((parseMinutes(h.horaInicio) - startMin) / 60) * rowH;
                  const height = Math.max(((parseMinutes(h.horaFin) - parseMinutes(h.horaInicio)) / 60) * rowH - 2, 26);
                  const cls = `block-${h.tipoSesion}`;
                  return `<div class="schedule-block ${cls}" style="top:${top}px;height:${height}px;">
                    <div class="font-bold truncate tabular-nums">${esc(s.cursoCodigo)} (${esc(s.codigoSeccion)})</div>
                    <div class="text-[10px] opacity-90 truncate tabular-nums">${h.horaInicio}–${h.horaFin} • ${esc(h.aulaDetalle || '')}</div>
                  </div>`;
                })
                .join('')}
            </div>`;
          })
          .join('')}
      </div>
    </div>
  </div>`;
}

function renderPortal() {
  const { portal, portalError } = state;
  const period = portal?.periodo;
  const periodStatus = period?.estado === 'ACTIVO' ? 'Periodo activo' : period?.estado === 'CERRADO' ? 'Periodo cerrado'
    : period ? 'Periodo en preparación' : 'Sin periodo publicado';
  const conditions = { REGULAR: 'Regular', TERCIO_SUPERIOR: 'Tercio superior', OBSERVADO: 'Observado' };
  const limaDateTime = new Intl.DateTimeFormat('es-PE', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Lima', hourCycle: 'h23',
  });
  const quickModules = [
    { name: 'Matrícula', icon: 'assignment_turned_in', route: '/matricula', featured: true },
    { name: 'Mi Ficha', icon: 'badge', route: '/estudiante' },
    { name: 'Pagos', icon: 'payments', route: '/pagos' },
    { name: 'Constancia', icon: 'verified', route: '/constancia' },
    { name: 'Panel OTI', icon: 'admin_panel_settings', route: '/admin' },
    { name: 'Aula Virtual', icon: 'laptop_chromebook' },
  ];

  return `
  <!-- Hero Compacto -->
  <section class="relative w-full bg-gradient-to-r from-granate-deep via-primary-container to-primary overflow-hidden">
    <img src="/logo-unsch.png" alt="" class="hidden lg:block absolute right-10 -bottom-10 w-52 h-52 object-contain opacity-10 pointer-events-none select-none" />
    <div class="relative max-w-7xl mx-auto px-4 lg:px-8 py-6 lg:py-8 text-white flex flex-col md:flex-row md:items-center justify-between gap-4">
      <div class="flex flex-col gap-1.5">
        <div class="inline-flex items-center gap-2 self-start px-3 py-0.5 rounded-full bg-white/10 border border-white/15 text-xs font-semibold text-secondary-fixed">
          <span class="w-2 h-2 rounded-full bg-secondary-container animate-pulse"></span>
          <span>${period ? esc(`Semestre ${period.codigo} · ${period.fase}`) : 'Demostración académica'}</span>
        </div>
        <h1 class="text-2xl lg:text-3xl font-bold tracking-tight m-0">
          Portal de Matrícula y Servicios Académicos
        </h1>
      </div>

      ${period?.estado === 'ACTIVO' ? `<div class="inline-flex items-center gap-3 px-4 py-2.5 rounded-xl bg-white/10 backdrop-blur-sm border border-white/15 self-start md:self-center">
        <span class="material-symbols-outlined text-secondary-fixed text-[24px]">verified</span>
        <div class="flex flex-col leading-tight">
          <span class="text-xs font-bold text-white">Oferta académica</span>
          <span class="text-[11px] text-white/80 tabular-nums">${portal.estadisticas.totalSecciones} secciones · ${portal.estadisticas.vacantesDisponibles} cupos</span>
        </div>
      </div>` : ''}
    </div>
  </section>

  <!-- Contenido Principal Limpio -->
  <section id="servicios" class="max-w-7xl mx-auto px-4 lg:px-8 py-8 w-full">
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <!-- IZQUIERDA (5 cols): Acceso Institucional -->
      <div class="lg:col-span-5 w-full">
        <div class="card-elevated p-6 shadow-lg relative overflow-hidden">
          <div class="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-primary via-secondary to-primary"></div>

          <div class="flex items-center gap-3.5 mb-5">
            <div class="w-14 h-14 p-1.5 rounded-full bg-surface-container-low border border-surface-border flex items-center justify-center flex-shrink-0">
              ${logoHtml('w-full h-full object-contain')}
            </div>
            <div>
              <span class="text-[11px] text-text-muted uppercase tracking-wider font-bold">UNSCH • 1677</span>
              <h2 class="text-lg text-primary font-bold m-0">Acceso Institucional</h2>
            </div>
          </div>

          ${state.flashError ? `<div role="alert" class="mb-4 p-3 rounded-lg bg-unsch-alert-bg border border-unsch-alert text-state-danger text-xs font-semibold">${esc(state.flashError)}</div>` : ''}
          ${state.infoNotice ? `<div class="mb-4 p-3 rounded-lg bg-unsch-amber-bg border border-unsch-amber text-state-warning text-xs font-medium">${esc(state.infoNotice)}</div>` : ''}

          ${
            state.user
              ? `<div class="flex flex-col gap-3 p-4 rounded-xl bg-unsch-success-bg border border-unsch-success text-center">
                  <p class="text-sm font-bold text-state-success m-0">${esc(state.user.nombreCompleto)}</p>
                  <button type="button" data-nav="${state.user.rol === 'ADMIN' ? '/admin' : '/estudiante'}" class="w-full h-10 rounded-lg bg-primary-container hover:bg-granate-hover text-white font-semibold text-sm transition-colors">
                    Ir a mi Panel
                  </button>
                </div>`
              : `<form id="loginForm" class="flex flex-col gap-3.5">
                  <div class="flex flex-col gap-1">
                    <label class="text-xs text-on-surface font-semibold" for="unsch-user">Código / Usuario</label>
                    <div class="relative flex items-center">
                      <span class="material-symbols-outlined absolute left-3 text-on-surface-variant text-[18px] pointer-events-none">badge</span>
                      <input id="unsch-user" type="text" value="${esc(state.loginIdentifier)}" required autocomplete="username" class="w-full h-10 pl-9 pr-3 rounded-lg bg-surface-container-low border border-surface-border text-on-surface text-sm focus:outline-none focus:bg-white focus:ring-2 focus:ring-primary-container" />
                    </div>
                  </div>

                  <div class="flex flex-col gap-1">
                    <div class="flex items-center justify-between">
                      <label class="text-xs text-on-surface font-semibold" for="unsch-pass">Contraseña</label>
                    </div>
                    <div class="relative flex items-center">
                      <span class="material-symbols-outlined absolute left-3 text-on-surface-variant text-[18px] pointer-events-none">lock</span>
                      <input id="unsch-pass" type="${state.showPass ? 'text' : 'password'}" value="${esc(state.loginPassword)}" required autocomplete="current-password" placeholder="••••••••" class="w-full h-10 pl-9 pr-9 rounded-lg bg-surface-container-low border border-surface-border text-on-surface text-sm focus:outline-none focus:bg-white focus:ring-2 focus:ring-primary-container" />
                      <button id="togglePassBtn" type="button" aria-label="Mostrar u ocultar contraseña" class="absolute right-2.5 text-on-surface-variant hover:text-on-surface">
                        <span class="material-symbols-outlined text-[18px]">${state.showPass ? 'visibility_off' : 'visibility'}</span>
                      </button>
                    </div>
                  </div>

                  <button type="submit" class="w-full h-10 rounded-lg bg-primary-container hover:bg-granate-hover text-white font-semibold text-sm shadow-sm transition-all flex items-center justify-center gap-1.5 mt-1">
                    <span>Ingresar al Sistema</span>
                    <span class="material-symbols-outlined text-[18px]">arrow_forward</span>
                  </button>

                  <p class="text-xs text-text-muted">Demostración académica. Usa una cuenta de prueba.</p>
                </form>`
          }
        </div>
      </div>

      <!-- DERECHA (7 cols): Accesos + Turnos concisos -->
      <div class="lg:col-span-7 w-full flex flex-col gap-5">
        <!-- Banner CTA Matrícula -->
        <div class="bg-gradient-to-r from-primary-container to-granate-deep text-white rounded-xl p-5 shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div class="flex items-center gap-3.5">
            <div class="w-11 h-11 rounded-xl bg-secondary-container/20 flex items-center justify-center flex-shrink-0 text-secondary-fixed">
              <span class="material-symbols-outlined text-[26px]">how_to_reg</span>
            </div>
            <div>
              <div class="flex items-center gap-2">
                <span class="text-base font-bold">Matrícula en línea${period ? ` · ${esc(period.codigo)}` : ''}</span>
                <span class="px-2 py-0.5 rounded-full text-[10px] bg-secondary-container text-on-secondary-container font-bold">
                  ${portalError ? 'Periodo no disponible' : portal ? periodStatus : 'Consultando periodo…'}
                </span>
              </div>
              <span class="text-xs text-white/80">Selección de cursos, horario y constancia de demostración.</span>
            </div>
          </div>
          <button type="button" data-nav="${state.user ? (state.user.rol === 'ADMIN' ? '/admin' : '/matricula') : '/'}" class="px-4 py-2 rounded-lg bg-secondary-container hover:bg-gold-light text-on-secondary-container font-bold text-xs whitespace-nowrap transition-colors flex items-center gap-1 self-start sm:self-auto">
            <span>Ir a Matrícula</span>
            <span class="material-symbols-outlined text-[16px]">arrow_forward</span>
          </button>
        </div>

        <!-- 6 Accesos Directos -->
        <div class="grid grid-cols-2 sm:grid-cols-3 gap-3">
          ${quickModules
            .map(
              (s) => `<button type="button" ${s.route ? `data-nav="${s.route}"` : `data-service-info="${esc(s.name)}"`} class="group bg-white hover:bg-surface-bright rounded-xl p-4 flex items-center gap-3 border ${
                s.featured
                  ? 'border-secondary-container shadow-sm ring-1 ring-secondary-container/40'
                  : 'border-surface-border hover:border-primary/40 shadow-sm'
              } transition-all text-left">
                <div class="w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0 ${
                  s.featured ? 'bg-secondary-container/25 text-secondary' : 'bg-primary/5 text-primary group-hover:bg-primary/10'
                }">
                  <span class="material-symbols-outlined text-[22px]">${s.icon}</span>
                </div>
                <span class="text-sm font-semibold ${s.featured ? 'text-primary font-bold' : 'text-on-surface group-hover:text-primary'}">${esc(s.name)}</span>
              </button>`,
            )
            .join('')}
        </div>

        <!-- Cronograma Compacto -->
        <div id="cronograma" class="card-elevated p-5">
          <div class="flex items-center justify-between mb-3">
            <h2 class="text-sm font-bold text-text-main m-0 flex items-center gap-1.5">
              <span class="material-symbols-outlined text-[18px] text-primary">calendar_month</span>
              Turnos de matrícula${period ? ` · ${esc(period.codigo)}` : ''}
            </h2>
            <span class="text-[11px] font-semibold text-text-muted">Hora de Lima</span>
          </div>
          ${portal?.turnos.length ? `<ul class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            ${portal.turnos.map((turn) => `<li class="rounded-lg border border-surface-border bg-surface-container-low p-3">
              <h3 class="text-sm font-bold text-text-main">
                ${turn.cohorte === 'INGRESANTE' ? 'Ingresantes' : 'Regulares'} · ${esc(conditions[turn.condicionAcademica])}
              </h3>
              <p class="mt-1 text-xs text-text-muted">
                Inicio <time datetime="${esc(turn.inicioIso)}">${esc(limaDateTime.format(new Date(turn.inicioIso)))}</time>
              </p>
              <p class="text-xs text-text-muted">
                Cierre <time datetime="${esc(turn.cierreIso)}">${esc(limaDateTime.format(new Date(turn.cierreIso)))}</time>
              </p>
            </li>`).join('')}
          </ul>` : `<p class="text-sm text-text-muted" role="status">${portalError ? 'No se pudo consultar el cronograma.'
            : portal ? 'Todavía no hay turnos publicados.' : 'Cargando cronograma…'}</p>`}
        </div>

        <!-- Pie discreto de soporte y prototipo -->
        <div id="ayuda-oti" class="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-xl bg-surface-container-low border border-surface-border text-xs text-text-muted">
          <span class="flex items-center gap-1.5">
            <span class="material-symbols-outlined text-[16px] text-primary">support_agent</span>
            Soporte OTI: <strong class="text-primary">oti@unsch.edu.pe</strong>
          </span>
          <span class="text-[11px]">Prototipo académico con datos sintéticos</span>
        </div>
      </div>
    </div>
  </section>`;
}

function renderStudentDashboard() {
  const p = state.profile;
  if (!p) return '<div class="max-w-5xl mx-auto p-8">Cargando ficha académica...</div>';
  const payOk = state.payment?.estado === 'APROBADO';

  return `
  ${renderStepper()}
  <div class="max-w-7xl mx-auto px-4 lg:px-8 py-6 flex flex-col gap-6">
    <div class="bg-granate-deep text-white rounded-xl p-6 shadow-md flex flex-col md:flex-row md:items-center justify-between gap-4 relative overflow-hidden">
      <div class="flex items-center gap-4 relative z-10">
        <div class="w-16 h-16 rounded-full bg-white/10 p-1.5 flex items-center justify-center border border-white/20 flex-shrink-0">
          ${logoHtml('w-full h-full object-contain')}
        </div>
        <div>
          <div class="flex flex-wrap items-center gap-2 mb-1.5">
            <span class="px-2.5 py-0.5 rounded-full text-xs font-bold bg-primary-container text-secondary-fixed">${esc(p.periodoCodigo || 'Sin periodo configurado')} · Plan ${esc(p.planCodigo)}</span>
            <span class="px-2.5 py-0.5 rounded-full text-xs font-bold ${
              p.condicionAcademica === 'TERCIO_SUPERIOR' ? 'bg-unsch-tercio text-white' : 'bg-white/15 text-white'
            }">${esc(p.condicionAcademica)} • Máx. ${p.creditosMaximos} créditos</span>
          </div>
          <h1 class="text-2xl font-bold m-0">${esc(p.nombreCompleto)}</h1>
          <p class="text-sm text-surface-container-high m-0 mt-1">${esc(p.escuela)} (${esc(p.escuelaCodigo)}) — ${esc(p.facultad)}</p>
        </div>
      </div>
      <div class="flex flex-wrap gap-2 relative z-10">
        <button type="button" data-nav="/matricula" class="px-4 py-2.5 rounded-lg bg-secondary-container hover:bg-gold-light text-on-secondary-container font-bold text-sm shadow-sm">
          ${state.receipt ? 'Ver Oferta y Horarios' : 'Ir a Matricularme'}
        </button>
        <button type="button" data-nav="/pagos" class="px-4 py-2.5 rounded-lg bg-white/15 hover:bg-white/25 text-white font-semibold text-sm">
          Estado de Pago
        </button>
      </div>
    </div>

    ${
      p.perfilCompleto === false
        ? `<div role="alert" data-testid="profile-incomplete-alert" class="p-4 rounded-xl bg-unsch-alert-bg border border-unsch-alert text-state-danger text-sm">
            <div class="font-bold mb-1 flex items-center gap-1.5">
              <span class="material-symbols-outlined text-[18px]">warning</span>
              Perfil académico incompleto — selecciones y confirmaciones nuevas bloqueadas
            </div>
            <ul class="m-0 pl-5 text-xs space-y-1">
              ${(p.perfilIncidencias || []).map((inc) => `<li>${esc(inc)}</li>`).join('')}
            </ul>
          </div>`
        : ''
    }

    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      <div class="card-elevated p-4 flex items-center gap-3">
        <div class="w-11 h-11 rounded-lg bg-primary/10 text-primary flex items-center justify-center"><span class="material-symbols-outlined">badge</span></div>
        <div><div class="text-[11px] font-bold text-text-muted uppercase">Código UNSCH / Ingreso</div><div class="text-xl font-bold tabular-nums">${esc(p.codigoEstudiante)}</div><div class="text-[11px] text-text-muted">Ingreso ${esc(p.periodoIngreso || 'por registrar')}</div></div>
      </div>
      <div class="card-elevated p-4 flex items-center gap-3">
        <div class="w-11 h-11 rounded-lg bg-secondary-container/25 text-secondary flex items-center justify-center"><span class="material-symbols-outlined">grade</span></div>
        <div><div class="text-[11px] font-bold text-text-muted uppercase">Promedio • Serie y Ciclo</div><div class="text-xl font-bold text-primary tabular-nums">${p.promedioPonderado.toFixed(2)}</div><div class="text-[11px] text-text-muted">${p.serieActual === null ? 'Progresión por registrar' : `Serie ${p.serieActual} · Ciclo ${p.cicloActual}`}</div>${p.creditosObligatorios != null ? `<div class="text-[11px] text-text-muted">${p.creditosObligatorios} créditos oblig.</div>` : ''}</div>
      </div>
      <div class="card-elevated p-4 flex items-center gap-3">
        <div class="w-11 h-11 rounded-lg ${payOk ? 'bg-unsch-success-bg text-state-success' : 'bg-unsch-amber-bg text-state-warning'} flex items-center justify-center"><span class="material-symbols-outlined">payments</span></div>
        <div><div class="text-[11px] font-bold text-text-muted uppercase">Requisito Pago</div><span class="px-2.5 py-0.5 rounded-full text-xs font-bold ${payOk ? 'bg-unsch-success-bg text-state-success' : 'bg-unsch-amber-bg text-state-warning'}">${esc(state.payment?.estado || 'PENDIENTE')}</span></div>
      </div>
      <div class="card-elevated p-4 flex items-center gap-3">
        <div class="w-11 h-11 rounded-lg bg-unsch-lab-bg text-unsch-lab-dark flex items-center justify-center"><span class="material-symbols-outlined">assignment_turned_in</span></div>
        <div><div class="text-[11px] font-bold text-text-muted uppercase">Matrícula ${esc(p.periodoCodigo)}</div><div>${
          state.receipt
            ? `<a href="/constancia" data-nav="/constancia" class="px-2.5 py-0.5 rounded-full text-xs font-bold bg-unsch-success-bg text-state-success hover:underline">CONFIRMADA (${state.receipt.totalCreditos} cr.)</a>`
            : '<span class="px-2.5 py-0.5 rounded-full text-xs font-bold bg-surface-container text-text-muted">SIN CONFIRMAR</span>'
        }</div></div>
      </div>
    </div>

    <div class="card-elevated p-6">
      <div class="flex items-center justify-between mb-4">
        <div>
          <h2 class="text-base font-bold text-text-main m-0">Historial de Cursos Aprobados (Kardex)</h2>
          <p class="text-xs text-text-muted m-0 mt-0.5">Base para la validación automática de prerrequisitos del plan ${esc(p.planCodigo)}.</p>
        </div>
        <span class="px-3 py-1 rounded-lg bg-surface-container-low text-xs font-bold tabular-nums">${p.aprobadosCursoIds.length} cursos · ${p.creditosAprobados} créditos aprobados</span>
      </div>
      <div class="overflow-x-auto">
        <table class="w-full text-left border-collapse text-sm">
          <thead>
            <tr class="bg-surface-container-low border-b border-surface-border text-xs text-text-muted uppercase">
              <th class="py-2.5 px-3">Código</th>
              <th class="py-2.5 px-3">Asignatura</th>
              <th class="py-2.5 px-3">Periodo</th>
              <th class="py-2.5 px-3 text-right">Nota Final</th>
            </tr>
          </thead>
          <tbody>
            ${p.aprobadosDetalle
              .map(
                (a) => `<tr class="border-b border-surface-border/60">
                  <td class="py-2.5 px-3 font-bold text-primary tabular-nums">${esc(a.codigo)}</td>
                  <td class="py-2.5 px-3">${esc(a.nombre)}</td>
                  <td class="py-2.5 px-3 text-text-muted tabular-nums">${esc(a.periodoCodigo)}</td>
                  <td class="py-2.5 px-3 text-right font-bold text-state-success tabular-nums">${a.nota.toFixed(1)}</td>
                </tr>`,
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  </div>`;
}

function enrollmentBill(pay, sections) {
  if (!pay) return { html: '', total: 0, mismatch: false };
  const items = (pay.tarifas || []).filter(f => !f.cursoId ||
    (sections ? sections.some(s => s.cursoId === f.cursoId) : f.enBorrador));
  const total = pay.tarifas ? items.reduce((sum, f) => sum + f.centimos, 0) / 100 : pay.monto;
  const approved = pay.estado === 'APROBADO';
  const mismatch = approved && pay.monto !== total;
  return { total, mismatch, html: `<section aria-label="Esquela de pago" class="card-elevated p-4 text-sm">
    <div class="flex flex-wrap justify-between items-center gap-2">
      <strong>Esquela de pago · ${esc(pay.periodoCodigo)}</strong>
      <strong class="text-primary text-lg tabular-nums" aria-live="polite">${approved ? 'Pagado' : 'Total a pagar'} S/ ${(approved ? pay.monto : total).toFixed(2)}</strong>
    </div>
    <div class="flex flex-wrap gap-x-5 gap-y-1 my-2">${items.map(f => `<span>${esc(f.concepto)} <b>S/ ${(f.centimos / 100).toFixed(2)}</b></span>`).join('')}</div>
    ${mismatch ? `<p role="alert">La selección suma S/ ${total.toFixed(2)}. Revisa los cursos o consulta a OTI antes de confirmar. No vuelvas a pagar.</p>` : ''}
    <p class="text-xs text-text-muted">TUPA UNSCH 2026 · Primera profesión. Carné S/ 17.70 solo con autorización. Sin cargo por índice bajo hasta verificar la tarifa.</p>
  </section>` };
}

function renderEnrollment() {
  const allSections = state.courses.flatMap((c) => c.secciones);
  const selectedSections = state.selectedIds.map((id) => allSections.find((s) => s.id === id)).filter(Boolean);
  const evalRes = evaluateLocalSelection(selectedSections);
  const bill = enrollmentBill(state.payment, selectedSections);
  const pct = Math.min(100, Math.round((evalRes.totalCredits / evalRes.maxCredits) * 100));

  const filtered = state.courses
    .filter((c) => {
      const q = state.search.trim().toLowerCase();
      const matchQ = !q || `${c.codigo} ${c.nombre}`.toLowerCase().includes(q);
      const matchC = state.cicloFilter === 'ALL' || String(c.serie) === state.cicloFilter;
      return matchQ && matchC;
    })
    .sort((a, b) => {
      const aHas = a.secciones.length > 0 ? 0 : 1;
      const bHas = b.secciones.length > 0 ? 0 : 1;
      if (aHas !== bHas) return aHas - bHas;
      if (a.serie !== b.serie) return a.serie - b.serie;
      if (a.ciclo !== b.ciclo) return a.ciclo - b.ciclo;
      return a.codigo.localeCompare(b.codigo);
    });

  return `
  ${renderStepper()}
  ${state.offerReason ? `<p role="status" class="max-w-7xl mx-auto px-4 pt-4 text-sm text-text-muted">${esc(state.offerReason)}</p>` : ''}
  ${state.alternatives ? `<div role="status" class="max-w-7xl mx-auto px-4 pt-4 text-sm">
    ${state.alternatives.length ? 'Secciones alternativas con cupo' : 'No hay secciones alternativas compatibles.'}
    ${state.alternatives.map((section) => `<button type="button" class="mx-2 underline" data-toggle-sec="${section.id}">Elegir sección ${esc(section.codigoSeccion)}</button>`).join('')}
  </div>` : ''}
  <div class="max-w-7xl mx-auto px-4 lg:px-8 py-6 flex flex-col gap-5">
    ${
      state.receipt
        ? `<div class="p-4 rounded-xl bg-unsch-success-bg border border-unsch-success flex flex-wrap justify-between items-center gap-3">
            <span class="text-sm text-state-success font-bold">Ya cuentas con matrícula confirmada (${esc(state.receipt.codigoVerificacion)}) — ${state.receipt.totalCreditos} créditos.</span>
            <button class="px-4 py-2 rounded-lg bg-state-success text-white text-xs font-bold" type="button" data-nav="/constancia">Ver constancia</button>
          </div>`
        : ''
    }

    ${state.receipt ? "" : bill.html}
    <div class="card-elevated p-4 sticky top-24 z-30 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
      <div class="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
        <div>
          <div class="flex justify-between text-xs font-bold mb-1">
            <span class="text-text-muted">Créditos Seleccionados</span>
            <span class="tabular-nums">${evalRes.totalCredits} / ${evalRes.maxCredits} cr.</span>
          </div>
          <div class="w-full h-2.5 rounded-full bg-surface-container-high overflow-hidden">
            <div class="h-full ${evalRes.totalCredits > evalRes.maxCredits ? 'bg-unsch-alert' : 'bg-primary-container'} transition-all" style="width:${pct}%"></div>
          </div>
        </div>
        <div class="flex items-center gap-2 text-xs">
          <span class="text-text-muted font-semibold">Pago:</span>
          <span class="px-2.5 py-1 rounded-lg font-bold ${evalRes.paymentStatus === 'APROBADO' ? 'bg-unsch-success-bg text-state-success' : 'bg-unsch-amber-bg text-state-warning'}">${evalRes.paymentStatus}</span>

        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        ${state.receipt ? '' : `<button type="button" id="downloadPdf" data-document="proforma" ${!selectedSections.length || state.offerReason ? 'disabled' : ''} class="px-4 py-2.5 rounded-lg bg-primary text-white text-sm font-bold disabled:opacity-45">Descargar proforma de matrícula (PDF)</button>`}
        <button id="saveDraftBtn" type="button" ${state.receipt || state.offerReason || state.draftVersion === null ? 'disabled' : ''} class="px-3.5 py-2.5 rounded-lg bg-surface-container-high hover:bg-surface-container-highest disabled:opacity-45 text-text-main text-xs font-bold flex items-center gap-1.5 transition-colors">
          <span class="material-symbols-outlined text-[16px]">bookmark_add</span>
          <span>Guardar borrador</span>
        </button>
        ${!state.receipt && evalRes.paymentStatus !== 'APROBADO' ? `<button id="goPay" type="button"
          ${!state.payment || state.offerReason || !selectedSections.length || state.draftVersion === null || evalRes.issues.length > 1 ? 'disabled' : ''}
          class="px-5 py-2.5 rounded-lg bg-primary-container text-white font-bold disabled:opacity-45">Ir a pagar S/ ${bill.total.toFixed(2)}</button>` :
        `<button id="openConfirmBtn" type="button" ${state.receipt || state.offerReason || selectedSections.length === 0 || bill.mismatch || !evalRes.eligible ? 'disabled' : ''} class="px-5 py-2.5 rounded-lg bg-primary-container hover:bg-granate-hover disabled:opacity-45 disabled:cursor-not-allowed text-white text-sm font-bold flex items-center justify-center gap-2 shadow-sm">
          <span>Confirmar Matrícula (${selectedSections.length})</span>
          <span class="material-symbols-outlined text-[18px]">task_alt</span>
        </button>`}
      </div>
    </div>

    ${state.flashSuccess ? `<div class="p-3 rounded-xl bg-unsch-success-bg border border-unsch-success text-state-success text-xs font-semibold">${esc(state.flashSuccess)}</div>` : ''}

    ${state.flashError ? `<div role="alert" class="p-3.5 rounded-xl bg-unsch-alert-bg border border-unsch-alert text-state-danger text-sm font-semibold">${esc(state.flashError)}</div>` : ''}
    ${selectedSections.length > 0 && evalRes.issues.length > 0 ? `<div role="alert" class="p-3.5 rounded-xl bg-unsch-alert-bg border border-unsch-alert text-state-danger text-xs space-y-1">${evalRes.issues.map((i) => `<div>• ${esc(i)}</div>`).join('')}</div>` : ''}

    <div class="card-elevated p-3.5 flex flex-col sm:flex-row justify-between items-center gap-3">
      <div class="relative w-full sm:w-80 flex items-center">
        <span class="material-symbols-outlined absolute left-3 text-text-muted text-[18px]">search</span>
        <input id="courseSearch" type="text" class="w-full h-10 pl-9 pr-3 rounded-lg bg-surface-container-low border border-surface-border text-sm focus:outline-none focus:ring-2 focus:ring-primary-container" placeholder="Buscar curso por código o nombre..." value="${esc(state.search)}" />
      </div>
      <div class="flex items-center gap-2">
        <label for="cicloFilter" class="text-xs font-semibold text-text-muted">Serie UNSCH:</label>
        <select id="cicloFilter" class="h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-sm font-medium">
          <option value="ALL">Todas las series</option>
          ${Array.from(new Set(state.courses.map((c) => c.serie)))
            .sort((a, b) => a - b)
            .map((s) => `<option value="${s}" ${state.cicloFilter === String(s) ? 'selected' : ''}>Serie ${s}</option>`)
            .join('')}
        </select>
      </div>
    </div>

    <div class="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      <div class="xl:col-span-6 flex flex-col gap-4">
        ${filtered
          .map((c) => {
            const blocked = !c.cumplePrerrequisitos;
            const approved = evalRes.approved.has(c.cursoId);
            const requirement = c.requisitoCreditos;
            return `<div class="card-elevated p-4 ${blocked ? 'border-unsch-amber bg-unsch-amber-bg/30' : ''}" data-testid="course-card-${esc(c.codigo)}">
              <div class="flex justify-between items-start gap-2 mb-2.5">
                <div>
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="px-2 py-0.5 rounded bg-primary text-white text-xs font-bold tabular-nums">${esc(c.codigo)}</span>
                    <span class="px-2 py-0.5 rounded bg-surface-container-low text-text-main text-[11px] font-bold tabular-nums">Serie ${c.serie} • ${esc(c.paridadSemestre)}</span>
                    <span class="text-xs font-semibold text-text-muted tabular-nums">Ciclo ${c.ciclo} • ${c.creditos} créditos • ${esc(c.tipo)}</span>
                  </div>
                  <h3 class="text-base font-bold text-text-main mt-1 mb-0">${esc(c.nombre)}</h3>
                </div>
                <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold ${blocked ? 'bg-unsch-alert-bg text-state-danger' : 'bg-unsch-success-bg text-state-success'}">
                  <span class="material-symbols-outlined text-[14px]">${blocked ? 'lock' : 'check_circle'}</span>
                  ${approved ? 'Ya aprobado' : blocked ? 'Prerrequisito pendiente' : 'Elegible'}
                </span>
              </div>

              ${
                c.requisitos.length > 0
                  ? `<div class="text-xs text-text-muted mb-2.5">Prerrequisitos: ${c.requisitos.map((r) => `<strong class="${r.cumplido ? 'text-state-success' : 'text-state-danger'}">${esc(r.codigo)} (${r.cumplido ? 'Aprobado' : 'Falta aprobar'})</strong>`).join(', ')}</div>`
                  : ''
              }

              ${requirement ? `<p class="text-xs font-semibold mb-2.5 ${
                requirement.aprobados != null && requirement.aprobados < requirement.minimo ? 'text-state-danger' : 'text-text-muted'
              }">Requiere ${requirement.minimo} créditos aprobados.${
                requirement.aprobados == null ? '' : ` Tienes ${requirement.aprobados}.`
              }</p>` : ''}

              <div class="flex flex-col gap-2">
                ${
                  c.secciones.length === 0
                    ? '<div class="text-xs text-text-muted italic">Sin secciones programadas para el periodo.</div>'
                    : c.secciones
                        .map((s) => {
                          const sel = state.selectedIds.includes(s.id);
                          const noVac = s.vacantesDisponibles <= 0;
                          const dis = Boolean(state.receipt) || (!sel && (approved || blocked || noVac));
                          const pctOcc = Math.round((s.vacantesOcupadas / s.capacidadMaxima) * 100);
                          return `<div class="rounded-lg p-3 border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                            sel ? 'border-primary-container bg-primary/5' : 'border-surface-border bg-surface-container-low/60'
                          }">
                            <div class="flex-1">
                              <div class="flex flex-wrap items-center gap-2">
                                <strong class="text-sm text-text-main">Sección ${esc(s.codigoSeccion)}</strong>
                                <span class="text-xs text-text-muted">${esc(s.docente)}</span>
                                <span class="px-2 py-0.5 rounded text-[11px] font-bold tabular-nums ${
                                  noVac ? 'bg-unsch-alert-bg text-state-danger' : s.vacantesDisponibles <= 5 ? 'bg-unsch-amber-bg text-state-warning' : 'bg-unsch-success-bg text-state-success'
                                }">${s.vacantesDisponibles} / ${s.capacidadMaxima} vacantes</span>
                              </div>
                              <div class="w-36 h-1.5 rounded-full bg-surface-container-high mt-1.5 overflow-hidden">
                                <div class="h-full ${noVac ? 'bg-unsch-alert' : 'bg-unsch-success'}" style="width:${pctOcc}%"></div>
                              </div>
                              <div class="flex flex-wrap gap-1.5 mt-2">
                                ${s.horarios.map((h) => `<span class="px-2 py-0.5 rounded bg-white border border-surface-border text-[11px] tabular-nums">${h.diaSemana.slice(0, 3)} ${h.horaInicio}-${h.horaFin} (${h.tipoSesion})</span>`).join('')}
                              </div>
                            </div>
                            <button type="button" data-toggle-sec="${s.id}" data-testid="select-section-${esc(c.codigo)}-${esc(s.codigoSeccion)}" ${dis ? 'disabled' : ''} class="px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
                              sel
                                ? 'bg-primary-container text-white'
                                : dis
                                  ? 'bg-surface-container-high text-text-muted cursor-not-allowed'
                                  : 'bg-white border border-primary-container text-primary-container hover:bg-primary-container hover:text-white'
                            }">
                              ${sel ? 'Quitar' : approved ? 'Aprobado' : noVac ? 'Sin vacantes' : blocked ? 'Bloqueado' : 'Seleccionar'}
                            </button>
                          </div>`;
                        })
                        .join('')
                }
              </div>
            </div>`;
          })
          .join('')}
      </div>

      <div class="xl:col-span-6 xl:sticky xl:top-44">
        ${renderScheduleGrid(selectedSections)}
      </div>
    </div>

    ${
      state.showModal
        ? `<div class="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
            <div class="bg-white rounded-xl max-w-xl w-full p-6 shadow-2xl border border-surface-border">
              <div class="flex items-center gap-3 mb-2">
                ${logoHtml('h-9 w-9 object-contain')}
                <h2 class="text-lg font-bold text-primary m-0">Resumen de matrícula ${esc(state.profile?.periodoCodigo)}</h2>
              </div>
              <p class="text-xs text-text-muted mb-3">Las vacantes se reservarán de forma atómica e idempotente en base de datos.</p>
              <div class="border border-surface-border rounded-lg divide-y divide-surface-border max-h-60 overflow-y-auto mb-3">
                ${selectedSections
                  .map(
                    (s) => `<div class="p-3 flex justify-between items-center text-sm">
                      <div><strong class="text-text-main">${esc(s.cursoCodigo)} — ${esc(s.cursoNombre)}</strong><div class="text-xs text-text-muted">Sección ${esc(s.codigoSeccion)} • ${esc(s.docente)}</div></div>
                      <span class="font-bold text-primary tabular-nums">${s.creditos} cr.</span>
                    </div>`,
                  )
                  .join('')}
              </div>
              <div class="p-3 rounded-lg bg-surface-container-low text-xs space-y-1 mb-4">
                <div class="font-bold text-state-success">✓ Pago verificado: ${esc(state.payment?.codigoOperacion)} (${esc(state.payment?.estado)})</div>
                <div class="font-bold text-state-success">Total ${evalRes.totalCredits} créditos</div>
              </div>
              <div class="flex justify-end gap-3">
                <button id="cancelConfirmBtn" type="button" class="px-4 py-2 rounded-lg bg-surface-container hover:bg-surface-container-high text-sm font-semibold">Cancelar</button>
                <button id="finalConfirmBtn" data-testid="confirm-enrollment-final" type="button" class="px-5 py-2 rounded-lg bg-primary-container hover:bg-granate-hover text-white text-sm font-bold">Confirmar Inscripción Definitiva</button>
              </div>
            </div>
          </div>`
        : ''
    }
  </div>`;
}

function renderPayments() {
  const pay = state.payment;
  return `
  ${renderStepper()}
  <div class="max-w-4xl mx-auto px-4 lg:px-8 py-6">
    <div class="card-elevated p-6">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-surface-border pb-4">
        <div class="flex items-center gap-3">
          ${logoHtml('h-11 w-11 object-contain')}
          <div>
            <span class="text-[11px] font-bold text-primary uppercase tracking-wider">Tesorería Universitaria</span>
            <h1 class="text-xl font-bold text-text-main m-0">Estado de pago ${esc(pay?.periodoCodigo)}</h1>
          </div>
        </div>
        <span data-testid="payment-status-badge" class="px-3 py-1.5 rounded-full text-xs font-bold self-start ${
          pay?.estado === 'APROBADO' ? 'bg-unsch-success-bg text-state-success' : pay?.estado === 'RECHAZADO' ? 'bg-unsch-alert-bg text-state-danger' : 'bg-unsch-amber-bg text-state-warning'
        }">${esc(pay?.estado || 'PENDIENTE')}</span>
      </div>

      ${state.flashSuccess ? `<div class="mt-4 p-3 rounded-lg bg-unsch-success-bg border border-unsch-success text-state-success text-sm font-semibold">${esc(state.flashSuccess)}</div>` : ''}
      ${state.flashError ? `<p role="alert" class="mt-4 text-sm text-state-danger">${esc(state.flashError)}</p>` : ''}

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 my-5 text-sm">
        <div class="p-3.5 rounded-lg bg-surface-container-low"><div class="text-xs text-text-muted">Concepto</div><div class="font-semibold">${esc(pay?.concepto || 'Derecho de matrícula')}</div></div>
        <div class="p-3.5 rounded-lg bg-surface-container-low"><div class="text-xs text-text-muted">Código Operación</div><div class="font-bold tabular-nums">${esc(pay?.codigoOperacion || '---')}</div></div>
        <div class="p-3.5 rounded-lg bg-surface-container-low"><div class="text-xs text-text-muted">Importe</div><div class="text-lg font-bold text-primary tabular-nums">S/ ${(pay?.monto ?? 0).toFixed(2)}</div></div>
        <div class="p-3.5 rounded-lg bg-surface-container-low"><div class="text-xs text-text-muted">Pasarela / Adaptador</div><div class="font-semibold">${esc(pay?.pasarela || 'SIMULADOR_BN_IZIPAY')}</div></div>
      </div>

      ${state.receipt ? "" : enrollmentBill(pay).html}
      ${pay?.simulacionDisponible ? pay.estado === 'APROBADO'
        ? '<p role="status" class="mt-4 text-state-success">Pago de prueba aprobado. Ya puedes revisar y confirmar tu matrícula.</p>'
        : '<div id="paymentSimulator"></div>' : `<div class="mt-4 flex flex-col items-start gap-3 border-t border-surface-border pt-4">
        ${pay?.izipayDisponible && pay.estado !== 'APROBADO' ? `
          <p class="text-sm text-text-muted">${pay.checkoutEnProceso
            ? 'Tu orden está en proceso. Consulta su estado antes de iniciar otro pago.'
            : 'Izipay Sandbox · Usa los datos de prueba del comercio.'}</p>
          <button type="button" id="startIzipayCheckoutBtn"
            class="rounded-lg bg-primary-container px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
            ${pay.checkoutEnProceso || state.startingPayment ? 'disabled' : ''}>
            ${state.startingPayment ? 'Abriendo Izipay…' : 'Pagar con Izipay'}
          </button>` : ''}
        ${pay && !pay.izipayDisponible ? '<p class="text-sm text-text-muted">Izipay Sandbox aún no está configurado.</p>' : ''}
        <button type="button" class="text-sm underline" data-nav="/pagos">Consultar estado del pago</button>
      </div>`}

      ${
        pay?.estado === 'APROBADO'
          ? state.receipt ? '<button type="button" data-nav="/constancia">Ver ficha de matrícula</button>' : '<div class="mt-5 flex justify-end"><button type="button" data-nav="/matricula" class="px-5 py-2.5 rounded-lg bg-primary-container hover:bg-granate-hover text-white text-sm font-bold">Revisar y confirmar matrícula →</button></div>'
          : ''
      }
    </div>

  </div>`;
}

function renderReceipt() {
  const r = state.receipt;
  if (!r) {
    return `${renderStepper()}<div class="max-w-4xl mx-auto px-4 py-8"><div class="card-elevated p-8 text-center"><h2 class="text-lg font-bold">Aún no cuentas con una constancia emitida</h2><p class="text-sm text-text-muted">Selecciona tus cursos y confirma tu matrícula para generar la ficha oficial.</p><button type="button" data-nav="/matricula" class="mt-4 px-5 py-2.5 rounded-lg bg-primary-container text-white text-sm font-bold">Ir a Matrícula</button></div></div>`;
  }
  const gridSections = r.items.map((it) => ({
    id: it.seccionId,
    cursoCodigo: it.cursoCodigo,
    codigoSeccion: it.codigoSeccion,
    horarios: it.horarios,
  }));

  return `
  ${renderStepper()}
  <div class="max-w-5xl mx-auto px-4 lg:px-8 py-6 flex flex-col gap-5">
    <div class="no-print flex flex-wrap justify-between items-center gap-3">
      <div>
        <h1 class="text-xl font-bold text-text-main m-0">Ficha de matrícula</h1>
        <p class="text-xs text-text-muted m-0">Demostración académica · Semestre ${esc(r.periodoCodigo)}</p>
      </div>
      ${r.estado === 'CONFIRMADA' ? '<button type="button" id="downloadPdf" data-document="ficha" class="px-4 py-2.5 rounded-lg bg-primary text-white text-sm font-bold">Descargar ficha de matrícula (PDF)</button>' : ''}
      <button type="button" onclick="window.print()" class="px-4 py-2.5 rounded-lg bg-primary-container hover:bg-granate-hover text-white text-sm font-bold flex items-center gap-2">
        <span class="material-symbols-outlined text-[18px]">print</span>
        <span>Imprimir</span>
      </button>
    </div>

    <div class="receipt-sheet card-elevated p-6 flex flex-col gap-5">
      <img src="/logo-unsch.png" alt="" class="receipt-watermark" />

      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b-2 border-primary pb-4 relative z-10">
        <div class="flex items-center gap-3">
          ${logoHtml('h-14 w-14 object-contain')}
          <div>
            <p class="text-sm font-extrabold text-primary m-0">UNIVERSIDAD NACIONAL DE SAN CRISTÓBAL DE HUAMANGA</p>
            <p class="text-xs text-text-muted m-0">Vicerrectorado Académico • Ficha Electrónica de Matrícula (Prototipo Académico)</p>
          </div>
        </div>
        <div class="flex items-center gap-3">
          <div class="text-right">
            <span class="px-2.5 py-0.5 rounded bg-unsch-success-bg text-state-success text-xs font-bold">${esc(r.estado)}</span>
            <p data-testid="receipt-verification-code" class="font-mono text-xs font-bold text-text-main mt-1 mb-0">${esc(r.codigoVerificacion)}</p>
          </div>
          ${qrSealSvg(r.codigoVerificacion)}
        </div>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm bg-surface-container-low p-4 rounded-lg relative z-10">
        <div><span class="text-xs text-text-muted">Estudiante</span><div class="font-bold">${esc(r.estudiante.nombreCompleto)}</div><div class="text-xs text-text-muted tabular-nums">Código: ${esc(r.estudiante.codigoEstudiante)} • DNI: ${esc(r.estudiante.dni)}</div></div>
        <div><span class="text-xs text-text-muted">Escuela / Plan</span><div class="font-semibold">${esc(r.estudiante.escuela)}</div><div class="text-xs text-text-muted">Plan ${esc(r.estudiante.planCodigo)} • ${esc(r.estudiante.condicionAcademica)}</div></div>
        <div><span class="text-xs text-text-muted">Periodo y Créditos</span><div class="font-bold text-primary">${esc(r.periodoNombre)}</div><div class="text-xs font-semibold tabular-nums">Total inscrito: ${r.totalCreditos} créditos</div></div>
      </div>

      <div class="overflow-x-auto relative z-10">
        <table class="w-full text-left border-collapse text-sm">
          <thead>
            <tr class="bg-primary text-white">
              <th class="py-2.5 px-3">Código</th><th class="py-2.5 px-3">Asignatura</th><th class="py-2.5 px-3">Sec.</th><th class="py-2.5 px-3">Docente</th><th class="py-2.5 px-3">Horario</th><th class="py-2.5 px-3 text-right">Cr.</th>
            </tr>
          </thead>
          <tbody>
            ${r.items
              .map(
                (it) => `<tr class="border-b border-surface-border">
                  <td class="py-2.5 px-3 font-bold text-primary tabular-nums">${esc(it.cursoCodigo)}</td>
                  <td class="py-2.5 px-3 font-medium">${esc(it.cursoNombre)}</td>
                  <td class="py-2.5 px-3 font-bold tabular-nums">${esc(it.codigoSeccion)}</td>
                  <td class="py-2.5 px-3 text-text-muted">${esc(it.docente)}</td>
                  <td class="py-2.5 px-3 text-xs tabular-nums">${it.horarios.map((h) => `${h.diaSemana.slice(0, 3)} ${h.horaInicio}-${h.horaFin}`).join(' / ')}</td>
                  <td class="py-2.5 px-3 text-right font-bold tabular-nums">${it.creditos}</td>
                </tr>`,
              )
              .join('')}
          </tbody>
        </table>
      </div>

      <div class="relative z-10">${renderScheduleGrid(gridSections)}</div>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-4 border-t border-surface-border text-xs text-center text-text-muted relative z-10">
        <div><div class="h-10 border-b border-dashed border-surface-border max-w-[220px] mx-auto mb-1"></div><div>Firma Digital • Unidad de Registro Académico UNSCH</div></div>
        <div><div class="h-10 border-b border-dashed border-surface-border max-w-[220px] mx-auto mb-1"></div><div>Constancia generada electrónicamente • ${esc(r.createdAt)}</div></div>
      </div>
    </div>
  </div>`;
}

function seriesToCycleJs(serie, paridad) {
  const base = (serie / 100 - 1) * 2;
  return paridad === 'IMPAR' ? base + 1 : base + 2;
}

function renderAdminWindows() {
  const turns = state.admTurns;
  const cohorts = { REGULAR: 'Regulares', INGRESANTE: 'Ingresantes' };
  const conditions = { REGULAR: 'Regular', TERCIO_SUPERIOR: 'Tercio superior', OBSERVADO: 'Observado' };
  const statuses = {
    ABIERTO: 'Abierto', PROGRAMADO: 'Programado', CERRADO: 'Cerrado',
    DESHABILITADO: 'Deshabilitado', PENDIENTE_PERIODO: 'Periodo por activar',
  };
  const matching = turns.windows?.find((item) => item.cohorte === turns.cohort && item.condicionAcademica === turns.condition);
  const localTime = (iso) => iso?.replace(/-05:00$/, '') ?? '';
  const fieldClass = 'mt-1 block w-full min-w-0 rounded-lg border border-surface-border bg-surface-container-low px-3 py-2 text-sm';
  const disabled = turns.saving ? 'disabled' : '';
  const options = (labels, current) => Object.entries(labels).map(([key, label]) =>
    `<option value="${key}" ${current === key ? 'selected' : ''}>${label}</option>`).join('');

  return `<section class="card-elevated flex flex-col gap-5 p-5">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 class="text-base font-bold text-text-main">Turnos de matrícula</h2>
        <p class="mt-1 text-sm text-text-muted">Desactivar cancela la apertura del turno y bloquea nuevas matrículas. Las matrículas confirmadas se conservan. Puedes activarlo nuevamente con las mismas fechas o pulsar Editar horario para reprogramarlo.</p>
        <p class="mt-1 text-sm text-text-muted">Los horarios se guardan en hora de Lima y se aplican a todas las escuelas del periodo por cohorte y condición académica.</p>
        <p class="mt-1 text-sm text-text-muted">La matrícula abre a la hora de inicio si el periodo está activo, el turno está habilitado y el bloque del alumno está publicado. A la hora de cierre se bloquean las nuevas matrículas.</p>
      </div>
      <button type="button" id="refreshAdminTurns" class="rounded-lg border border-surface-border px-3 py-2 text-sm font-semibold" ${disabled}>
        Actualizar turnos
      </button>
    </div>
    <div class="grid grid-cols-1 gap-3 md:grid-cols-3">
      <label class="text-sm font-semibold">Periodo del turno
        <select id="adminTurnPeriod" class="${fieldClass}" ${turns.saving || !turns.periods.length ? 'disabled' : ''}>
          ${turns.periods.length ? turns.periods.map((period) =>
            `<option value="${period.id}" ${turns.periodId === period.id ? 'selected' : ''}>${esc(period.codigo)} · ${esc(period.estado)}</option>`).join('')
            : '<option>Cargando periodos…</option>'}
        </select>
      </label>
      <label class="text-sm font-semibold">Cohorte del turno
        <select id="adminTurnCohort" class="${fieldClass}" ${disabled}>${options(cohorts, turns.cohort)}</select>
      </label>
      <label class="text-sm font-semibold">Condición académica
        <select id="adminTurnCondition" class="${fieldClass}" ${disabled}>${options(conditions, turns.condition)}</select>
      </label>
    </div>
    ${turns.notice ? `<p role="${turns.notice.error ? 'alert' : 'status'}" class="text-sm ${turns.notice.error ? 'text-state-danger' : 'text-state-success'}">${esc(turns.notice.text)}</p>` : ''}
    ${turns.loadError ? `<p role="alert" class="text-sm text-state-danger">${esc(turns.loadError)}</p>` : ''}
    ${turns.windows === null && !turns.loadError ? '<p role="status" class="text-sm text-text-muted">Cargando turnos…</p>' : ''}
    ${turns.windows === null ? '' : `
      <form id="adminTurnForm">
        <fieldset class="flex flex-wrap items-end gap-3" ${disabled}>
          <label class="min-w-0 text-sm font-semibold">Inicio en Lima
            <input name="inicio" type="datetime-local" required step="any" class="${fieldClass}"
              value="${esc(turns.draft?.start ?? localTime(matching?.inicioIso))}" />
          </label>
          <label class="min-w-0 text-sm font-semibold">Cierre en Lima
            <input name="cierre" type="datetime-local" required step="any" class="${fieldClass}"
              value="${esc(turns.draft?.end ?? localTime(matching?.cierreIso))}" />
          </label>
          <label class="flex items-center gap-2 py-2 text-sm font-semibold">
            <input type="checkbox" name="habilitada" ${(turns.draft?.enabled ?? matching?.habilitadaOti ?? true) ? 'checked' : ''} />
            Habilitar turno
          </label>
          <button type="submit" class="rounded-lg bg-primary-container px-4 py-2 text-sm font-bold text-white">
            ${turns.saving ? 'Guardando…' : 'Guardar turno'}
          </button>
        </fieldset>
      </form>
      ${turns.windows.length ? `<div class="overflow-x-auto">
        <table class="w-full border-collapse text-left text-sm">
          <thead class="border-b border-surface-border bg-surface-container-low text-text-muted">
            <tr>${['Cohorte', 'Condición', 'Inicio (Lima)', 'Cierre (Lima)', 'Estado del turno', 'Acciones'].map((label) =>
              `<th scope="col" class="px-3 py-2">${label}</th>`).join('')}</tr>
          </thead>
          <tbody>${turns.windows.map((item) => `<tr class="border-b border-surface-border">
            <td class="px-3 py-2">${esc(cohorts[item.cohorte])}</td>
            <td class="px-3 py-2">${esc(conditions[item.condicionAcademica])}</td>
            <td class="whitespace-nowrap px-3 py-2 tabular-nums"><time datetime="${esc(item.inicioIso)}">${esc(localTime(item.inicioIso).replace('T', ' '))}</time></td>
            <td class="whitespace-nowrap px-3 py-2 tabular-nums"><time datetime="${esc(item.cierreIso)}">${esc(localTime(item.cierreIso).replace('T', ' '))}</time></td>
            <td class="px-3 py-2 font-semibold">${esc(statuses[item.estado])}</td>
            <td class="px-3 py-2"><div class="flex gap-2 whitespace-nowrap">
              <button type="button" data-edit-window="${item.id}" ${disabled} aria-label="Editar horario · ${esc(cohorts[item.cohorte])} · ${esc(conditions[item.condicionAcademica])}" class="rounded-lg border border-surface-border px-3 py-2 font-semibold">Editar horario</button>
              <button type="button" data-toggle-window="${item.id}" ${disabled} aria-label="${item.habilitadaOti ? 'Desactivar' : 'Activar'} turno · ${esc(cohorts[item.cohorte])} · ${esc(conditions[item.condicionAcademica])}" class="rounded-lg bg-primary-container text-white px-3 py-2 font-semibold">${item.habilitadaOti ? 'Desactivar turno' : 'Activar turno'}</button>
            </div></td>
          </tr>`).join('')}</tbody>
        </table>
      </div>` : '<p class="text-sm text-text-muted">Este periodo aún no tiene turnos guardados.</p>'}
    `}
  </section>`;
}

function renderAdmin() {
  const ov = state.adminOverview;
  if (!ov) return '<div class="max-w-7xl mx-auto p-8 text-sm text-text-muted">Cargando Panel OTI...</div>';

  const curFac = ov.facultades.find((f) => f.id === state.admFacultadId) || ov.facultades[0];
  const curSchool = curFac?.escuelas.find((e) => e.id === state.admEscuelaId) || curFac?.escuelas[0];
  const schoolPlans = curSchool?.planes || [];
  const curPlanId = state.admPlanId || curSchool?.planActivoId || 1;
  const curPlanInfo = schoolPlans.find((p) => p.planId === curPlanId) || schoolPlans[0];
  const maxSerie = curSchool?.serieMaxima || 500;
  const allowedSeries = [100, 200, 300, 400, 500, 600, 700].filter((s) => s <= maxSerie);
  const totalEscuelas = ov.facultades.reduce((acc, f) => acc + f.escuelas.length, 0);
  const admCourseQ = state.admCourseSearch.trim().toLowerCase();
  const visiblePlanCourses = ov.cursos.filter((course) => {
    const placement = course.ubicacionConfirmada ? course.paridadSemestre : 'PENDIENTE';
    return (state.admCourseParity === 'TODOS' || state.admCourseParity === placement)
      && `${course.codigo} ${course.nombre}`.toLowerCase().includes(admCourseQ);
  });
  const totalPlans = ov.facultades.reduce(
    (acc, f) => acc + f.escuelas.reduce((a2, e) => a2 + (e.planes?.length || 1), 0),
    0,
  );
  const occPct = ov.kpis.vacantesTotales > 0 ? Math.round((ov.kpis.vacantesOcupadas / ov.kpis.vacantesTotales) * 100) : 0;
  const tab = state.admActiveTab || 'secciones';

  const payBadge = (estado) => {
    if (estado === 'APROBADO') return 'bg-unsch-success-bg text-state-success';
    if (estado === 'RECHAZADO') return 'bg-unsch-alert-bg text-state-danger';
    return 'bg-unsch-amber-bg text-state-warning';
  };

  return `
  <div class="max-w-7xl mx-auto px-4 lg:px-8 py-6 flex flex-col gap-5">
    <!-- Header OTI -->
    <div class="relative overflow-hidden bg-gradient-to-r from-granate-deep via-primary-container to-primary text-white rounded-2xl p-5 lg:p-6 shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div class="flex items-center gap-4">
        <div class="w-13 h-13 rounded-xl bg-white/10 p-1.5 flex items-center justify-center border border-white/20 flex-shrink-0">${logoHtml('w-10 h-10 object-contain')}</div>
        <div>
          <div class="flex flex-wrap items-center gap-2">
            <span class="px-2 py-0.5 rounded-full bg-secondary-container text-on-secondary-container text-[10px] font-bold uppercase tracking-wider">OTI UNSCH</span>
            <span class="text-xs text-white/80 font-medium">${ov.facultades.length} Facultades • ${totalEscuelas} Escuelas • ${totalPlans} Planes</span>
          </div>
          <h1 class="text-xl lg:text-2xl font-bold m-0 mt-1">Panel Administrador — ${esc(ov.periodo.nombre)}</h1>
        </div>
      </div>
      <div class="flex flex-wrap gap-2">
        <button id="toggleFacGridBtn" type="button" class="px-3.5 py-2 rounded-lg bg-secondary-container hover:bg-gold-light text-on-secondary-container text-xs font-bold flex items-center gap-1.5 transition-colors">
          <span class="material-symbols-outlined text-[16px]">account_tree</span>
          <span>${state.showFacultiesGrid ? 'Ocultar Mapa' : 'Mapa 9 Facultades'}</span>
        </button>
        <button id="refreshAdminBtn" type="button" class="px-3.5 py-2 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-semibold flex items-center gap-1.5 transition-colors">
          <span class="material-symbols-outlined text-[16px]">refresh</span>
          <span>Refrescar</span>
        </button>
      </div>
    </div>

    ${state.flashSuccess ? `<div class="p-3 rounded-xl bg-unsch-success-bg border border-unsch-success text-state-success text-sm font-semibold flex items-center gap-2"><span class="material-symbols-outlined text-[18px]">check_circle</span><span>${esc(state.flashSuccess)}</span></div>` : ''}
    ${state.flashError ? `<div class="p-3 rounded-xl bg-unsch-alert-bg border border-unsch-alert text-state-danger text-sm font-semibold flex items-center gap-2"><span class="material-symbols-outlined text-[18px]">error</span><span>${esc(state.flashError)}</span></div>` : ''}

    <!-- KPIs Visuales -->
    <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
      <div class="card-elevated p-4 border-t-4 border-t-primary flex items-start justify-between gap-2">
        <div>
          <span class="text-[11px] uppercase tracking-wider text-text-muted font-bold">Matrículas</span>
          <div class="text-2xl font-extrabold text-primary tabular-nums mt-1">${ov.kpis.totalMatriculados} <span class="text-sm font-medium text-text-muted">/ ${ov.kpis.totalEstudiantes}</span></div>
        </div>
        <div class="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center"><span class="material-symbols-outlined text-[22px]">how_to_reg</span></div>
      </div>

      <div class="card-elevated p-4 border-t-4 border-t-secondary flex items-start justify-between gap-2">
        <div class="flex-1">
          <span class="text-[11px] uppercase tracking-wider text-text-muted font-bold">Ocupación Global</span>
          <div class="text-2xl font-extrabold text-text-main tabular-nums mt-1">${ov.kpis.vacantesOcupadas} <span class="text-sm font-medium text-text-muted">/ ${ov.kpis.vacantesTotales}</span></div>
          <div class="w-full h-1.5 rounded-full bg-surface-container-high mt-2 overflow-hidden"><div class="h-full bg-secondary rounded-full" style="width:${Math.min(occPct, 100)}%"></div></div>
        </div>
        <div class="w-10 h-10 rounded-xl bg-secondary-container/25 text-secondary flex items-center justify-center"><span class="material-symbols-outlined text-[22px]">event_seat</span></div>
      </div>

      <div class="card-elevated p-4 border-t-4 border-t-tertiary flex items-start justify-between gap-2">
        <div>
          <span class="text-[11px] uppercase tracking-wider text-text-muted font-bold">${esc(curSchool?.codigo || 'Escuela')}</span>
          <div class="text-2xl font-extrabold text-text-main tabular-nums mt-1">${ov.cursos.length} <span class="text-xs font-semibold text-text-muted">cursos</span> · ${ov.secciones.length} <span class="text-xs font-semibold text-text-muted">sec.</span></div>
        </div>
        <div class="w-10 h-10 rounded-xl bg-tertiary/10 text-tertiary flex items-center justify-center"><span class="material-symbols-outlined text-[22px]">menu_book</span></div>
      </div>

      <div class="card-elevated p-4 border-t-4 border-t-state-success flex items-start justify-between gap-2">
        <div>
          <span class="text-[11px] uppercase tracking-wider text-text-muted font-bold">Pagos Aprobados</span>
          <div class="text-2xl font-extrabold text-state-success tabular-nums mt-1">${ov.kpis.pagosAprobados}</div>
        </div>
        <div class="w-10 h-10 rounded-xl bg-unsch-success-bg text-state-success flex items-center justify-center"><span class="material-symbols-outlined text-[22px]">payments</span></div>
      </div>
    </div>

    ${
      state.showFacultiesGrid
        ? `<div class="card-elevated p-5">
            <div class="flex items-center justify-between mb-3">
              <h2 class="text-sm font-bold text-primary m-0">Mapa Académico UNSCH (9 Facultades • ${totalEscuelas} Escuelas)</h2>
              <span class="text-[11px] text-text-muted">Clic en una escuela para filtrarla</span>
            </div>
            <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
              ${ov.facultades
                .map(
                  (f) => `<div class="p-3 rounded-xl border ${f.id === state.admFacultadId ? 'border-primary-container bg-primary/5' : 'border-surface-border bg-surface-container-low/50'}">
                    <div class="flex justify-between items-center mb-1.5">
                      <span class="px-2 py-0.5 rounded bg-primary text-white text-[10px] font-bold">${esc(f.codigo)}</span>
                      <span class="text-[11px] text-text-muted font-semibold">${f.escuelas.length} esc.</span>
                    </div>
                    <div class="text-xs font-bold text-text-main mb-2">${esc(f.nombre)}</div>
                    <div class="flex flex-col gap-1">
                      ${f.escuelas
                        .map(
                          (e) => `<button type="button" data-jump-fac="${f.id}" data-jump-esc="${e.id}" class="text-left text-[11px] px-2 py-1 rounded-lg bg-white border border-surface-border hover:border-primary flex justify-between items-center gap-2 transition-colors">
                            <span class="truncate font-medium">${esc(e.nombre.replace('Escuela Profesional de ', ''))}</span>
                            <span class="font-bold text-primary whitespace-nowrap tabular-nums">${e.totalCursos} • 100–${e.serieMaxima}</span>
                          </button>`,
                        )
                        .join('')}
                    </div>
                  </div>`,
                )
                .join('')}
            </div>
          </div>`
        : ''
    }

    <!-- Barra de Contexto Académico -->
    <div class="card-elevated p-4 border-l-4 border-l-primary flex flex-col gap-3">
      <div class="grid grid-cols-1 ${schoolPlans.length > 1 ? 'md:grid-cols-3' : 'md:grid-cols-2'} gap-3">
        <div>
          <label class="text-[11px] uppercase tracking-wider font-bold text-text-muted block mb-1">Facultad</label>
          <select id="admFacultySelect" data-testid="admin-faculty-select" class="w-full h-9 px-3 rounded-lg bg-surface-container-low border border-surface-border text-xs font-semibold">
            ${ov.facultades.map((f) => `<option value="${f.id}" ${f.id === curFac?.id ? 'selected' : ''}>${esc(f.codigo)} — ${esc(f.nombre)}</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="text-[11px] uppercase tracking-wider font-bold text-text-muted block mb-1">Escuela Profesional</label>
          <select id="admSchoolSelect" data-testid="admin-school-select" class="w-full h-9 px-3 rounded-lg bg-surface-container-low border border-surface-border text-xs font-semibold">
            ${(curFac?.escuelas || []).map((e) => `<option value="${e.id}" ${e.id === curSchool?.id ? 'selected' : ''}>${esc(e.codigo)} — ${esc(e.nombre)} (100–${e.serieMaxima})</option>`).join('')}
          </select>
        </div>
        ${
          schoolPlans.length > 1
            ? `<div>
                <label class="text-[11px] uppercase tracking-wider font-bold text-text-muted block mb-1">Especialidad / Plan</label>
                <select id="admPlanSelect" data-testid="admin-plan-select" class="w-full h-9 px-3 rounded-lg bg-surface-container-low border border-surface-border text-xs font-semibold">
                  ${schoolPlans.map((p) => `<option value="${p.planId}" ${p.planId === curPlanId ? 'selected' : ''}>${esc(p.programaNombre)} (${p.totalCursos} asig.)</option>`).join('')}
                </select>
              </div>`
            : ''
        }
      </div>
      <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-surface-border/60">
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="text-[11px] font-bold text-text-muted uppercase tracking-wider mr-1">Serie:</span>
          <button type="button" data-adm-serie="" class="px-2.5 py-1 rounded-full text-xs font-bold transition-colors ${state.admSerieFilter === null ? 'bg-primary-container text-white shadow-sm' : 'bg-surface-container-low text-text-muted hover:bg-surface-container-high'}">Todas</button>
          ${allowedSeries
            .map(
              (s) => `<button type="button" data-adm-serie="${s}" data-testid="admin-series-pill-${s}" class="px-2.5 py-1 rounded-full text-xs font-bold tabular-nums transition-colors ${state.admSerieFilter === s ? 'bg-primary-container text-white shadow-sm' : 'bg-surface-container-low text-text-muted hover:bg-surface-container-high'}">${s}</button>`,
            )
            .join('')}
        </div>
        ${curSchool ? `<span class="px-2.5 py-0.5 rounded-full bg-secondary-fixed text-on-secondary-fixed text-[11px] font-bold">Plan ${esc(curPlanInfo?.planCodigo || curSchool.planCodigo)} • ${curSchool.duracionAnios} años</span>` : ''}
      </div>
    </div>

    <!-- Navegación por Pestañas OTI -->
    <div class="flex items-center gap-1.5 bg-surface-container-low p-1.5 rounded-xl border border-surface-border overflow-x-auto">
      ${[
        { id: 'secciones', label: 'Secciones y Vacantes', icon: 'event_seat', count: ov.secciones.length },
        { id: 'bloques', label: 'Apertura en Bloque', icon: 'publish', count: allowedSeries.length },
        { id: 'turnos', label: 'Turnos de matrícula', icon: 'schedule' },
        { id: 'plan', label: 'Plan de Estudios', icon: 'menu_book', count: ov.cursos.length },
        { id: 'pagos', label: 'Control de Pagos', icon: 'payments', count: ov.pagos.length },
        { id: 'auditoria', label: 'Auditoría', icon: 'history', count: ov.auditoria.length },
      ]
        .map(
          (t) => `<button type="button" data-adm-tab="${t.id}" aria-pressed="${tab === t.id}" class="flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition-all ${
            tab === t.id
              ? 'bg-primary-container text-white shadow-sm'
              : 'text-on-surface-variant hover:bg-white hover:text-primary'
          }">
            <span aria-hidden="true" class="material-symbols-outlined text-[17px]">${t.icon}</span>
            <span>${t.label}</span>
            ${t.count == null ? '' : `<span class="px-1.5 py-0.5 rounded-full text-[10px] tabular-nums ${tab === t.id ? 'bg-white/20 text-white' : 'bg-surface-container-high text-text-muted'}">${t.count}</span>`}
          </button>`,
        )
        .join('')}
    </div>

    <!-- TAB 1: SECCIONES Y VACANTES -->
    ${
      tab === 'secciones'
        ? `<div class="flex flex-col gap-5">
            <div class="card-elevated p-5 overflow-x-auto">
              <div class="flex flex-wrap justify-between items-center gap-2 mb-4">
                <div>
                  <h2 class="text-base font-bold text-text-main m-0">Secciones Ofertadas — ${esc(curSchool?.nombre || '')}</h2>
                  <span class="text-xs text-text-muted">${ov.secciones.length} sección(es) activas en el filtro actual</span>
                </div>
              </div>
              <table class="w-full text-left border-collapse text-sm">
                <thead>
                  <tr class="bg-surface-container-low border-b border-surface-border text-xs uppercase tracking-wider text-text-muted">
                    <th class="py-2.5 px-3">Asignatura</th>
                    <th class="py-2.5 px-3">Serie</th>
                    <th class="py-2.5 px-3 text-center">Sec.</th>
                    <th class="py-2.5 px-3">Docente</th>
                    <th class="py-2.5 px-3">Ocupación</th>
                    <th class="py-2.5 px-3 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  ${
                    ov.secciones.length === 0
                      ? '<tr><td colspan="6" class="py-8 text-center text-xs text-text-muted">No hay secciones abiertas para este filtro. Usa el formulario inferior para abrir una nueva sección.</td></tr>'
                      : ov.secciones
                          .map((s) => {
                            const ratio = s.capacidadMaxima > 0 ? Math.round((s.vacantesOcupadas / s.capacidadMaxima) * 100) : 0;
                            const isFull = s.vacantesOcupadas >= s.capacidadMaxima;
                            const barColor = isFull ? 'bg-state-danger' : ratio >= 80 ? 'bg-state-warning' : 'bg-state-success';
                            return `<tr class="border-b border-surface-border/60 hover:bg-surface-container-low/40 transition-colors">
                              <td class="py-2.5 px-3">
                                <div class="font-bold text-primary tabular-nums">${esc(s.cursoCodigo)}</div>
                                <div class="text-xs text-text-main">${esc(s.cursoNombre)}</div>
                              </td>
                              <td class="py-2.5 px-3"><span class="px-2 py-0.5 rounded-full bg-surface-container-low text-[11px] font-bold tabular-nums">S-${s.serie} • ${esc(s.paridadSemestre)}</span></td>
                              <td class="py-2.5 px-3 text-center"><span class="inline-flex w-7 h-7 items-center justify-center rounded-lg bg-primary/10 text-primary font-bold text-xs">${esc(s.codigoSeccion)}</span></td>
                              <td class="py-2.5 px-3 text-xs text-text-muted">${esc(s.docente)}</td>
                              <td class="py-2.5 px-3 min-w-[140px]">
                                <div class="flex items-center justify-between text-xs font-bold tabular-nums mb-1">
                                  <span class="${isFull ? 'text-state-danger' : 'text-text-main'}">${s.vacantesOcupadas} / ${s.capacidadMaxima}</span>
                                  <span class="text-[10px] ${isFull ? 'text-state-danger' : 'text-text-muted'}">${isFull ? 'AGOTADA' : `${ratio}%`}</span>
                                </div>
                                <div class="w-full h-1.5 rounded-full bg-surface-container-high overflow-hidden"><div class="h-full ${barColor} rounded-full" style="width:${Math.min(ratio, 100)}%"></div></div>
                              </td>
                              <td class="py-2.5 px-3 text-right">
                                <button type="button" ${isFull ? '' : 'disabled'} data-add-cap="${s.id}" data-cur-cap="${s.capacidadMaxima}" data-testid="add-vacancies-${esc(s.cursoCodigo)}-${esc(s.codigoSeccion)}" class="px-3 py-1.5 rounded-lg bg-surface-container-high hover:bg-primary-container hover:text-white text-xs font-bold transition-colors">+5 Vacantes</button>
                              </td>
                            </tr>`;
                          })
                          .join('')
                  }
                </tbody>
              </table>
            </div>

            <form id="adminCreateSectionForm" class="card-elevated p-5 flex flex-col gap-4 border-t-2 border-t-primary/40">
              <div class="flex flex-wrap justify-between items-center gap-2">
                <h2 class="text-base font-bold text-text-main m-0 flex items-center gap-2">
                  <span class="material-symbols-outlined text-primary text-[20px]">add_circle</span>
                  Abrir Nueva Sección
                </h2>
                <span class="text-xs font-semibold text-text-muted">${ov.cursos.length} asignaturas oficiales en ${esc(curSchool?.codigo || '')}</span>
              </div>
              <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                <div class="md:col-span-2">
                  <label class="text-[11px] font-bold text-text-muted block mb-1">Asignatura del Plan</label>
                  <select id="admSecCurso" class="w-full h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-xs font-medium">
                    ${state.admSecSelectedCursoId === null ? '<option value="">No hay asignaturas con semestre confirmado</option>' : ''}
                    ${ov.cursos.filter((c) => c.ubicacionConfirmada).map((c) => `<option value="${c.id}" ${c.id === state.admSecSelectedCursoId ? 'selected' : ''}>${esc(c.codigo)} (S-${c.serie} · ${esc(c.paridadSemestre)}) — ${esc(c.nombre)}</option>`).join('')}
                  </select>
                </div>
                <div>
                  <label class="text-[11px] font-bold text-text-muted block mb-1">Sección</label>
                  <input id="admSecCode" required value="C" placeholder="Ej. C" class="w-full h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-sm" />
                </div>
                <div>
                  <label class="text-[11px] font-bold text-text-muted block mb-1">Vacantes</label>
                  <input id="admSecCap" type="number" min="1" max="200" value="25" class="w-full h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-sm" />
                </div>
                <div class="md:col-span-2">
                  <label class="text-[11px] font-bold text-text-muted block mb-1">Docente</label>
                  <input id="admSecDocente" required value="Dr. Marcos Vega Quispe" placeholder="Docente" class="w-full h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-sm" />
                </div>
                <div>
                  <label class="text-[11px] font-bold text-text-muted block mb-1">Aula</label>
                  <input id="admSecAula" required value="Pab. Sistemas S-310" placeholder="Aula" class="w-full h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-sm" />
                </div>
                <div>
                  <label class="text-[11px] font-bold text-text-muted block mb-1">Día</label>
                  <select id="admSecDia" class="w-full h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-sm">
                    ${['LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES', 'SABADO'].map((d) => `<option value="${d}" ${d === 'SABADO' ? 'selected' : ''}>${d}</option>`).join('')}
                  </select>
                </div>
                <div>
                  <label class="text-[11px] font-bold text-text-muted block mb-1">Horario (Inicio – Fin)</label>
                  <div class="flex gap-2">
                    <input id="admSecInicio" value="14:00" class="w-1/2 h-10 px-2 rounded-lg bg-surface-container-low border border-surface-border text-sm" />
                    <input id="admSecFin" value="16:00" class="w-1/2 h-10 px-2 rounded-lg bg-surface-container-low border border-surface-border text-sm" />
                  </div>
                </div>
                <div>
                  <label class="text-[11px] font-bold text-text-muted block mb-1">Tipo de Sesión</label>
                  <select id="admSecTipo" class="w-full h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-sm">
                    ${['TEORIA', 'PRACTICA', 'LABORATORIO', 'TALLER'].map((t) => `<option value="${t}">${t}</option>`).join('')}
                  </select>
                </div>
                <div class="md:col-span-2 flex items-end">
                  <button type="submit" ${state.admSecSelectedCursoId === null ? 'disabled' : ''} class="w-full h-10 rounded-lg bg-primary-container hover:bg-granate-hover disabled:opacity-50 text-white text-sm font-bold shadow-sm transition-colors">Publicar Sección en Oferta</button>
                </div>
              </div>
            </form>
          </div>`
        : ''
    }

    <!-- TAB 1b: APERTURA EN BLOQUE (CU-07 / RN-10, RN-11, RN-12) -->
    ${
      tab === 'bloques'
        ? `<div class="card-elevated p-5 flex flex-col gap-4 border-t-2 border-t-secondary">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 class="text-base font-bold text-text-main m-0">Apertura Conjunta por Bloque — ${esc(curSchool?.nombre || '')}</h2>
                <p class="text-xs text-text-muted m-0">Prepara los grupos A y B del primer ciclo para ingresantes o de las series seleccionadas para regulares.</p>
              </div>
              <span class="px-2.5 py-1 rounded-full bg-secondary-fixed text-on-secondary-fixed text-xs font-bold">${esc(ov.periodo.codigo)}</span>
            </div>
            <div class="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div>
                <label class="text-[11px] font-bold text-text-muted block mb-1">Cohorte</label>
                <select id="admBlockCohorte" class="w-full h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-xs font-semibold">
                  <option value="REGULAR">REGULAR (Series por paridad)</option>
                  <option value="INGRESANTE">INGRESANTE (primer ciclo de su malla)</option>
                </select>
              </div>
              <div>
                <label class="text-[11px] font-bold text-text-muted block mb-1">Capacidad inicial Grupo A</label>
                <input id="admBlockCapA" type="number" min="1" max="200" value="30" class="w-full h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-sm" />
              </div>
              <div>
                <label class="text-[11px] font-bold text-text-muted block mb-1">Capacidad inicial Grupo B</label>
                <input id="admBlockCapB" type="number" min="1" max="200" value="30" class="w-full h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-sm" />
              </div>
              <div>
                <label class="text-[11px] font-bold text-text-muted block mb-1">Alcance de Series</label>
                <div class="h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-xs font-bold flex items-center text-primary">
                  ${state.admSerieFilter ? `Solo Serie ${state.admSerieFilter}` : `Todas (${allowedSeries.join(', ')})`}
                </div>
              </div>
            </div>
            <div class="flex flex-wrap gap-3 pt-1">
              <button id="admPrepareBlockBtn" type="button" class="px-4 py-2.5 rounded-lg bg-surface-container-high hover:bg-surface-container-highest text-text-main text-xs font-bold flex items-center gap-1.5 transition-colors">
                <span class="material-symbols-outlined text-[18px]">build</span>
                <span>1. Preparar Grupos A y B</span>
              </button>
              <button id="admPublishBlockBtn" type="button" class="px-5 py-2.5 rounded-lg bg-primary-container hover:bg-granate-hover text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors">
                <span class="material-symbols-outlined text-[18px]">publish</span>
                <span>2. Habilitar Matrícula (Publicar Bloque)</span>
              </button>
            </div>
          </div>`
        : ''
    }

    ${tab === 'turnos' ? renderAdminWindows() : ''}

    <!-- TAB 2: PLAN DE ESTUDIOS -->
    ${
      tab === 'plan'
        ? `<div class="card-elevated p-5">
            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
              <div>
                <h2 class="text-base font-bold text-text-main m-0">Plan de Estudios Oficial (${ov.cursos.length} asignaturas)</h2>
                <p class="text-xs text-text-muted m-0">${esc(curPlanInfo?.programaNombre || curSchool?.nombre || '')} • Plan ${esc(curPlanInfo?.planCodigo || curSchool?.planCodigo || '')}</p>
              </div>
              <div class="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
                <select id="admCourseParity" aria-label="Semestre del plan" class="h-9 rounded-lg bg-surface-container-low border border-surface-border px-3 text-xs">
                  ${Object.entries({ TODOS: 'Todos los semestres', IMPAR: 'Impar', PAR: 'Par', PENDIENTE: 'Sin confirmar' })
                    .map(([value, label]) => `<option value="${value}" ${state.admCourseParity === value ? 'selected' : ''}>${label}</option>`).join('')}
                </select>
                <div class="relative w-full sm:w-64 flex items-center">
                  <span class="material-symbols-outlined absolute left-3 text-text-muted text-[18px]">search</span>
                  <input id="admCourseSearch" type="text" placeholder="Buscar código o asignatura..." value="${esc(state.admCourseSearch)}" class="w-full h-9 pl-9 pr-3 rounded-lg bg-surface-container-low border border-surface-border text-xs" />
                </div>
              </div>
            </div>
            <div class="max-h-[460px] overflow-y-auto border border-surface-border rounded-xl">
              <table class="w-full text-left border-collapse text-xs">
                <thead class="sticky top-0 bg-surface-container-low border-b border-surface-border z-10 text-text-muted uppercase tracking-wider">
                  <tr>
                    <th class="py-2.5 px-3">Código</th>
                    <th class="py-2.5 px-3">Asignatura</th>
                    <th class="py-2.5 px-3">Serie / Semestre / Ciclo</th>
                    <th class="py-2.5 px-3 text-center">Créd.</th>
                    <th class="py-2.5 px-3">Tipo</th>
                    <th class="py-2.5 px-3 text-right">Acción</th>
                  </tr>
                </thead>
                <tbody>
                  ${
                    visiblePlanCourses.length === 0
                      ? '<tr><td colspan="6" class="py-6 px-3 text-center text-text-muted">No hay asignaturas que coincidan con el filtro.</td></tr>'
                      : visiblePlanCourses
                          .map(
                            (c) => `<tr class="border-b border-surface-border/60 hover:bg-surface-container-low/40">
                              <td class="py-2.5 px-3 font-bold text-primary tabular-nums">${esc(c.codigo)}</td>
                              <td class="py-2.5 px-3 font-medium text-text-main">${esc(c.nombre)}</td>
                              <td class="py-2.5 px-3 tabular-nums"><span class="px-2 py-0.5 rounded-full bg-surface-container-low font-semibold">${c.ubicacionConfirmada ? `S-${c.serie} · ${esc(c.paridadSemestre)} · C${c.ciclo}` : 'Sin semestre confirmado'}</span></td>
                              <td class="py-2.5 px-3 text-center font-bold tabular-nums">${c.creditos}</td>
                              <td class="py-2.5 px-3"><span class="px-2 py-0.5 rounded bg-surface-container-low font-semibold">${esc(c.tipo)}</span></td>
                              <td class="py-2.5 px-3 text-right">
                                ${c.ubicacionConfirmada ? `<button type="button" data-pick-course="${c.id}" class="px-2.5 py-1 rounded-lg bg-surface-container-high hover:bg-primary-container hover:text-white font-bold transition-colors">Abrir Sección</button>` :
                                  `<form data-cycle-course="${c.id}" data-plan="${c.planId}" data-label="${esc(c.codigo + ' · ' + c.nombre + ' en ' + curPlanInfo?.programaNombre)}" class="flex gap-2 justify-end">
                                    <select name="ciclo" aria-label="Ciclo de ${esc(c.nombre)}" required class="rounded-lg border border-surface-border p-1">
                                      <option value="" disabled selected>Elegir ciclo</option>
                                      ${allowedSeries.flatMap((serie) => ['IMPAR', 'PAR'].map((parity, i) => {
                                        const cycle = serie / 50 - 1 + i;
                                        return `<option value="${cycle}">C${cycle} · S-${serie} · ${parity}</option>`;
                                      })).join('')}
                                    </select>
                                    <button class="rounded-lg bg-primary text-white px-3 py-1 font-bold">Confirmar ciclo</button>
                                  </form>`}
                              </td>
                            </tr>`,
                          )
                          .join('')
                  }
                </tbody>
              </table>
            </div>
          </div>`
        : ''
    }

    <!-- TAB 3: CONTROL DE PAGOS -->
    ${
      tab === 'pagos'
        ? `<div class="card-elevated p-5 overflow-x-auto">
            <h2 class="text-base font-bold text-text-main mb-4">Control de Pagos de Matrícula</h2>
            <table class="w-full text-left border-collapse text-xs">
              <thead>
                <tr class="bg-surface-container-low border-b border-surface-border uppercase tracking-wider text-text-muted">
                  <th class="py-2.5 px-3">Estudiante</th>
                  <th class="py-2.5 px-3">Estado</th>
                  <th class="py-2.5 px-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody>
                ${ov.pagos
                  .map(
                    (p) => `<tr class="border-b border-surface-border/60 hover:bg-surface-container-low/40">
                      <td class="py-2.5 px-3"><span class="font-bold text-primary tabular-nums">${esc(p.codigoEstudiante)}</span> — ${esc(p.nombreEstudiante)}</td>
                      <td class="py-2.5 px-3"><span class="px-2.5 py-0.5 rounded-full font-bold ${payBadge(p.estado)}">${esc(p.estado)}</span></td>
                      <td class="py-2.5 px-3 text-right space-x-1.5">
                        <button type="button" data-adm-pay="${p.id}" data-adm-estado="APROBADO" class="px-2.5 py-1 rounded-lg bg-unsch-success-bg hover:opacity-80 text-state-success font-bold">Aprobar</button>
                        <button type="button" data-adm-pay="${p.id}" data-adm-estado="PENDIENTE" class="px-2.5 py-1 rounded-lg bg-unsch-amber-bg hover:opacity-80 text-state-warning font-bold">Pendiente</button>
                        <button type="button" data-adm-pay="${p.id}" data-adm-estado="RECHAZADO" class="px-2.5 py-1 rounded-lg bg-unsch-alert-bg hover:opacity-80 text-state-danger font-bold">Rechazar</button>
                      </td>
                    </tr>`,
                  )
                  .join('')}
              </tbody>
            </table>
          </div>`
        : ''
    }

    <!-- TAB 4: AUDITORÍA -->
    ${
      tab === 'auditoria'
        ? `<div class="card-elevated p-5">
            <h2 class="text-base font-bold text-text-main mb-4">Bitácora de Auditoría Reciente</h2>
            <div class="max-h-[460px] overflow-y-auto divide-y divide-surface-border/60 text-xs">
              ${ov.auditoria
                .map(
                  (a) => `<div class="py-2.5 flex items-center justify-between gap-3">
                    <div class="min-w-0">
                      <div class="flex items-center gap-2">
                        <span class="font-bold text-text-main">${esc(a.accion)}</span>
                        <span class="text-text-muted">${esc(a.entidad)} ${esc(a.entidadId || '')}</span>
                      </div>
                      <div class="text-[11px] text-text-muted mt-0.5">${esc(a.username || 'Sistema')} • ${esc(a.createdAt)}</div>
                    </div>
                    <span class="px-2.5 py-0.5 rounded-full font-bold flex-shrink-0 ${a.resultado === 'EXITO' ? 'bg-unsch-success-bg text-state-success' : 'bg-unsch-alert-bg text-state-danger'}">${esc(a.resultado)}</span>
                  </div>`,
                )
                .join('')}
            </div>
          </div>`
        : ''
    }
  </div>`;
}

function renderFooter() {
  return `
  <footer class="site-footer w-full bg-surface-container-low mt-10 border-t border-surface-border">
    <div class="max-w-7xl mx-auto px-4 lg:px-8 py-10">
      <div class="grid grid-cols-1 md:grid-cols-4 gap-6">
        <div class="flex flex-col gap-2">
          <div class="flex items-center gap-2.5">
            ${logoHtml('h-9 w-9 object-contain')}
            <span class="text-base text-primary font-bold">UNSCH Digital</span>
          </div>
          <p class="text-xs text-on-surface-variant m-0">
            Sistema integrado prototipo para gestión de matrícula, control atómico de vacantes y seguimiento académico.
          </p>
          <span class="text-[11px] italic text-primary font-semibold">Primum Vivere Deinde Philosophari • 1677</span>
        </div>
        <div class="flex flex-col gap-1.5 text-xs text-on-surface-variant">
          <span class="text-sm text-on-surface font-semibold">Canales de Atención</span>
          <span>Mesa de Partes Virtual</span>
          <span>Unidad de Matrícula y Registros</span>
          <span>Oficina de Tecnologías de la Información</span>
        </div>
        <div class="flex flex-col gap-1.5 text-xs text-on-surface-variant">
          <span class="text-sm text-on-surface font-semibold">Normativa y Arquitectura</span>
          <span>Reglamento de matrícula</span>
          <span>Arquitectura Modular SDD + D1</span>
          <span>Control Atómico de Vacantes</span>
        </div>
        <div class="flex flex-col gap-2">
          <a href="/#cronograma" class="text-sm text-primary font-semibold">Cronograma de matrícula</a>
        </div>
      </div>
      <div class="mt-6 pt-4 border-t border-surface-border flex flex-col sm:flex-row justify-between items-center gap-2 text-[11px] text-on-surface-variant">
        <span>Prototipo académico UNSCH · Arquitectura de Software</span>
        <span>Demostración académica con datos sintéticos (no conecta a sistemas reales).</span>
      </div>
    </div>
  </footer>`;
}

async function performLogin(identifier, password) {
  state.flashError = null;
  state.infoNotice = null;
  try {
    const res = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, password }),
    });
    state.token = res.token;
    state.loginIdentifier = '';
    state.loginPassword = '';
    state.showPass = false;
    localStorage.setItem(TOKEN_KEY, res.token);
    navigate(res.user.rol === 'ADMIN' ? '/admin' : '/estudiante');
  } catch (err) {
    state.flashError = err.message;
    render();
  }
}

let disposePaymentSimulator = null;
function render() {
  disposePaymentSimulator?.();
  disposePaymentSimulator = null;
  const activeEl = document.activeElement;
  const activeId = activeEl && activeEl.id ? activeEl.id : null;
  const selStart = activeEl && typeof activeEl.selectionStart === 'number' ? activeEl.selectionStart : null;
  const selEnd = activeEl && typeof activeEl.selectionEnd === 'number' ? activeEl.selectionEnd : null;

  const root = document.getElementById('app');
  let body = '';
  if (state.route === '/') body = renderPortal();
  else if (state.route === '/estudiante') body = renderStudentDashboard();
  else if (state.route === '/matricula') body = renderEnrollment();
  else if (state.route === '/pagos') body = renderPayments();
  else if (state.route === '/constancia') body = renderReceipt();
  else if (state.route === '/admin') body = renderAdmin();
  else body = renderPortal();

  root.innerHTML = `${renderHeader()}<main class="page-main pt-20 min-h-screen">${body}</main>${renderFooter()}`;

  // Restaurar foco y caret al escribir en filtros
  if (activeId) {
    const nextEl = document.getElementById(activeId);
    if (nextEl) {
      nextEl.focus();
      if (selStart !== null && typeof nextEl.setSelectionRange === 'function') {
        try {
          nextEl.setSelectionRange(selStart, selEnd ?? selStart);
        } catch { /* ignore */ }
      }
    }
  }

  document.querySelectorAll('[data-nav]').forEach((el) => {
    el.addEventListener('click', (ev) => {
      ev.preventDefault();
      navigate(el.getAttribute('data-nav'));
    });
  });

  document.querySelectorAll('[data-service-info]').forEach((el) => {
    el.addEventListener('click', () => {
      state.infoNotice = `Módulo "${el.getAttribute('data-service-info')}" es referencial en este prototipo. Usa "Matrícula", "Intranet", "Pagos en Línea" o "Panel OTI".`;
      render();
    });
  });

  const togglePassBtn = document.getElementById('togglePassBtn');
  if (togglePassBtn) {
    togglePassBtn.addEventListener('click', () => {
      state.loginIdentifier = document.getElementById('unsch-user')?.value ?? state.loginIdentifier;
      state.loginPassword = document.getElementById('unsch-pass')?.value ?? state.loginPassword;
      state.showPass = !state.showPass;
      render();
    });
  }

  const userInp = document.getElementById('unsch-user');
  if (userInp) userInp.addEventListener('input', (e) => { state.loginIdentifier = e.target.value; });
  const passInp = document.getElementById('unsch-pass');
  if (passInp) passInp.addEventListener('input', (e) => { state.loginPassword = e.target.value; });

  const logoutBtn = document.getElementById('logoutBtn');
  if (logoutBtn) {
    logoutBtn.addEventListener('click', () => {
      void api('/api/auth/logout', { method: 'POST' }).catch(() => {});
      state.token = null;
      state.user = null;
      state.profile = null;
      state.payment = null;
      state.receipt = null;
      state.selectedIds = [];
      localStorage.removeItem(TOKEN_KEY);
      navigate('/');
    });
  }

  const loginForm = document.getElementById('loginForm');
  if (loginForm) {
    loginForm.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const identifier = document.getElementById('unsch-user').value.trim();
      const password = document.getElementById('unsch-pass').value;
      await performLogin(identifier, password);
    });
  }

  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeTab = btn.getAttribute('data-tab');
      render();
    });
  });

  const serviceSearch = document.getElementById('serviceSearch');
  if (serviceSearch) {
    serviceSearch.addEventListener('input', (ev) => {
      state.serviceSearch = ev.target.value;
      render();
    });
  }

  const courseSearch = document.getElementById('courseSearch');
  if (courseSearch) {
    courseSearch.addEventListener('input', (ev) => {
      state.search = ev.target.value;
      render();
    });
  }

  const cicloFilter = document.getElementById('cicloFilter');
  if (cicloFilter) {
    cicloFilter.addEventListener('change', (ev) => {
      state.cicloFilter = ev.target.value;
      render();
    });
  }

  document.querySelectorAll('[data-toggle-sec]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.getAttribute('data-toggle-sec'));
      const sec = state.courses.flatMap((c) => c.secciones).find((s) => s.id === id);
      if (!sec) return;
      state.idempotencyKey = crypto.randomUUID();
      state.alternatives = null;
      if (state.selectedIds.includes(id)) {
        state.selectedIds = state.selectedIds.filter((x) => x !== id);
      } else {
        const sameCourseIds = new Set(
          state.courses.find((c) => c.cursoId === sec.cursoId)?.secciones.map((s) => s.id) || [],
        );
        state.selectedIds = [...state.selectedIds.filter((x) => !sameCourseIds.has(x)), id];
      }
      render();
    });
  });

  const downloadPdf = document.getElementById('downloadPdf');
  downloadPdf?.addEventListener('click', async () => {
    const kind = downloadPdf.dataset.document;
    downloadPdf.disabled = true;
    try {
      const res = await api(`/api/enrollments/${kind}.pdf`, kind === 'proforma'
        ? { method: 'POST', body: JSON.stringify({ seccionIds: state.selectedIds }) } : {});
      if (!(res instanceof Response)) throw new Error('No se pudo generar el PDF.');
      const link = document.createElement('a');
      link.href = URL.createObjectURL(await res.blob());
      link.download = res.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1] ?? `${kind}-de-matricula.pdf`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    } catch (err) {
      state.flashError = err.message;
      render();
    } finally {
      downloadPdf.disabled = false;
    }
  });

  if (state.downloadAfterConfirmation && downloadPdf?.dataset.document === 'ficha') {
    state.downloadAfterConfirmation = false;
    downloadPdf.click();
  }

  for (const saveDraftBtn of document.querySelectorAll('#goPay, #saveDraftBtn')) {
    saveDraftBtn.addEventListener('click', async () => {
      saveDraftBtn.disabled = true;
      try {
        const res = await api('/api/enrollments/draft', {
          method: 'PUT',
          body: JSON.stringify({ seccionIds: state.selectedIds, expectedVersion: state.draftVersion }),
        });
        state.draftVersion = res.draft.version;
        if (saveDraftBtn.id === 'goPay') return navigate('/pagos');
        state.flashSuccess = `Borrador guardado (versión ${res.draft?.version ?? 1}, ${state.selectedIds.length} sección(es)). No reserva cupos.`;
        render();
      } catch (err) {
        state.flashError = err.message;
        render();
      }
    });
  }

  const openConfirmBtn = document.getElementById('openConfirmBtn');
  if (openConfirmBtn) openConfirmBtn.addEventListener('click', () => { state.showModal = true; render(); });
  const cancelConfirmBtn = document.getElementById('cancelConfirmBtn');
  if (cancelConfirmBtn) cancelConfirmBtn.addEventListener('click', () => { state.showModal = false; render(); });

  const finalConfirmBtn = document.getElementById('finalConfirmBtn');
  if (finalConfirmBtn) {
    finalConfirmBtn.addEventListener('click', async () => {
      finalConfirmBtn.disabled = true;
      try {
        await api('/api/enrollments/confirm', {
          method: 'POST',
          headers: { 'Idempotency-Key': state.idempotencyKey },
          body: JSON.stringify({ seccionIds: state.selectedIds, idempotencyKey: state.idempotencyKey }),
        });
        state.showModal = false;
        state.downloadAfterConfirmation = true;
        navigate('/constancia');
      } catch (err) {
        state.showModal = false;
        state.flashError = err.message;
        if (err.code === 'VACANTES_AGOTADAS') {
          const affected = err.details?.issues?.find((issue) => issue.cursoId);
          try {
            const updated = await api('/api/offerings');
            state.courses = updated.data.courses;
            if (affected) {
              const result = await api(`/api/offerings/alternatives?cursoId=${affected.cursoId}&selectedSeccionIds=${state.selectedIds.join(',')}`);
              state.alternatives = result.data.alternatives;
            }
          } catch {
            state.flashError = 'No se pudieron consultar las secciones alternativas.';
          }
        } else if (!err.status || err.status >= 500) {
          try {
            const { status } = await api('/api/enrollments/status');
            if (status.estado === 'CONFIRMADA') {
              navigate('/constancia');
              return;
            }
          } catch {
            state.flashError = 'El estado de tu matrícula está por verificar. Vuelve a consultar tu constancia.';
          }
        }
        render();
      }
    });
  }

  document.getElementById('startIzipayCheckoutBtn')?.addEventListener('click', () => void openIzipayCheckout());
  const simulatorHost = document.getElementById('paymentSimulator');
  if (simulatorHost) {
    void import('/payment-simulator.js').then(module => {
      if (!simulatorHost.isConnected) return;
      disposePaymentSimulator = module.mountPaymentSimulator(simulatorHost, {
        amount: state.payment.monto,
        request: payload => api('/api/payments/simulator/checkout', { method: 'POST', body: JSON.stringify(payload) }),
        onPaid: async result => {
          await loadRouteData();
          if (result.estado === 'RECHAZADO') {
            const badge = document.querySelector('[data-testid="payment-status-badge"]');
            if (badge) badge.textContent = 'RECHAZADO';
          } else render();
        },
      });
    }).catch(() => { if (simulatorHost.isConnected) simulatorHost.textContent = 'No se pudo cargar el formulario. Recarga la página.'; });
  }


  const refreshAdminBtn = document.getElementById('refreshAdminBtn');
  if (refreshAdminBtn) refreshAdminBtn.addEventListener('click', () => void loadRouteData().then(render));

  const toggleFacGridBtn = document.getElementById('toggleFacGridBtn');
  if (toggleFacGridBtn) {
    toggleFacGridBtn.addEventListener('click', () => {
      state.showFacultiesGrid = !state.showFacultiesGrid;
      render();
    });
  }

  document.querySelectorAll('[data-jump-fac]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.admFacultadId = Number(btn.getAttribute('data-jump-fac'));
      state.admEscuelaId = Number(btn.getAttribute('data-jump-esc'));
      state.admPlanId = null;
      state.admSerieFilter = null;
      state.admCourseSearch = '';
      state.showFacultiesGrid = false;
      void loadRouteData().then(render);
    });
  });

  const admFacSel = document.getElementById('admFacultySelect');
  if (admFacSel) {
    admFacSel.addEventListener('change', (ev) => {
      const fId = Number(ev.target.value);
      const fac = state.adminOverview?.facultades.find((f) => f.id === fId);
      state.admFacultadId = fId;
      state.admEscuelaId = fac?.escuelas[0]?.id || 1;
      state.admPlanId = null;
      state.admSerieFilter = null;
      state.admCourseSearch = '';
      void loadRouteData().then(render);
    });
  }

  const admSchSel = document.getElementById('admSchoolSelect');
  if (admSchSel) {
    admSchSel.addEventListener('change', (ev) => {
      state.admEscuelaId = Number(ev.target.value);
      state.admPlanId = null;
      state.admSerieFilter = null;
      state.admCourseSearch = '';
      void loadRouteData().then(render);
    });
  }

  const admPlanSel = document.getElementById('admPlanSelect');
  if (admPlanSel) {
    admPlanSel.addEventListener('change', (ev) => {
      state.admPlanId = Number(ev.target.value);
      state.admSerieFilter = null;
      state.admCourseSearch = '';
      void loadRouteData().then(render);
    });
  }

  const admCourseSearch = document.getElementById('admCourseSearch');
  if (admCourseSearch) {
    admCourseSearch.addEventListener('input', (ev) => {
      state.admCourseSearch = ev.target.value;
      render();
    });
  }
  document.getElementById('admCourseParity')?.addEventListener('change', (event) => {
    state.admCourseParity = event.currentTarget.value;
    if (state.admCourseParity === 'PENDIENTE' && state.admSerieFilter !== null) {
      state.admSerieFilter = null;
      void loadRouteData().then(render);
    } else {
      render();
    }
  });

  const admSecCursoSel = document.getElementById('admSecCurso');
  if (admSecCursoSel) {
    admSecCursoSel.addEventListener('change', (ev) => {
      state.admSecSelectedCursoId = Number(ev.target.value);
    });
  }

  document.querySelectorAll('[data-adm-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.admActiveTab = btn.getAttribute('data-adm-tab') || 'secciones';
      if (state.admActiveTab === 'turnos' && !state.admTurns.saving) {
        void loadAdminWindows().then(render);
      }
      render();
    });
  });

  document.getElementById('refreshAdminTurns')?.addEventListener('click', () => {
    state.admTurns.draft = null;
    state.admTurns.notice = null;
    void loadAdminWindows().then(render);
    render();
  });
  document.getElementById('adminTurnPeriod')?.addEventListener('change', (event) => {
    state.admTurns.periodId = Number(event.currentTarget.value);
    state.admTurns.draft = null;
    state.admTurns.notice = null;
    void loadAdminWindows().then(render);
    render();
  });
  for (const [id, key] of [['adminTurnCohort', 'cohort'], ['adminTurnCondition', 'condition']]) {
    document.getElementById(id)?.addEventListener('change', (event) => {
      state.admTurns[key] = event.currentTarget.value;
      state.admTurns.draft = null;
      state.admTurns.notice = null;
      render();
      document.getElementById(id)?.focus();
    });
  }
  document.querySelectorAll('[data-edit-window]').forEach(button => button.addEventListener('click', () => {
    const turns = state.admTurns;
    if (turns.saving) return;
    const item = turns.windows?.find(w => w.id === Number(button.dataset.editWindow));
    if (!item) return;
    turns.cohort = item.cohorte;
    turns.condition = item.condicionAcademica;
    turns.draft = null;
    turns.notice = null;
    render();
    document.querySelector('#adminTurnForm input[name="inicio"]')?.focus();
  }));
  document.querySelectorAll('[data-toggle-window]').forEach(button => button.addEventListener('click', async () => {
    const turns = state.admTurns;
    if (turns.saving) return;
    const item = turns.windows?.find(w => w.id === Number(button.dataset.toggleWindow));
    if (!item) return;
    turns.saving = true;
    turns.notice = null;
    render();
    try {
      await api(`/api/admin/windows/${item.id}/enabled`, {
        method: 'PUT', body: JSON.stringify({ habilitadaOti: !item.habilitadaOti }),
      });
      turns.draft = null;
      turns.notice = { error: false, text: item.habilitadaOti
        ? 'Turno desactivado. Las matrículas confirmadas se conservan.'
        : 'Turno activado. Se respetarán las fechas programadas.' };
      await loadAdminWindows();
    } catch(error) {
      turns.notice = { error: true, text: error.message };
    } finally {
      turns.saving = false;
      render();
    }
  }));
  document.getElementById('adminTurnForm')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const turns = state.admTurns;
    if (turns.saving) return;
    const data = new FormData(event.currentTarget);
    turns.draft = { start: String(data.get('inicio')), end: String(data.get('cierre')), enabled: data.has('habilitada') };
    const start = toLimaIso(turns.draft.start);
    const end = toLimaIso(turns.draft.end);
    if (!(Date.parse(start) < Date.parse(end))) {
      turns.notice = { error: true, text: 'El inicio debe ser anterior al cierre.' };
      render();
      return;
    }
    turns.saving = true;
    turns.notice = null;
    render();
    try {
      await api('/api/admin/windows', {
        method: 'PUT',
        body: JSON.stringify({
          periodoId: turns.periodId,
          cohorte: turns.cohort,
          condicionAcademica: turns.condition,
          inicioIso: start,
          cierreIso: end,
          habilitadaOti: turns.draft.enabled,
        }),
      });
      turns.draft = null;
      turns.notice = { error: false, text: 'Turno guardado.' };
      await loadAdminWindows();
    } catch (error) {
      turns.notice = { error: true, text: error.message };
    } finally {
      turns.saving = false;
      render();
    }
  });

  document.querySelectorAll('[data-cycle-course]').forEach((form) => {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const ciclo = Number(new FormData(form).get('ciclo'));
      const planId = Number(form.dataset.plan);
      if (planId !== state.admPlanId || !window.confirm(`¿Confirmar el ciclo ${ciclo} de ${form.dataset.label} según el plan oficial? Esta acción no se puede repetir.`)) return;
      form.querySelector('button').disabled = true;
      state.flashSuccess = state.flashError = '';
      try {
        await api('/api/admin/courses/confirm-cycle', {
          method: 'POST', body: JSON.stringify({ planId, cursoId: Number(form.dataset.cycleCourse), ciclo }),
        });
        state.flashSuccess = `${form.dataset.label} pasó al ciclo ${ciclo}.`;
        await loadRouteData();
      } catch (err) {
        state.flashError = err.message;
      }
      render();
    });
  });

  document.querySelectorAll('[data-pick-course]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.admSecSelectedCursoId = Number(btn.getAttribute('data-pick-course'));
      state.admActiveTab = 'secciones';
      render();
      const formEl = document.getElementById('adminCreateSectionForm');
      if (formEl) formEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  });

  document.querySelectorAll('[data-adm-serie]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const raw = btn.getAttribute('data-adm-serie');
      state.admSerieFilter = raw ? Number(raw) : null;
      void loadRouteData().then(render);
    });
  });

  document.querySelectorAll('[data-add-cap]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        const id = Number(btn.getAttribute('data-add-cap'));
        const cur = Number(btn.getAttribute('data-cur-cap'));
        const reason = window.prompt('Motivo de la ampliación de vacantes');
        if (reason === null) return;
        await api(`/api/admin/sections/${id}/expand`, {
          method: 'POST',
          body: JSON.stringify({
            incremento: 5,
            expectedCapacidad: cur,
            motivo: reason,
          }),
        });
        state.flashSuccess = `Capacidad ampliada a ${cur + 5} vacantes (auditada con motivo y caché invalidada).`;
        await loadRouteData();
        render();
      } catch (err) {
        state.flashError = err.message;
        render();
      }
    });
  });

  const prepareBlockBtn = document.getElementById('admPrepareBlockBtn');
  if (prepareBlockBtn) {
    prepareBlockBtn.addEventListener('click', async () => {
      try {
        const curFac = state.adminOverview?.facultades.find((f) => f.id === state.admFacultadId);
        const curSchool = curFac?.escuelas.find((e) => e.id === state.admEscuelaId);
        const maxSerie = curSchool?.serieMaxima || 500;
        const cohorte = document.getElementById('admBlockCohorte')?.value || 'REGULAR';
        const series =
          cohorte === 'INGRESANTE'
            ? [100]
            : state.admSerieFilter
              ? [state.admSerieFilter]
              : [100, 200, 300, 400, 500, 600, 700].filter((s) => s <= maxSerie);
        const res = await api('/api/admin/offer-blocks/prepare', {
          method: 'POST',
          body: JSON.stringify({
            escuelaId: state.admEscuelaId,
            planId: state.admPlanId || curSchool?.planActivoId || 1,
            series,
            cohorte,
            capacidadInicialA: Number(document.getElementById('admBlockCapA')?.value || 30),
            capacidadInicialB: Number(document.getElementById('admBlockCapB')?.value || 30),
          }),
        });
        state.flashSuccess = `Bloque preparado: ${res.data.cursosPreparados} curso(s), ${res.data.seccionesAseguradas} secciones A/B listas.`;
        await loadRouteData();
        render();
      } catch (err) {
        state.flashError = err.message;
        render();
      }
    });
  }

  const publishBlockBtn = document.getElementById('admPublishBlockBtn');
  if (publishBlockBtn) {
    publishBlockBtn.addEventListener('click', async () => {
      try {
        const curFac = state.adminOverview?.facultades.find((f) => f.id === state.admFacultadId);
        const curSchool = curFac?.escuelas.find((e) => e.id === state.admEscuelaId);
        const maxSerie = curSchool?.serieMaxima || 500;
        const cohorte = document.getElementById('admBlockCohorte')?.value || 'REGULAR';
        const series =
          cohorte === 'INGRESANTE'
            ? [100]
            : state.admSerieFilter
              ? [state.admSerieFilter]
              : [100, 200, 300, 400, 500, 600, 700].filter((s) => s <= maxSerie);
        const res = await api('/api/admin/offer-blocks/publish', {
          method: 'POST',
          body: JSON.stringify({
            escuelaId: state.admEscuelaId,
            planId: state.admPlanId || curSchool?.planActivoId || 1,
            series,
            cohorte,
          }),
        });
        state.flashSuccess = `Matrícula habilitada en bloque (${res.data.escuelaCodigo}): series ${res.data.seriesPublicadas.join(', ')} (${res.data.totalSeccionesPublicadas} secciones).`;
        await loadRouteData();
        render();
      } catch (err) {
        state.flashError = err.message;
        render();
      }
    });
  }

  document.querySelectorAll('[data-adm-pay]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        const id = Number(btn.getAttribute('data-adm-pay'));
        const estado = btn.getAttribute('data-adm-estado');
        await api(`/api/admin/payments/${id}`, { method: 'PATCH', body: JSON.stringify({ estado }) });
        state.flashSuccess = `Pago #${id} actualizado a ${estado}.`;
        await loadRouteData();
        render();
      } catch (err) {
        state.flashError = err.message;
        render();
      }
    });
  });

  const createSectionForm = document.getElementById('adminCreateSectionForm');
  if (createSectionForm) {
    createSectionForm.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      try {
        const aula = document.getElementById('admSecAula').value;
        await api('/api/admin/sections', {
          method: 'POST',
          body: JSON.stringify({
            cursoId: Number(document.getElementById('admSecCurso').value),
            escuelaId: state.admEscuelaId,
            codigoSeccion: document.getElementById('admSecCode').value,
            docente: document.getElementById('admSecDocente').value,
            aula,
            capacidadMaxima: Number(document.getElementById('admSecCap').value),
            horarios: [
              {
                diaSemana: document.getElementById('admSecDia').value,
                horaInicio: document.getElementById('admSecInicio').value,
                horaFin: document.getElementById('admSecFin').value,
                tipoSesion: document.getElementById('admSecTipo').value,
                aulaDetalle: aula,
              },
            ],
          }),
        });
        state.flashSuccess = 'Sección y horario registrados.';
        await loadRouteData();
        render();
      } catch (err) {
        state.flashError = err.message;
        render();
      }
    });
  }
}

void loadRouteData().then(render);
