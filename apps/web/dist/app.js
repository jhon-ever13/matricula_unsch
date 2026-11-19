// Sistema de Matrícula UNSCH — Portal Institucional & Flujo Completo
const TOKEN_KEY = 'unsch_auth_token';

const state = {
  route: window.location.pathname || '/',
  token: localStorage.getItem(TOKEN_KEY),
  user: null,
  profile: null,
  payment: null,
  receipt: null,
  portalStats: null,
  courses: [],
  selectedIds: [],
  search: '',
  cicloFilter: 'ALL',
  activeTab: 'pregrado',
  serviceSearch: '',
  showPass: false,
  loginIdentifier: '202100452',
  loginPassword: 'Unsch2025!',
  adminOverview: null,
  admFacultadId: 1,
  admEscuelaId: 1,
  admPlanId: null,
  admSerieFilter: null,
  admCourseSearch: '',
  admSecSelectedCursoId: null,
  showFacultiesGrid: false,
  flashError: null,
  flashSuccess: null,
  infoNotice: null,
  showModal: false,
  showIzipayModal: false,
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
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || 'Error en la solicitud.');
  return data;
}

function parseMinutes(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function evaluateLocalSelection(sections) {
  const approved = new Set(state.profile?.aprobadosCursoIds || []);
  const conflicts = [];
  const issues = [];
  const paymentStatus = state.payment?.estado || 'PENDIENTE';
  if (paymentStatus !== 'APROBADO') {
    issues.push(`El requisito de pago está en estado ${paymentStatus}. Debe estar APROBADO.`);
  }
  if (sections.length === 0) issues.push('Selecciona al menos una sección para confirmar.');

  const creditsByCourse = new Map();
  for (const s of sections) {
    if (!creditsByCourse.has(s.cursoId)) creditsByCourse.set(s.cursoId, s.creditos);
    if (s.vacantesDisponibles <= 0) issues.push(`Sección ${s.cursoCodigo} ${s.codigoSeccion} sin vacantes.`);
    if (!s.cumplePrerrequisitos) issues.push(`Prerrequisito pendiente para ${s.cursoCodigo}.`);
  }
  const totalCredits = Array.from(creditsByCourse.values()).reduce((a, b) => a + b, 0);
  const maxCredits = state.profile?.creditosMaximos || 22;
  if (totalCredits > maxCredits) issues.push(`Excedes el límite de ${maxCredits} créditos.`);

  for (let i = 0; i < sections.length; i++) {
    for (let j = i + 1; j < sections.length; j++) {
      const a = sections[i];
      const b = sections[j];
      if (a.cursoId === b.cursoId) {
        conflicts.push({ a: a.id, b: b.id, msg: `Curso duplicado: ${a.cursoCodigo}` });
        issues.push(`Curso duplicado: ${a.cursoCodigo}`);
      }
      for (const ha of a.horarios) {
        for (const hb of b.horarios) {
          if (ha.diaSemana === hb.diaSemana) {
            const sa = parseMinutes(ha.horaInicio), ea = parseMinutes(ha.horaFin);
            const sb = parseMinutes(hb.horaInicio), eb = parseMinutes(hb.horaFin);
            if (sa < eb && sb < ea) {
              const msg = `Cruce el ${ha.diaSemana} entre ${a.cursoCodigo} (${ha.horaInicio}-${ha.horaFin}) y ${b.cursoCodigo} (${hb.horaInicio}-${hb.horaFin}).`;
              conflicts.push({ a: a.id, b: b.id, msg });
              issues.push(msg);
            }
          }
        }
      }
    }
  }
  return { eligible: issues.length === 0, totalCredits, maxCredits, paymentStatus, conflicts, issues, approved };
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
  } catch {
    state.token = null;
    localStorage.removeItem(TOKEN_KEY);
  }
}

async function loadRouteData() {
  await loadSession();
  if (state.route === '/') {
    try {
      const res = await api('/api/public/portal');
      state.portalStats = res.data.estadisticas;
    } catch { /* ignore */ }
  }
  if (!state.user && state.route !== '/') {
    state.route = '/';
    window.history.replaceState({}, '', '/');
    return;
  }
  if (state.route === '/matricula' && state.user?.rol === 'ESTUDIANTE') {
    const res = await api('/api/offerings');
    state.courses = res.data.courses;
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
    if (
      res.data.cursos?.length > 0 &&
      !res.data.cursos.some((c) => c.id === state.admSecSelectedCursoId)
    ) {
      state.admSecSelectedCursoId = res.data.cursos[0].id;
    }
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
            Portal Académico • Semestre 2025-I • Primum Vivere Deinde Philosophari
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
    { path: '/pagos', label: '2. Pago Matrícula', icon: 'payments', done: payOk },
    { path: '/matricula', label: '3. Selección y Horario', icon: 'calendar_view_week', done: hasMat },
    { path: '/constancia', label: '4. Constancia Oficial', icon: 'verified', done: hasMat },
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

function renderScheduleGrid(sections, conflictIds = new Set()) {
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
                  const cls = conflictIds.has(s.id) ? 'block-CONFLICT' : `block-${h.tipoSesion}`;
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
  const services = [
    { name: 'Aula Virtual', sub: 'Plataforma Moodle UNSCH', icon: 'laptop_chromebook', cat: 'pregrado' },
    { name: 'Intranet', sub: 'Historial y Notas', icon: 'devices', cat: 'pregrado', route: '/estudiante' },
    { name: 'Matrícula', sub: 'Inscripción 2025-I', icon: 'assignment_turned_in', cat: 'pregrado', route: '/matricula', featured: true },
    { name: 'Gestión Docente', sub: 'Registro y Asistencia', icon: 'groups', cat: 'pregrado' },
    { name: 'Investigación', sub: 'Proyectos y Repositorio', icon: 'biotech', cat: 'pregrado' },
    { name: 'Tutoría', sub: 'Acompañamiento', icon: 'co_present', cat: 'pregrado' },
    { name: 'Bolsa de Trabajo', sub: 'Pasantías y Prácticas', icon: 'work_history', cat: 'pregrado' },
    { name: 'Trámite Doc.', sub: 'Expedientes virtuales', icon: 'folder_shared', cat: 'pregrado' },
    { name: 'Admisión', sub: 'Convocatorias y CEPRE', icon: 'badge', cat: 'produccion' },
    { name: 'Grados y Títulos', sub: 'Bachiller y Licenciatura', icon: 'school', cat: 'pregrado' },
    { name: 'Bienestar Univ.', sub: 'Salud y Deportes', icon: 'monitor_heart', cat: 'pregrado' },
    { name: 'Comedor Univ.', sub: 'Reserva de Raciones', icon: 'restaurant', cat: 'pregrado' },
    { name: 'Pagos en Línea', sub: 'Validación y Simulador', icon: 'payments', cat: 'administrativa', route: '/pagos' },
    { name: 'Centro de Idiomas', sub: 'Inglés, Quechua, Francés', icon: 'translate', cat: 'produccion' },
    { name: 'Panel OTI', sub: 'Gestión Oferta y Vacantes', icon: 'admin_panel_settings', cat: 'administrativa', route: '/admin' },
    { name: 'Escuela Posgrado', sub: 'Maestrías y Doctorados', icon: 'workspace_premium', cat: 'posgrado' },
  ];

  const q = state.serviceSearch.trim().toLowerCase();
  const visible = services.filter((s) =>
    q ? `${s.name} ${s.sub}`.toLowerCase().includes(q) : state.activeTab === 'pregrado' || s.cat === state.activeTab,
  );

  return `
  <!-- Hero Banner -->
  <section class="relative w-full bg-granate-deep overflow-hidden">
    <div class="absolute inset-0 bg-cover bg-center mix-blend-overlay opacity-30 transform scale-105" style="background-image:url('https://lh3.googleusercontent.com/aida-public/AB6AXuDxxgIXpdzpItfUdGda5hnxT0FddB34FtQMFsjM4DtE7jfzuqN4y5uSiqk_zxDD5ZOFGHiPZIyc6yyKGBger1ZSZY7KIKE0cRd0fHiX-c7frtpXS9J8PBChtkTVo7ieKuCiHw60GSbz--HLy19jc1dRW2aOouGhynETxhGtVAo8klZAeCZx2_ha6yVpfOR0DRBiwn_HP8eaIVOCAx5eUqsEs_1Sme9gmYwkVjHGRg')"></div>
    <img src="/logo-unsch.png" alt="" class="hidden lg:block absolute right-10 -bottom-8 w-64 h-64 object-contain opacity-10 pointer-events-none select-none" />
    <div class="absolute -top-24 -right-24 w-96 h-96 rounded-full bg-secondary-container/15 blur-3xl pointer-events-none"></div>
    <div class="absolute -bottom-20 -left-20 w-80 h-80 rounded-full bg-primary/40 blur-2xl pointer-events-none"></div>

    <div class="relative max-w-7xl mx-auto px-4 lg:px-8 py-10 text-white">
      <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div class="flex flex-col gap-2 max-w-3xl">
          <div class="inline-flex items-center gap-2 self-start px-3 py-1 rounded-full bg-primary-container/90 backdrop-blur-sm shadow-sm border border-white/10">
            <span class="w-2 h-2 rounded-full bg-secondary-container animate-pulse"></span>
            <span class="text-xs text-secondary-fixed tracking-wide font-semibold uppercase">Proceso de Matrícula 2025-I Vigente</span>
            <span class="text-[11px] text-primary-fixed-dim px-1.5 py-0.5 rounded bg-black/25">Fase Regular</span>
          </div>
          <h1 class="text-3xl lg:text-[40px] lg:leading-[48px] font-bold tracking-tight mt-1">
            Portal de Matrícula y Servicios Académicos
          </h1>
          <p class="text-base text-surface-container-high max-w-2xl leading-relaxed">
            Plataforma central unificada para estudiantes, docentes y personal institucional de la Universidad Nacional de San Cristóbal de Huamanga.
          </p>
        </div>

        <div class="hidden md:flex items-center gap-4 p-4 rounded-xl bg-white/10 backdrop-blur-md self-start lg:self-center shadow-lg border border-white/15">
          <div class="w-12 h-12 rounded-lg bg-secondary-container/20 flex items-center justify-center text-secondary-fixed">
            <span class="material-symbols-outlined text-[28px]">verified</span>
          </div>
          <div class="flex flex-col">
            <span class="text-[11px] text-secondary-fixed uppercase tracking-wider font-semibold">Servidores Académicos</span>
            <span class="text-base text-white font-bold">100% Operativo</span>
            <span class="text-[11px] text-surface-variant tabular-nums">${
              state.portalStats
                ? `${state.portalStats.totalSecciones} secciones • ${state.portalStats.vacantesDisponibles} cupos disp.`
                : 'Conexión cifrada institucional'
            }</span>
          </div>
        </div>
      </div>
    </div>
  </section>

  <!-- Main Two-Column Content -->
  <section id="servicios" class="max-w-7xl mx-auto px-4 lg:px-8 py-9 w-full">
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <!-- LEFT COLUMN (4 Cols): Login + Helpdesk -->
      <div class="lg:col-span-4 w-full flex flex-col gap-6 lg:sticky lg:top-24">
        <div class="card-elevated p-6 shadow-xl relative overflow-hidden">
          <div class="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-primary via-secondary to-primary"></div>

          <div class="flex flex-col items-center text-center mt-1 mb-5">
            <div class="w-24 h-24 mb-3 p-2 rounded-full bg-surface-container-low border border-surface-border flex items-center justify-center shadow-inner">
              ${logoHtml('w-full h-full object-contain drop-shadow-sm')}
            </div>
            <span class="text-[11px] text-on-surface-variant uppercase tracking-widest font-bold">UNSCH • Fundada 1677</span>
            <h2 class="text-xl text-primary font-bold mt-0.5">Acceso Institucional</h2>
            <p class="text-xs text-on-surface-variant mt-1">
              Ingresa tus credenciales únicas para acceder a tus asignaturas y constancias.
            </p>
          </div>

          ${state.flashError ? `<div role="alert" class="mb-4 p-3 rounded-lg bg-unsch-alert-bg border border-unsch-alert text-state-danger text-xs font-semibold">${esc(state.flashError)}</div>` : ''}
          ${state.infoNotice ? `<div class="mb-4 p-3 rounded-lg bg-unsch-amber-bg border border-unsch-amber text-state-warning text-xs font-medium">${esc(state.infoNotice)}</div>` : ''}

          ${
            state.user
              ? `<div class="flex flex-col gap-3 p-4 rounded-xl bg-unsch-success-bg border border-unsch-success text-center">
                  <p class="text-sm font-bold text-state-success">Sesión activa: ${esc(state.user.nombreCompleto)}</p>
                  <button type="button" data-nav="${state.user.rol === 'ADMIN' ? '/admin' : '/estudiante'}" class="w-full h-11 rounded-lg bg-primary-container hover:bg-granate-hover text-white font-semibold text-sm transition-colors">
                    Ir a mi Panel (${state.user.rol === 'ADMIN' ? 'Administrador' : 'Estudiante'})
                  </button>
                </div>`
              : `<form id="loginForm" class="flex flex-col gap-4">
                  <div class="flex flex-col gap-1.5">
                    <label class="text-sm text-on-surface font-semibold flex justify-between" for="unsch-user">
                      <span>Código / Usuario</span>
                      <span class="text-on-surface-variant text-[11px] font-normal">Ej. 202100452</span>
                    </label>
                    <div class="relative flex items-center">
                      <span class="material-symbols-outlined absolute left-3 text-on-surface-variant text-[20px] pointer-events-none">badge</span>
                      <input id="unsch-user" type="text" value="${esc(state.loginIdentifier)}" required placeholder="Código de estudiante o DNI" class="w-full h-11 pl-10 pr-3 rounded-lg bg-surface-container-low border border-surface-border text-on-surface text-sm focus:outline-none focus:bg-white focus:ring-2 focus:ring-primary-container" />
                    </div>
                  </div>

                  <div class="flex flex-col gap-1.5">
                    <div class="flex items-center justify-between">
                      <label class="text-sm text-on-surface font-semibold" for="unsch-pass">Contraseña</label>
                      <span class="text-[11px] text-text-muted">Demo: Unsch2025!</span>
                    </div>
                    <div class="relative flex items-center">
                      <span class="material-symbols-outlined absolute left-3 text-on-surface-variant text-[20px] pointer-events-none">lock</span>
                      <input id="unsch-pass" type="${state.showPass ? 'text' : 'password'}" value="${esc(state.loginPassword)}" required placeholder="••••••••••••" class="w-full h-11 pl-10 pr-10 rounded-lg bg-surface-container-low border border-surface-border text-on-surface text-sm focus:outline-none focus:bg-white focus:ring-2 focus:ring-primary-container" />
                      <button id="togglePassBtn" type="button" aria-label="Mostrar u ocultar contraseña" class="absolute right-3 text-on-surface-variant hover:text-on-surface">
                        <span class="material-symbols-outlined text-[20px]">${state.showPass ? 'visibility_off' : 'visibility'}</span>
                      </button>
                    </div>
                  </div>

                  <button type="submit" class="w-full h-11 rounded-lg bg-primary-container hover:bg-granate-hover text-white font-semibold text-sm shadow-md hover:shadow-lg transition-all flex items-center justify-center gap-1.5">
                    <span>Ingresar al Sistema</span>
                    <span class="material-symbols-outlined text-[18px]">arrow_forward</span>
                  </button>

                  <div class="relative my-1 flex items-center justify-center">
                    <div class="w-full h-px bg-surface-container-highest"></div>
                    <span class="absolute bg-white px-3 text-[11px] text-on-surface-variant uppercase tracking-wider">o ingresa con</span>
                  </div>

                  <button id="googleDemoBtn" type="button" class="w-full h-10 rounded-lg bg-surface-container-low hover:bg-surface-container-high border border-surface-border text-on-surface font-semibold text-xs flex items-center justify-center gap-2 transition-colors">
                    <span class="material-symbols-outlined text-[18px] text-primary">account_circle</span>
                    <span>Google Workspace (@unsch.edu.pe)</span>
                  </button>

                  <div class="pt-3 border-t border-surface-border">
                    <p class="text-[11px] text-text-muted font-bold uppercase tracking-wider mb-2">
                      Cuentas rápidas de prueba (Unsch2025!)
                    </p>
                    <div class="grid grid-cols-1 gap-1.5">
                      ${[
                        { id: '202100452', label: 'Alumno Regular (202100452)', hint: 'Pago APROBADO • 22 cr.', icon: 'school' },
                        { id: '202001108', label: 'Tercio Superior (202001108)', hint: 'Prom. 15.80 • 26 cr.', icon: 'workspace_premium' },
                        { id: '202200890', label: 'Pago Pendiente (202200890)', hint: 'Simular pago en /pagos', icon: 'payments' },
                        { id: 'admin.oti', label: 'Admin OTI (admin.oti)', hint: 'Oferta, vacantes y auditoría', icon: 'admin_panel_settings' },
                      ]
                        .map(
                          (a) => `<div class="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-surface-container-low border border-surface-border text-xs">
                            <button type="button" data-demo="${a.id}" class="text-left flex items-center gap-2 flex-1 min-w-0 hover:text-primary">
                              <span class="material-symbols-outlined text-[16px] text-primary">${a.icon}</span>
                              <div class="truncate">
                                <div class="font-semibold text-text-main truncate">${a.label}</div>
                                <div class="text-[10px] text-text-muted">${a.hint}</div>
                              </div>
                            </button>
                            <button type="button" data-quick-login="${a.id}" class="px-2 py-1 rounded bg-primary/10 hover:bg-primary-container hover:text-white text-primary text-[11px] font-bold transition-colors">
                              Entrar
                            </button>
                          </div>`,
                        )
                        .join('')}
                    </div>
                  </div>
                </form>`
          }
        </div>

        <div id="ayuda-oti" class="rounded-xl p-4 bg-surface-container-low border border-surface-border shadow-sm flex flex-col gap-2">
          <div class="flex items-start gap-2.5">
            <div class="w-9 h-9 rounded-lg bg-primary-container text-secondary-fixed flex items-center justify-center flex-shrink-0">
              <span class="material-symbols-outlined text-[20px]">support_agent</span>
            </div>
            <div>
              <div class="text-sm font-bold text-on-surface">Mesa de Ayuda OTI</div>
              <div class="text-[11px] text-on-surface-variant">Atención continua: 08:00 - 18:00 h</div>
            </div>
          </div>
          <p class="text-xs text-on-surface-variant m-0">
            Si presentas inconvenientes con tu usuario o validación de requisitos, contáctanos por soporte técnico.
          </p>
          <div class="flex items-center justify-between pt-1">
            <span class="text-xs font-semibold text-primary">oti@unsch.edu.pe</span>
            <span class="text-[11px] text-state-success font-semibold flex items-center gap-1">
              <span class="w-1.5 h-1.5 rounded-full bg-state-success"></span> En línea
            </span>
          </div>
        </div>
      </div>

      <!-- RIGHT COLUMN (8 Cols): Services Matrix -->
      <div class="lg:col-span-8 w-full flex flex-col gap-6">
        <div class="card-elevated p-2.5 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div class="flex items-center gap-1 bg-surface-container-low p-1 rounded-lg w-full sm:w-auto overflow-x-auto">
            ${[
              ['pregrado', 'Pregrado'],
              ['produccion', 'Centros de Producción'],
              ['administrativa', 'Gestión Administrativa'],
              ['posgrado', 'Posgrado'],
            ]
              .map(
                ([id, label]) => `<button type="button" data-tab="${id}" class="px-3.5 py-1.5 rounded-md text-xs sm:text-sm whitespace-nowrap transition-all ${
                  state.activeTab === id
                    ? 'bg-primary text-white font-semibold shadow-sm'
                    : 'text-on-surface-variant hover:text-on-surface font-medium'
                }">${label}</button>`,
              )
              .join('')}
          </div>

          <div class="relative w-full sm:w-64 flex items-center">
            <span class="material-symbols-outlined absolute left-3 text-on-surface-variant text-[18px] pointer-events-none">search</span>
            <input id="serviceSearch" type="text" value="${esc(state.serviceSearch)}" placeholder="Buscar trámite o módulo..." class="w-full h-9 pl-9 pr-3 rounded-lg bg-surface-container-low border border-surface-border text-xs text-on-surface focus:outline-none focus:bg-white focus:ring-2 focus:ring-primary-container" />
          </div>
        </div>

        <div class="bg-gradient-to-r from-primary-container via-granate-deep to-primary text-white rounded-xl p-4 shadow-md flex flex-col md:flex-row items-center justify-between gap-4">
          <div class="flex items-center gap-4">
            <div class="w-12 h-12 rounded-xl bg-secondary-container/20 flex items-center justify-center flex-shrink-0 text-secondary-fixed">
              <span class="material-symbols-outlined text-[28px]">how_to_reg</span>
            </div>
            <div>
              <div class="flex items-center gap-2">
                <span class="text-base font-bold">Matrícula Académica 2025-I</span>
                <span class="px-2 py-0.5 rounded-full text-[11px] bg-secondary-container text-on-secondary-container font-bold">¡EN CURSO!</span>
              </div>
              <p class="text-xs text-surface-container-high m-0 mt-0.5">
                Revisa tu turno de inscripción, valida asignaturas prerrequisito y descarga tu ficha electrónica.
              </p>
            </div>
          </div>
          <button type="button" data-nav="${state.user ? (state.user.rol === 'ADMIN' ? '/admin' : '/matricula') : '/'}" class="px-4 py-2 rounded-lg bg-secondary-container hover:bg-gold-light text-on-secondary-container font-bold text-sm whitespace-nowrap shadow-sm transition-colors flex items-center gap-1 self-start md:self-auto">
            <span>Iniciar Matrícula</span>
            <span class="material-symbols-outlined text-[18px]">open_in_new</span>
          </button>
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
          ${visible
            .map(
              (s) => `<button type="button" ${s.route ? `data-nav="${s.route}"` : `data-service-info="${esc(s.name)}"`} class="group bg-white hover:bg-surface-bright rounded-xl p-4 flex flex-col items-center text-center border ${
                s.featured
                  ? 'border-secondary-container shadow-md hover:shadow-xl ring-1 ring-secondary-container/50'
                  : 'border-surface-border shadow-sm hover:shadow-lg'
              } transition-all duration-200 hover:-translate-y-1 relative">
                ${s.featured ? '<span class="absolute top-2 right-2 px-1.5 py-0.5 rounded text-[10px] font-bold bg-secondary-container text-on-secondary-container">ACTIVO</span>' : ''}
                <div class="w-14 h-14 rounded-2xl flex items-center justify-center mb-2.5 transition-colors ${
                  s.featured
                    ? 'bg-secondary-container/25 text-secondary'
                    : 'bg-primary/5 group-hover:bg-primary/10 text-primary'
                }">
                  <span class="material-symbols-outlined text-[32px]">${s.icon}</span>
                </div>
                <span class="text-sm font-semibold ${s.featured ? 'text-primary font-bold' : 'text-on-surface group-hover:text-primary'}">${esc(s.name)}</span>
                <span class="text-[11px] text-on-surface-variant mt-1">${esc(s.sub)}</span>
              </button>`,
            )
            .join('')}
        </div>
      </div>
    </div>
  </section>

  <!-- Schedule & Guides -->
  <section id="cronograma" class="w-full bg-surface-container-low py-10 border-t border-surface-border">
    <div class="max-w-7xl mx-auto px-4 lg:px-8 flex flex-col gap-6">
      <div class="flex flex-col md:flex-row md:items-end justify-between gap-2">
        <div>
          <span class="text-[11px] text-primary uppercase font-bold tracking-widest">Cronograma de Inscripción</span>
          <h2 class="text-2xl text-on-surface font-bold m-0">Turnos de Matrícula 2025-I</h2>
          <p class="text-sm text-on-surface-variant m-0 mt-1">Conoce el horario y fecha asignada para tu turno según el promedio ponderado semestral.</p>
        </div>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div class="card-elevated p-6 flex flex-col justify-between relative overflow-hidden">
          <div class="absolute top-0 left-0 right-0 h-1 bg-secondary"></div>
          <div>
            <div class="flex items-center justify-between mb-2">
              <span class="px-2 py-0.5 rounded text-[11px] font-bold bg-secondary-fixed text-on-secondary-fixed">GRUPO DE EXCELENCIA</span>
              <span class="text-xs text-state-success font-bold flex items-center gap-1"><span class="material-symbols-outlined text-[16px]">check_circle</span> Finalizado</span>
            </div>
            <h3 class="text-base font-bold text-on-surface">Ponderados Altos y Primeros Puestos</h3>
            <p class="text-xs text-on-surface-variant mt-1">Estudiantes con promedio ≥ 14.50 y deportistas calificados (hasta 26 cr.).</p>
          </div>
          <div class="mt-4 bg-surface-container-low p-3 rounded-lg flex items-center justify-between">
            <div><span class="text-[11px] text-on-surface-variant">Fecha</span><p class="text-sm font-bold m-0">17 - 18 Marzo</p></div>
            <div class="text-right"><span class="text-[11px] text-on-surface-variant">Horario</span><p class="text-sm font-bold m-0">08:00 - 23:59 h</p></div>
          </div>
        </div>

        <div class="card-elevated p-6 border-primary/30 flex flex-col justify-between relative overflow-hidden">
          <div class="absolute top-0 left-0 right-0 h-1 bg-primary"></div>
          <div>
            <div class="flex items-center justify-between mb-2">
              <span class="px-2 py-0.5 rounded text-[11px] font-bold bg-primary text-white">TURNO EN CURSO</span>
              <span class="text-xs text-primary font-bold flex items-center gap-1 animate-pulse"><span class="material-symbols-outlined text-[16px]">radio_button_checked</span> Activo hoy</span>
            </div>
            <h3 class="text-base font-bold text-primary">Estudiantes Regulares UNSCH</h3>
            <p class="text-xs text-on-surface-variant mt-1">Matrícula por facultades e ingreso correlativo según créditos aprobados.</p>
          </div>
          <div class="mt-4 bg-primary/5 p-3 rounded-lg flex items-center justify-between">
            <div><span class="text-[11px] text-on-surface-variant">Fecha</span><p class="text-sm font-bold text-primary m-0">19 - 22 Marzo</p></div>
            <div class="text-right"><span class="text-[11px] text-on-surface-variant">Horario</span><p class="text-sm font-bold text-primary m-0">Según Cita Web</p></div>
          </div>
        </div>

        <div class="card-elevated p-6 flex flex-col justify-between relative overflow-hidden">
          <div class="absolute top-0 left-0 right-0 h-1 bg-surface-variant"></div>
          <div>
            <div class="flex items-center justify-between mb-2">
              <span class="px-2 py-0.5 rounded text-[11px] font-bold bg-surface-container-high text-on-surface-variant">PRÓXIMA FASE</span>
              <span class="text-xs text-on-surface-variant font-semibold">Pendiente</span>
            </div>
            <h3 class="text-base font-bold text-on-surface">Extemporánea y Rectificaciones</h3>
            <p class="text-xs text-on-surface-variant mt-1">Modificación de asignaturas, desmatriculación y casos especiales autorizados.</p>
          </div>
          <div class="mt-4 bg-surface-container-low p-3 rounded-lg flex items-center justify-between">
            <div><span class="text-[11px] text-on-surface-variant">Fecha</span><p class="text-sm font-bold m-0">24 - 26 Marzo</p></div>
            <div class="text-right"><span class="text-[11px] text-on-surface-variant">Horario</span><p class="text-sm font-bold m-0">08:30 - 16:00 h</p></div>
          </div>
        </div>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div class="p-4 bg-white rounded-xl border border-surface-border flex items-center gap-4 shadow-sm">
          <div class="w-12 h-12 rounded-lg bg-primary/10 text-primary flex items-center justify-center flex-shrink-0">
            <span class="material-symbols-outlined text-[24px]">picture_as_pdf</span>
          </div>
          <div class="flex-1 min-w-0">
            <div class="text-sm font-bold text-on-surface truncate">Guía Práctica del Estudiante - Matrícula 2025-I</div>
            <div class="text-[11px] text-on-surface-variant">Reglamento de créditos, prerrequisitos y pagos</div>
          </div>
          <span class="px-3 py-1.5 rounded-lg bg-surface-container text-primary text-xs font-semibold">Manual PDF</span>
        </div>

        <div class="p-4 bg-white rounded-xl border border-surface-border flex items-center gap-4 shadow-sm">
          <div class="w-12 h-12 rounded-lg bg-secondary-container/25 text-secondary flex items-center justify-center flex-shrink-0">
            <span class="material-symbols-outlined text-[24px]">play_circle</span>
          </div>
          <div class="flex-1 min-w-0">
            <div class="text-sm font-bold text-on-surface truncate">Guía Visual: Armado de Horario Sin Cruces</div>
            <div class="text-[11px] text-on-surface-variant">Diferenciación Teoría (Granate), Lab (Azul) y Taller (Verde)</div>
          </div>
          <span class="px-3 py-1.5 rounded-lg bg-surface-container text-secondary text-xs font-semibold">Instructivo</span>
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
            <span class="px-2.5 py-0.5 rounded-full text-xs font-bold bg-primary-container text-secondary-fixed">Semestre 2025-I • Plan ${esc(p.planCodigo)}</span>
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

    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      <div class="card-elevated p-4 flex items-center gap-3">
        <div class="w-11 h-11 rounded-lg bg-primary/10 text-primary flex items-center justify-center"><span class="material-symbols-outlined">badge</span></div>
        <div><div class="text-[11px] font-bold text-text-muted uppercase">Código / DNI</div><div class="text-xl font-bold tabular-nums">${esc(p.codigoEstudiante)}</div><div class="text-[11px] text-text-muted">DNI: ${esc(p.dni)}</div></div>
      </div>
      <div class="card-elevated p-4 flex items-center gap-3">
        <div class="w-11 h-11 rounded-lg bg-secondary-container/25 text-secondary flex items-center justify-center"><span class="material-symbols-outlined">grade</span></div>
        <div><div class="text-[11px] font-bold text-text-muted uppercase">Promedio Ponderado</div><div class="text-xl font-bold text-primary tabular-nums">${p.promedioPonderado.toFixed(2)}</div><div class="text-[11px] text-text-muted">Ciclo ${p.cicloActual}</div></div>
      </div>
      <div class="card-elevated p-4 flex items-center gap-3">
        <div class="w-11 h-11 rounded-lg ${payOk ? 'bg-unsch-success-bg text-state-success' : 'bg-unsch-amber-bg text-state-warning'} flex items-center justify-center"><span class="material-symbols-outlined">payments</span></div>
        <div><div class="text-[11px] font-bold text-text-muted uppercase">Requisito Pago</div><span class="px-2.5 py-0.5 rounded-full text-xs font-bold ${payOk ? 'bg-unsch-success-bg text-state-success' : 'bg-unsch-amber-bg text-state-warning'}">${esc(state.payment?.estado || 'PENDIENTE')}</span></div>
      </div>
      <div class="card-elevated p-4 flex items-center gap-3">
        <div class="w-11 h-11 rounded-lg bg-unsch-lab-bg text-unsch-lab-dark flex items-center justify-center"><span class="material-symbols-outlined">assignment_turned_in</span></div>
        <div><div class="text-[11px] font-bold text-text-muted uppercase">Matrícula 2025-I</div><div>${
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
        <span class="px-3 py-1 rounded-lg bg-surface-container-low text-xs font-bold tabular-nums">${p.aprobadosDetalle.length} cursos aprobados</span>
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

function renderEnrollment() {
  const allSections = state.courses.flatMap((c) => c.secciones);
  const selectedSections = state.selectedIds.map((id) => allSections.find((s) => s.id === id)).filter(Boolean);
  const evalRes = evaluateLocalSelection(selectedSections);
  const conflictSet = new Set();
  for (const c of evalRes.conflicts) { conflictSet.add(c.a); conflictSet.add(c.b); }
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
  <div class="max-w-7xl mx-auto px-4 lg:px-8 py-6 flex flex-col gap-5">
    ${
      state.receipt
        ? `<div class="p-4 rounded-xl bg-unsch-success-bg border border-unsch-success flex flex-wrap justify-between items-center gap-3">
            <span class="text-sm text-state-success font-bold">Ya cuentas con matrícula confirmada (${esc(state.receipt.codigoVerificacion)}) — ${state.receipt.totalCreditos} créditos.</span>
            <button class="px-4 py-2 rounded-lg bg-state-success text-white text-xs font-bold" type="button" data-nav="/constancia">Ver Constancia Oficial</button>
          </div>`
        : ''
    }

    <div class="card-elevated p-4 sticky top-24 z-30 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
      <div class="flex-1 grid grid-cols-1 sm:grid-cols-3 gap-4 items-center">
        <div>
          <div class="flex justify-between text-xs font-bold mb-1">
            <span class="text-text-muted">Créditos Seleccionados</span>
            <span class="tabular-nums">${evalRes.totalCredits} / ${evalRes.maxCredits} cr.</span>
          </div>
          <div class="w-full h-2.5 rounded-full bg-surface-container-high overflow-hidden">
            <div class="h-full ${evalRes.totalCredits > evalRes.maxCredits ? 'bg-unsch-alert' : 'bg-primary-container'} transition-all" style="width:${pct}%"></div>
          </div>
        </div>
        <div>
          <span data-testid="schedule-status-badge" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold ${
            evalRes.conflicts.length === 0 ? 'bg-unsch-success-bg text-state-success' : 'bg-unsch-alert-bg text-state-danger'
          }">
            <span class="material-symbols-outlined text-[16px]">${evalRes.conflicts.length === 0 ? 'check_circle' : 'warning'}</span>
            ${evalRes.conflicts.length === 0 ? '0 Cruces en Horario' : `${evalRes.conflicts.length} Cruce(s) Detectado(s)`}
          </span>
        </div>
        <div class="flex items-center gap-2 text-xs">
          <span class="text-text-muted font-semibold">Pago:</span>
          <span class="px-2.5 py-1 rounded-lg font-bold ${evalRes.paymentStatus === 'APROBADO' ? 'bg-unsch-success-bg text-state-success' : 'bg-unsch-amber-bg text-state-warning'}">${evalRes.paymentStatus}</span>
          ${evalRes.paymentStatus !== 'APROBADO' ? '<a href="/pagos" data-nav="/pagos" class="text-primary font-bold underline">Regularizar</a>' : ''}
        </div>
      </div>

      <button id="openConfirmBtn" type="button" ${state.receipt || selectedSections.length === 0 || !evalRes.eligible ? 'disabled' : ''} class="px-5 py-2.5 rounded-lg bg-primary-container hover:bg-granate-hover disabled:opacity-45 disabled:cursor-not-allowed text-white text-sm font-bold flex items-center justify-center gap-2 shadow-sm">
        <span>Confirmar Matrícula (${selectedSections.length})</span>
        <span class="material-symbols-outlined text-[18px]">task_alt</span>
      </button>
    </div>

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
                  ${blocked ? 'Prerrequisito pendiente' : 'Elegible'}
                </span>
              </div>

              ${
                c.requisitos.length > 0
                  ? `<div class="text-xs text-text-muted mb-2.5">Prerrequisitos: ${c.requisitos.map((r) => `<strong class="${r.cumplido ? 'text-state-success' : 'text-state-danger'}">${esc(r.codigo)} (${r.cumplido ? 'Aprobado' : 'Falta aprobar'})</strong>`).join(', ')}</div>`
                  : ''
              }

              <div class="flex flex-col gap-2">
                ${
                  c.secciones.length === 0
                    ? '<div class="text-xs text-text-muted italic">Sin secciones programadas en 2025-I.</div>'
                    : c.secciones
                        .map((s) => {
                          const sel = state.selectedIds.includes(s.id);
                          const noVac = s.vacantesDisponibles <= 0;
                          const dis = (blocked || noVac || Boolean(state.receipt)) && !sel;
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
                              ${sel ? 'Quitar' : noVac ? 'Sin vacantes' : blocked ? 'Bloqueado' : 'Seleccionar'}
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
        ${renderScheduleGrid(selectedSections, conflictSet)}
      </div>
    </div>

    ${
      state.showModal
        ? `<div class="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
            <div class="bg-white rounded-xl max-w-xl w-full p-6 shadow-2xl border border-surface-border">
              <div class="flex items-center gap-3 mb-2">
                ${logoHtml('h-9 w-9 object-contain')}
                <h2 class="text-lg font-bold text-primary m-0">Resumen Previo de Matrícula 2025-I</h2>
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
                <div class="font-bold text-state-success">✓ 0 cruces de horario • Total ${evalRes.totalCredits} créditos</div>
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
            <span class="text-[11px] font-bold text-primary uppercase tracking-wider">Tesorería Universitaria • Simulador Académico</span>
            <h1 class="text-xl font-bold text-text-main m-0">Estado de Pago — Semestre 2025-I</h1>
          </div>
        </div>
        <span data-testid="payment-status-badge" class="px-3 py-1.5 rounded-full text-xs font-bold self-start ${
          pay?.estado === 'APROBADO' ? 'bg-unsch-success-bg text-state-success' : pay?.estado === 'RECHAZADO' ? 'bg-unsch-alert-bg text-state-danger' : 'bg-unsch-amber-bg text-state-warning'
        }">${esc(pay?.estado || 'PENDIENTE')}</span>
      </div>

      ${state.flashSuccess ? `<div class="mt-4 p-3 rounded-lg bg-unsch-success-bg border border-unsch-success text-state-success text-sm font-semibold">${esc(state.flashSuccess)}</div>` : ''}

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 my-5 text-sm">
        <div class="p-3.5 rounded-lg bg-surface-container-low"><div class="text-xs text-text-muted">Concepto</div><div class="font-semibold">${esc(pay?.concepto || 'Derecho de Matrícula Regular Pregrado 2025-I')}</div></div>
        <div class="p-3.5 rounded-lg bg-surface-container-low"><div class="text-xs text-text-muted">Código Operación</div><div class="font-bold tabular-nums">${esc(pay?.codigoOperacion || '---')}</div></div>
        <div class="p-3.5 rounded-lg bg-surface-container-low"><div class="text-xs text-text-muted">Importe Oficial</div><div class="text-lg font-bold text-primary tabular-nums">S/ ${(pay?.monto ?? 120).toFixed(2)}</div></div>
        <div class="p-3.5 rounded-lg bg-surface-container-low"><div class="text-xs text-text-muted">Pasarela / Adaptador</div><div class="font-semibold">${esc(pay?.pasarela || 'SIMULADOR_BN_IZIPAY')}</div></div>
      </div>

      <div class="pt-4 border-t border-surface-border">
        <p class="text-sm font-bold text-text-main mb-2">Simulador de Estados de Pago (Demostración de Regla Económica)</p>
        <div class="flex flex-wrap gap-2.5">
          <button type="button" data-sim-pay="APROBADO" data-testid="simulate-pay-approved" class="px-4 py-2 rounded-lg bg-state-success text-white text-xs font-bold">Simular Pago APROBADO</button>
          <button type="button" data-sim-pay="PENDIENTE" class="px-4 py-2 rounded-lg bg-unsch-amber text-white text-xs font-bold">Simular PENDIENTE</button>
          <button type="button" data-sim-pay="RECHAZADO" class="px-4 py-2 rounded-lg bg-unsch-alert text-white text-xs font-bold">Simular RECHAZADO</button>
          <button id="openIzipayBtn" type="button" class="px-4 py-2 rounded-lg border border-primary text-primary hover:bg-primary/5 text-xs font-bold">Abrir Checkout Izipay Sandbox</button>
        </div>
      </div>

      ${
        pay?.estado === 'APROBADO'
          ? '<div class="mt-5 flex justify-end"><button type="button" data-nav="/matricula" class="px-5 py-2.5 rounded-lg bg-primary-container hover:bg-granate-hover text-white text-sm font-bold">Continuar a Matrícula →</button></div>'
          : ''
      }
    </div>

    ${
      state.showIzipayModal
        ? `<div class="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
            <div class="bg-white rounded-xl max-w-md w-full p-6 shadow-2xl border border-surface-border">
              <div class="flex items-center justify-between border-b border-surface-border pb-3 mb-4">
                <div><h2 class="text-base font-bold text-primary m-0">Pasarela Izipay Sandbox</h2><p class="text-[11px] text-text-muted m-0">Simulación académica sin cobros reales</p></div>
                <span class="px-2 py-0.5 rounded bg-unsch-amber-bg text-state-warning text-[10px] font-bold">SANDBOX</span>
              </div>
              <div class="space-y-3 text-sm mb-5">
                <div class="p-3 rounded-lg bg-surface-container-low"><div class="text-[11px] text-text-muted">Tarjeta de Prueba</div><div class="font-mono font-bold">4551 •••• •••• 0004</div></div>
                <div class="p-3 rounded-lg bg-surface-container-low"><div class="text-[11px] text-text-muted">Importe</div><div class="font-bold text-primary">S/ 120.00 PEN</div></div>
              </div>
              <div class="flex justify-end gap-2">
                <button id="closeIzipayBtn" type="button" class="px-4 py-2 rounded-lg bg-surface-container text-xs font-semibold">Cancelar</button>
                <button id="confirmIzipayBtn" type="button" class="px-4 py-2 rounded-lg bg-primary-container text-white text-xs font-bold">Autorizar Pago Sandbox</button>
              </div>
            </div>
          </div>`
        : ''
    }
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
        <h1 class="text-xl font-bold text-text-main m-0">Constancia Oficial de Matrícula</h1>
        <p class="text-xs text-text-muted m-0">Documento electrónico verificable — Semestre ${esc(r.periodoCodigo)}</p>
      </div>
      <button type="button" onclick="window.print()" class="px-4 py-2.5 rounded-lg bg-primary-container hover:bg-granate-hover text-white text-sm font-bold flex items-center gap-2">
        <span class="material-symbols-outlined text-[18px]">print</span>
        <span>Imprimir / Guardar PDF</span>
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

function renderAdmin() {
  const ov = state.adminOverview;
  if (!ov) return '<div class="max-w-7xl mx-auto p-8">Cargando Panel OTI...</div>';

  const curFac = ov.facultades.find((f) => f.id === state.admFacultadId) || ov.facultades[0];
  const curSchool = curFac?.escuelas.find((e) => e.id === state.admEscuelaId) || curFac?.escuelas[0];
  const schoolPlans = curSchool?.planes || [];
  const curPlanId = state.admPlanId || curSchool?.planActivoId || 1;
  const curPlanInfo = schoolPlans.find((p) => p.planId === curPlanId) || schoolPlans[0];
  const maxSerie = curSchool?.serieMaxima || 500;
  const allowedSeries = [100, 200, 300, 400, 500, 600, 700].filter((s) => s <= maxSerie);
  const totalEscuelas = ov.facultades.reduce((acc, f) => acc + f.escuelas.length, 0);
  const admCourseQ = state.admCourseSearch.trim().toLowerCase();
  const visiblePlanCourses = ov.cursos.filter(
    (c) => !admCourseQ || `${c.codigo} ${c.nombre}`.toLowerCase().includes(admCourseQ),
  );
  const totalPlans = ov.facultades.reduce(
    (acc, f) => acc + f.escuelas.reduce((a2, e) => a2 + (e.planes?.length || 1), 0),
    0,
  );

  return `
  <div class="max-w-7xl mx-auto px-4 lg:px-8 py-6 flex flex-col gap-6">
    <div class="bg-granate-deep text-white rounded-xl p-6 shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div class="flex items-center gap-4">
        <div class="w-14 h-14 rounded-full bg-white/10 p-1.5 flex items-center justify-center border border-white/20">${logoHtml('w-full h-full object-contain')}</div>
        <div>
          <span class="text-[11px] uppercase tracking-widest text-secondary-fixed font-bold">Oficina de Tecnologías de la Información (OTI) • ${ov.facultades.length} Facultades / ${totalEscuelas} Escuelas / ${totalPlans} Planes</span>
          <h1 class="text-2xl font-bold m-0">Panel Administrador — ${esc(ov.periodo.nombre)}</h1>
        </div>
      </div>
      <div class="flex flex-wrap gap-2">
        <button id="toggleFacGridBtn" type="button" class="px-4 py-2 rounded-lg bg-secondary-container text-on-secondary-container text-xs font-bold">${state.showFacultiesGrid ? 'Ocultar Mapa 9 Facultades' : 'Ver Mapa 9 Facultades'}</button>
        <button id="refreshAdminBtn" type="button" class="px-4 py-2 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-semibold">Refrescar Indicadores</button>
      </div>
    </div>

    ${state.flashSuccess ? `<div class="p-3 rounded-lg bg-unsch-success-bg border border-unsch-success text-state-success text-sm font-semibold">${esc(state.flashSuccess)}</div>` : ''}
    ${state.flashError ? `<div class="p-3 rounded-lg bg-unsch-alert-bg border border-unsch-alert text-state-danger text-sm font-semibold">${esc(state.flashError)}</div>` : ''}

    ${
      state.showFacultiesGrid
        ? `<div class="card-elevated p-5">
            <h2 class="text-base font-bold text-primary m-0 mb-3">Estructura Académica Completa UNSCH (9 Facultades • ${totalEscuelas} Escuelas)</h2>
            <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
              ${ov.facultades
                .map(
                  (f) => `<div class="p-3 rounded-lg border ${f.id === state.admFacultadId ? 'border-primary-container bg-primary/5' : 'border-surface-border bg-surface-container-low/50'}">
                    <div class="flex justify-between items-center mb-1.5">
                      <span class="px-2 py-0.5 rounded bg-primary text-white text-[11px] font-bold">${esc(f.codigo)}</span>
                      <span class="text-[11px] text-text-muted font-semibold">${f.escuelas.length} escuela(s)</span>
                    </div>
                    <div class="text-xs font-bold text-text-main mb-2">${esc(f.nombre)}</div>
                    <div class="flex flex-col gap-1">
                      ${f.escuelas
                        .map(
                          (e) => `<button type="button" data-jump-fac="${f.id}" data-jump-esc="${e.id}" class="text-left text-[11px] px-2 py-1 rounded bg-white border border-surface-border hover:border-primary flex justify-between items-center gap-2">
                            <span class="truncate font-medium">${esc(e.nombre.replace('Escuela Profesional de ', ''))}</span>
                            <span class="font-bold text-primary whitespace-nowrap tabular-nums">${e.totalCursos} asig. • 100–${e.serieMaxima}</span>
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

    <div class="card-elevated p-5 flex flex-col gap-3">
      <div class="flex flex-wrap justify-between items-center gap-2">
        <h2 class="text-base font-bold text-text-main m-0">Explorador Jerárquico UNSCH (Facultad → Escuela → Series)</h2>
        ${curSchool ? `<span class="px-2.5 py-1 rounded-full bg-secondary-fixed text-on-secondary-fixed text-xs font-bold">${esc(curSchool.codigo)} • Plan ${esc(curPlanInfo?.planCodigo || curSchool.planCodigo)} • ${curSchool.duracionAnios} años (Series 100–${curSchool.serieMaxima})</span>` : ''}
      </div>
      <div class="grid grid-cols-1 ${schoolPlans.length > 1 ? 'md:grid-cols-3' : 'md:grid-cols-2'} gap-3">
        <div>
          <label class="text-xs font-semibold text-text-muted block mb-1">1. Facultad (${ov.facultades.length})</label>
          <select id="admFacultySelect" data-testid="admin-faculty-select" class="w-full h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-sm font-medium">
            ${ov.facultades.map((f) => `<option value="${f.id}" ${f.id === curFac?.id ? 'selected' : ''}>${esc(f.codigo)} — ${esc(f.nombre)} (${f.escuelas.length} esc.)</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="text-xs font-semibold text-text-muted block mb-1">2. Escuela Profesional (${curFac?.escuelas.length || 0})</label>
          <select id="admSchoolSelect" data-testid="admin-school-select" class="w-full h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-sm font-medium">
            ${(curFac?.escuelas || []).map((e) => `<option value="${e.id}" ${e.id === curSchool?.id ? 'selected' : ''}>${esc(e.codigo)} — ${esc(e.nombre)} (Series 100–${e.serieMaxima})</option>`).join('')}
          </select>
        </div>
        ${
          schoolPlans.length > 1
            ? `<div>
                <label class="text-xs font-semibold text-text-muted block mb-1">2b. Especialidad / Plan (${schoolPlans.length})</label>
                <select id="admPlanSelect" data-testid="admin-plan-select" class="w-full h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-sm font-medium">
                  ${schoolPlans.map((p) => `<option value="${p.planId}" ${p.planId === curPlanId ? 'selected' : ''}>${esc(p.programaNombre)} (${p.totalCursos} cr./asig.)</option>`).join('')}
                </select>
              </div>`
            : ''
        }
      </div>
      <div class="flex flex-wrap items-center gap-1.5 pt-1">
        <span class="text-xs font-semibold text-text-muted mr-1">3. Filtrar por Serie:</span>
        <button type="button" data-adm-serie="" class="px-3 py-1 rounded-full text-xs font-bold ${state.admSerieFilter === null ? 'bg-primary-container text-white' : 'bg-surface-container-low text-text-muted'}">Todas (100–${maxSerie})</button>
        ${allowedSeries
          .map(
            (s) => `<button type="button" data-adm-serie="${s}" data-testid="admin-series-pill-${s}" class="px-3 py-1 rounded-full text-xs font-bold tabular-nums ${state.admSerieFilter === s ? 'bg-primary-container text-white' : 'bg-surface-container-low text-text-muted'}">Serie ${s}</button>`,
          )
          .join('')}
      </div>
    </div>

    <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
      <div class="card-elevated p-4"><span class="text-xs text-text-muted font-semibold">Matrículas Confirmadas</span><div class="text-2xl font-bold text-primary tabular-nums mt-1">${ov.kpis.totalMatriculados} / ${ov.kpis.totalEstudiantes}</div></div>
      <div class="card-elevated p-4"><span class="text-xs text-text-muted font-semibold">Ocupación Global</span><div class="text-2xl font-bold tabular-nums mt-1">${ov.kpis.vacantesOcupadas} / ${ov.kpis.vacantesTotales}</div></div>
      <div class="card-elevated p-4"><span class="text-xs text-text-muted font-semibold">Cursos / Secciones (${esc(curSchool?.codigo || '')})</span><div class="text-2xl font-bold tabular-nums mt-1">${ov.cursos.length} / ${ov.secciones.length}</div></div>
      <div class="card-elevated p-4"><span class="text-xs text-text-muted font-semibold">Pagos Aprobados</span><div class="text-2xl font-bold text-state-success tabular-nums mt-1">${ov.kpis.pagosAprobados}</div></div>
    </div>

    <form id="adminCreateSectionForm" class="card-elevated p-5 flex flex-col gap-3">
      <div class="flex justify-between items-center">
        <h2 class="text-base font-bold text-text-main m-0">Abrir Nueva Sección</h2>
        <span class="text-xs font-bold text-primary">${esc(curSchool?.codigo || '')} (${ov.cursos.length} asignaturas oficiales cargadas)</span>
      </div>
      <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
        <select id="admSecCurso" class="h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-sm md:col-span-2">
          ${ov.cursos.map((c) => `<option value="${c.id}" ${c.id === state.admSecSelectedCursoId ? 'selected' : ''}>${esc(c.codigo)} (S-${c.serie}) — ${esc(c.nombre)}</option>`).join('')}
        </select>
        <input id="admSecCode" required value="C" placeholder="Sección (ej. C)" class="h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-sm" />
        <input id="admSecCap" type="number" min="1" max="200" value="25" class="h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-sm" />
        <input id="admSecDocente" required value="Dr. Marcos Vega Quispe" placeholder="Docente" class="h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-sm md:col-span-2" />
        <input id="admSecAula" required value="Pab. Sistemas S-310" placeholder="Aula" class="h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-sm" />
        <select id="admSecDia" class="h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-sm">
          ${['LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES', 'SABADO'].map((d) => `<option value="${d}" ${d === 'SABADO' ? 'selected' : ''}>${d}</option>`).join('')}
        </select>
        <div class="flex gap-2">
          <input id="admSecInicio" value="14:00" class="w-1/2 h-10 px-2 rounded-lg bg-surface-container-low border border-surface-border text-sm" />
          <input id="admSecFin" value="16:00" class="w-1/2 h-10 px-2 rounded-lg bg-surface-container-low border border-surface-border text-sm" />
        </div>
        <select id="admSecTipo" class="h-10 px-3 rounded-lg bg-surface-container-low border border-surface-border text-sm">
          ${['TEORIA', 'PRACTICA', 'LABORATORIO', 'TALLER'].map((t) => `<option value="${t}">${t}</option>`).join('')}
        </select>
      </div>
      <button type="submit" ${ov.cursos.length === 0 ? 'disabled' : ''} class="h-10 rounded-lg bg-primary-container hover:bg-granate-hover disabled:opacity-50 text-white text-sm font-bold">Publicar Sección en Oferta</button>
    </form>

    <div class="card-elevated p-5">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
        <div>
          <h2 class="text-base font-bold text-text-main m-0">Plan de Estudios Oficial por Series (${ov.cursos.length} asignaturas)</h2>
          <p class="text-xs text-text-muted m-0">${esc(curPlanInfo?.programaNombre || curSchool?.nombre || '')} • Plan ${esc(curPlanInfo?.planCodigo || curSchool?.planCodigo || '')}</p>
        </div>
        <div class="relative w-full sm:w-72 flex items-center">
          <span class="material-symbols-outlined absolute left-3 text-text-muted text-[18px]">search</span>
          <input id="admCourseSearch" type="text" placeholder="Filtrar sigla o curso del plan..." value="${esc(state.admCourseSearch)}" class="w-full h-9 pl-9 pr-3 rounded-lg bg-surface-container-low border border-surface-border text-xs" />
        </div>
      </div>
      <div class="max-h-80 overflow-y-auto border border-surface-border rounded-lg">
        <table class="w-full text-left border-collapse text-xs">
          <thead class="sticky top-0 bg-surface-container-low border-b border-surface-border z-10">
            <tr>
              <th class="py-2 px-3">Código</th>
              <th class="py-2 px-3">Asignatura</th>
              <th class="py-2 px-3">Serie • Paridad (Ciclo)</th>
              <th class="py-2 px-3 text-center">Créd.</th>
              <th class="py-2 px-3">Tipo</th>
              <th class="py-2 px-3 text-right">Acción</th>
            </tr>
          </thead>
          <tbody>
            ${
              visiblePlanCourses.length === 0
                ? '<tr><td colspan="6" class="py-4 px-3 text-center text-text-muted">No hay asignaturas que coincidan con el filtro.</td></tr>'
                : visiblePlanCourses
                    .map(
                      (c) => `<tr class="border-b border-surface-border/60 hover:bg-surface-container-low/40">
                        <td class="py-2 px-3 font-bold text-primary tabular-nums">${esc(c.codigo)}</td>
                        <td class="py-2 px-3 font-medium">${esc(c.nombre)}</td>
                        <td class="py-2 px-3 tabular-nums">Serie ${c.serie} • ${esc(c.paridadSemestre)} (C${c.ciclo})</td>
                        <td class="py-2 px-3 text-center font-bold tabular-nums">${c.creditos}</td>
                        <td class="py-2 px-3"><span class="px-2 py-0.5 rounded bg-surface-container-low font-semibold">${esc(c.tipo)}</span></td>
                        <td class="py-2 px-3 text-right">
                          <button type="button" data-pick-course="${c.id}" class="px-2.5 py-1 rounded bg-surface-container-high hover:bg-primary hover:text-white font-bold transition-colors">Usar en Sección</button>
                        </td>
                      </tr>`,
                    )
                    .join('')
            }
          </tbody>
        </table>
      </div>
    </div>

    <div class="card-elevated p-5 overflow-x-auto">
      <div class="flex justify-between items-center mb-3">
        <h2 class="text-base font-bold text-text-main m-0">Gestión de Secciones y Vacantes (${esc(curSchool?.nombre || '')})</h2>
        <span class="text-xs font-semibold text-text-muted">${ov.secciones.length} sección(es) mostrada(s)</span>
      </div>
      <table class="w-full text-left border-collapse text-sm">
        <thead>
          <tr class="bg-surface-container-low border-b border-surface-border">
            <th class="py-2 px-3">Curso</th><th class="py-2 px-3">Serie</th><th class="py-2 px-3">Sec.</th><th class="py-2 px-3">Docente</th><th class="py-2 px-3">Ocupadas / Máx.</th><th class="py-2 px-3 text-right">Acciones</th>
          </tr>
        </thead>
        <tbody>
          ${ov.secciones
            .map(
              (s) => `<tr class="border-b border-surface-border/60">
                <td class="py-2 px-3 font-semibold text-primary tabular-nums">${esc(s.cursoCodigo)} — ${esc(s.cursoNombre)}</td>
                <td class="py-2 px-3"><span class="px-2 py-0.5 rounded bg-surface-container-low text-xs font-bold tabular-nums">Serie ${s.serie} • ${esc(s.paridadSemestre)}</span></td>
                <td class="py-2 px-3 font-bold tabular-nums">${esc(s.codigoSeccion)}</td>
                <td class="py-2 px-3 text-text-muted">${esc(s.docente)}</td>
                <td class="py-2 px-3 font-bold tabular-nums">${s.vacantesOcupadas} / ${s.capacidadMaxima}</td>
                <td class="py-2 px-3 text-right">
                  <button type="button" data-add-cap="${s.id}" data-cur-cap="${s.capacidadMaxima}" data-testid="add-vacancies-${esc(s.cursoCodigo)}-${esc(s.codigoSeccion)}" class="px-3 py-1 rounded bg-surface-container-high hover:bg-primary hover:text-white text-xs font-bold transition-colors">+5 Vacantes</button>
                </td>
              </tr>`,
            )
            .join('')}
        </tbody>
      </table>
    </div>

    <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div class="card-elevated p-5 overflow-x-auto">
        <h2 class="text-base font-bold text-text-main mb-3">Control de Pagos</h2>
        <table class="w-full text-left border-collapse text-xs">
          <thead><tr class="bg-surface-container-low border-b border-surface-border"><th class="py-2 px-2">Estudiante</th><th class="py-2 px-2">Estado</th><th class="py-2 px-2 text-right">Cambiar</th></tr></thead>
          <tbody>
            ${ov.pagos
              .map(
                (p) => `<tr class="border-b border-surface-border/60">
                  <td class="py-2 px-2"><strong>${esc(p.codigoEstudiante)}</strong> ${esc(p.nombreEstudiante)}</td>
                  <td class="py-2 px-2 font-bold">${esc(p.estado)}</td>
                  <td class="py-2 px-2 text-right space-x-1">
                    <button type="button" data-adm-pay="${p.id}" data-adm-estado="APROBADO" class="px-2 py-0.5 rounded bg-unsch-success-bg text-state-success font-bold">Aprobar</button>
                    <button type="button" data-adm-pay="${p.id}" data-adm-estado="PENDIENTE" class="px-2 py-0.5 rounded bg-unsch-amber-bg text-state-warning font-bold">Pendiente</button>
                  </td>
                </tr>`,
              )
              .join('')}
          </tbody>
        </table>
      </div>

      <div class="card-elevated p-5">
        <h2 class="text-base font-bold text-text-main mb-3">Bitácora de Auditoría Reciente</h2>
        <div class="max-h-72 overflow-y-auto divide-y divide-surface-border/60 text-xs">
          ${ov.auditoria
            .map(
              (a) => `<div class="py-2 flex items-start justify-between gap-2">
                <div>
                  <span class="font-bold text-text-main">${esc(a.accion)}</span>
                  <span class="text-text-muted">(${esc(a.entidad)} ${esc(a.entidadId || '')})</span>
                  <div class="text-[11px] text-text-muted">Usuario: ${esc(a.username || 'Sistema')} • ${esc(a.createdAt)}</div>
                </div>
                <span class="px-2 py-0.5 rounded font-bold ${a.resultado === 'EXITO' ? 'bg-unsch-success-bg text-state-success' : 'bg-unsch-alert-bg text-state-danger'}">${esc(a.resultado)}</span>
              </div>`,
            )
            .join('')}
        </div>
      </div>
    </div>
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
          <span>Reglamento de Matrícula 2025</span>
          <span>Arquitectura Modular SDD + D1</span>
          <span>Control Atómico de Vacantes</span>
        </div>
        <div class="flex flex-col gap-2">
          <span class="text-sm text-on-surface font-semibold">Periodo Vigente</span>
          <div class="p-3 bg-surface-container rounded-lg border border-surface-border">
            <span class="text-[11px] font-bold text-secondary-container bg-primary px-1.5 py-0.5 rounded">ACTIVO</span>
            <p class="text-xs font-semibold text-on-surface m-0 mt-1">Semestre Académico 2025-I</p>
            <p class="text-[11px] text-on-surface-variant m-0">Ayacucho, Perú</p>
          </div>
        </div>
      </div>
      <div class="mt-6 pt-4 border-t border-surface-border flex flex-col sm:flex-row justify-between items-center gap-2 text-[11px] text-on-surface-variant">
        <span>© 2025 Prototipo Académico UNSCH — Arquitectura de Software.</span>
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
    localStorage.setItem(TOKEN_KEY, res.token);
    navigate(res.user.rol === 'ADMIN' ? '/admin' : '/estudiante');
  } catch (err) {
    state.flashError = err.message;
    render();
  }
}

function render() {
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

  const googleBtn = document.getElementById('googleDemoBtn');
  if (googleBtn) {
    googleBtn.addEventListener('click', () => {
      state.infoNotice = 'En modo demostración académica, utiliza tus credenciales de prueba o los botones de acceso rápido.';
      render();
    });
  }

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

  document.querySelectorAll('[data-demo]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.loginIdentifier = btn.getAttribute('data-demo');
      state.loginPassword = 'Unsch2025!';
      render();
    });
  });

  document.querySelectorAll('[data-quick-login]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-quick-login');
      state.loginIdentifier = id;
      state.loginPassword = 'Unsch2025!';
      await performLogin(id, 'Unsch2025!');
    });
  });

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

  const openConfirmBtn = document.getElementById('openConfirmBtn');
  if (openConfirmBtn) openConfirmBtn.addEventListener('click', () => { state.showModal = true; render(); });
  const cancelConfirmBtn = document.getElementById('cancelConfirmBtn');
  if (cancelConfirmBtn) cancelConfirmBtn.addEventListener('click', () => { state.showModal = false; render(); });

  const finalConfirmBtn = document.getElementById('finalConfirmBtn');
  if (finalConfirmBtn) {
    finalConfirmBtn.addEventListener('click', async () => {
      try {
        await api('/api/enrollments/confirm', {
          method: 'POST',
          body: JSON.stringify({ seccionIds: state.selectedIds, idempotencyKey: state.idempotencyKey }),
        });
        state.showModal = false;
        navigate('/constancia');
      } catch (err) {
        state.showModal = false;
        state.flashError = err.message;
        render();
      }
    });
  }

  document.querySelectorAll('[data-sim-pay]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const estado = btn.getAttribute('data-sim-pay');
      await api('/api/payments/simulate', { method: 'POST', body: JSON.stringify({ estado }) });
      state.flashSuccess = `Estado de pago actualizado a ${estado}.`;
      await loadRouteData();
      render();
    });
  });

  const openIzipayBtn = document.getElementById('openIzipayBtn');
  if (openIzipayBtn) openIzipayBtn.addEventListener('click', () => { state.showIzipayModal = true; render(); });
  const closeIzipayBtn = document.getElementById('closeIzipayBtn');
  if (closeIzipayBtn) closeIzipayBtn.addEventListener('click', () => { state.showIzipayModal = false; render(); });
  const confirmIzipayBtn = document.getElementById('confirmIzipayBtn');
  if (confirmIzipayBtn) {
    confirmIzipayBtn.addEventListener('click', async () => {
      await api('/api/payments/simulate', { method: 'POST', body: JSON.stringify({ estado: 'APROBADO', pasarela: 'IZIPAY_SANDBOX_SIM' }) });
      state.showIzipayModal = false;
      state.flashSuccess = 'Pago autorizado vía adaptador Izipay Sandbox.';
      await loadRouteData();
      render();
    });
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

  const admSecCursoSel = document.getElementById('admSecCurso');
  if (admSecCursoSel) {
    admSecCursoSel.addEventListener('change', (ev) => {
      state.admSecSelectedCursoId = Number(ev.target.value);
    });
  }

  document.querySelectorAll('[data-pick-course]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.admSecSelectedCursoId = Number(btn.getAttribute('data-pick-course'));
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
        await api(`/api/admin/sections/${id}/capacity`, { method: 'PATCH', body: JSON.stringify({ capacidadMaxima: cur + 5 }) });
        state.flashSuccess = `Capacidad ampliada a ${cur + 5} vacantes y caché pública invalidada.`;
        await loadRouteData();
        render();
      } catch (err) {
        state.flashError = err.message;
        render();
      }
    });
  });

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
        state.flashSuccess = 'Sección y horario publicados en la oferta 2025-I.';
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
