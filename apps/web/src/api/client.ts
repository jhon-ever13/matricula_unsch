import type {
  AdminEnrollmentWindow,
  AdminOverview,
  EnrollmentWindowInput,
  EnrollmentReceipt,
  IzipayCheckoutSession,
  OfferingCourse,
  OfferingSection,
  PaymentRecord,
  PaymentStatus,
  PublicPortalInfo,
  StudentProfile,
  UserSession,
  ValidationResult,
} from '../shared.ts';

const TOKEN_STORAGE_KEY = 'unsch_auth_token';

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_STORAGE_KEY, token);
    else localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(path, { ...init, headers });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiError(
      res.status,
      typeof json.code === 'string' ? json.code : 'ERROR_API',
      typeof json.message === 'string' ? json.message : 'Error al procesar solicitud.',
      json.details,
    );
  }
  return json as T;
}

export const apiClient = {
  listPeriods: () => requestJson<{
    periods: Array<{ id: number; codigo: string; nombre: string; estado: string }>;
  }>('/api/admin/periods'),

  createPeriod: (payload: { codigo: string; nombre: string; fechaInicio: string; fechaFin: string }) =>
    requestJson<{ data: { periodId: number } }>('/api/admin/periods', {
      method: 'POST', body: JSON.stringify(payload),
    }),

  setPeriodStatus: (periodId: number, estado: 'ACTIVO' | 'CERRADO') =>
    requestJson<{ ok: true }>(`/api/admin/periods/${periodId}/status`, {
      method: 'PATCH', body: JSON.stringify({ estado }),
    }),

  listEnrollmentWindows: (periodoId: number, signal?: AbortSignal) =>
    requestJson<{ windows: AdminEnrollmentWindow[] }>(`/api/admin/windows?periodoId=${periodoId}`, { signal }),

  setWindowEnabled: (id: number, habilitadaOti: boolean) =>
    requestJson<{ ok: true }>(`/api/admin/windows/${id}/enabled`, {
      method: 'PUT', body: JSON.stringify({ habilitadaOti }),
    }),

  saveEnrollmentWindow: (payload: EnrollmentWindowInput) => requestJson<{ ok: true }>('/api/admin/windows', {
    method: 'PUT', body: JSON.stringify(payload),
  }),

  listOfferBlocks: (periodoId: number, escuelaId: number, planId: number) =>
    requestJson<{ data: Array<{ serie: number; cohorte: string; estado: string }> }>(
      `/api/admin/offer-blocks?periodoId=${periodoId}&escuelaId=${escuelaId}&planId=${planId}`,
    ),

  getPortalPublic: () => requestJson<{ ok: true; data: PublicPortalInfo }>('/api/public/portal'),

  login: (identifier: string, password: string) =>
    requestJson<{
      ok: true;
      token: string;
      user: UserSession;
      profile: StudentProfile | null;
    }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, password }),
    }),

  getMe: () =>
    requestJson<{
      ok: true;
      user: UserSession;
      profile: StudentProfile | null;
      payment: PaymentRecord | null;
      receipt: EnrollmentReceipt | null;
    }>('/api/auth/me'),

  logout: () =>
    requestJson<{ ok: true; revoked: boolean }>('/api/auth/logout', {
      method: 'POST',
    }),

  getOfferings: () =>
    requestJson<{
      ok: true;
      data: {
        periodo: { id: number; codigo: string; nombre: string; fase: string } | null;
        creditosMaximos: number;
        maxElectivosPorPeriodo: number | null;
        turnReason: string | null;
        courses: OfferingCourse[];
        sections: OfferingSection[];
      };
    }>('/api/offerings'),

  getMyPayment: () => requestJson<{ ok: true; payment: PaymentRecord }>('/api/payments/my-status'),

  startIzipayCheckout: (montoEsperado: number) =>
    requestJson<{ ok: true; checkout: IzipayCheckoutSession }>('/api/payments/izipay/checkout', { method: 'POST', body: JSON.stringify({ montoEsperado }) }),

  submitIzipayResult: (payload: { payloadHttp: string; signature: string }) =>
    requestJson<{ ok: true }>('/api/payments/izipay/result', {
      method: 'POST', body: JSON.stringify(payload),
    }),

  simulatePayment: (estado: PaymentStatus, pasarela?: string) =>
    requestJson<{ ok: true; payment: PaymentRecord }>('/api/payments/simulate', {
      method: 'POST',
      body: JSON.stringify({ estado, pasarela }),
    }),

  validateEnrollment: (seccionIds: number[]) =>
    requestJson<{ ok: true; validation: ValidationResult }>('/api/enrollments/validate', {
      method: 'POST',
      body: JSON.stringify({ seccionIds }),
    }),

  confirmEnrollment: (seccionIds: number[], idempotencyKey: string) =>
    requestJson<{ ok: true; idempotentReplay: boolean; receipt: EnrollmentReceipt }>(
      '/api/enrollments/confirm',
      {
        method: 'POST',
        headers: { 'Idempotency-Key': idempotencyKey },
        body: JSON.stringify({ seccionIds, idempotencyKey }),
      },
    ),

  getMyReceipt: () =>
    requestJson<{ ok: true; receipt: EnrollmentReceipt }>('/api/enrollments/my-receipt'),

  getMyTurn: () =>
    requestJson<{
      ok: true;
      turn: {
        periodoCodigo: string;
        zonaHoraria: string;
        grupo: string;
        inicioLima: string | null;
        cierreLima: string | null;
        estadoTurno: 'PREVIO' | 'ABIERTO' | 'CERRADO';
        puedeConfirmar: boolean;
      };
    }>('/api/academic/my-turn'),

  getEnrollmentStatus: () =>
    requestJson<{
      ok: true;
      status: {
        periodoCodigo: string;
        estado: 'CONFIRMADA' | 'SIN_MATRICULA';
        codigoVerificacion: string | null;
        constanciaDisponible: boolean;
      };
    }>('/api/enrollments/status'),

  getEnrollmentDraft: () =>
    requestJson<{
      ok: true;
      draft: {
        exists: boolean;
        seccionIds: number[];
        validSeccionIds: number[];
        unavailableSeccionIds: number[];
        version: number;
      };
    }>('/api/enrollments/draft'),

  saveEnrollmentDraft: (seccionIds: number[], expectedVersion?: number) =>
    requestJson<{ ok: true; draft: { seccionIds: number[]; version: number; updatedAt: string } }>(
      '/api/enrollments/draft',
      {
        method: 'PUT',
        body: JSON.stringify({ seccionIds, expectedVersion }),
      },
    ),

  getAlternativeSections: (cursoId: number, selectedSeccionIds: number[]) =>
    requestJson<{ ok: true; data: { cursoId: number; alternatives: OfferingSection[] } }>(
      `/api/offerings/alternatives?cursoId=${cursoId}&selectedSeccionIds=${selectedSeccionIds.join(',')}`,
    ),

  getAdminOverview: (filters?: {
    facultadId?: number | null;
    escuelaId?: number | null;
    planId?: number | null;
    serie?: number | null;
  }) => {
    const params = new URLSearchParams();
    if (filters?.facultadId) params.set('facultadId', String(filters.facultadId));
    if (filters?.escuelaId) params.set('escuelaId', String(filters.escuelaId));
    if (filters?.planId !== undefined && filters.planId !== null) {
      params.set('planId', String(filters.planId));
    }
    if (filters?.serie) params.set('serie', String(filters.serie));
    const qs = params.toString();
    return requestJson<{ ok: true; data: AdminOverview }>(
      `/api/admin/overview${qs ? `?${qs}` : ''}`,
    );
  },

  confirmCourseCycle: (payload: { planId: number; cursoId: number; ciclo: number }) =>
    requestJson<{ ok: true }>('/api/admin/courses/confirm-cycle', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  createCourse: (payload: {
    codigo: string;
    nombre: string;
    creditos: number;
    serie?: number;
    paridadSemestre?: 'IMPAR' | 'PAR';
    ciclo?: number;
    planId?: number;
    tipo: 'OBLIGATORIO' | 'ELECTIVO';
    horasTeoria: number;
    horasPractica: number;
    horasLaboratorio: number;
  }) =>
    requestJson<{ ok: true; cursoId: number }>('/api/admin/courses', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  createSection: (payload: {
    cursoId: number;
    periodoId?: number;
    escuelaId?: number;
    codigoSeccion: string;
    docente: string;
    aula: string;
    capacidadMaxima: number;
    horarios: Array<{
      diaSemana: string;
      horaInicio: string;
      horaFin: string;
      tipoSesion: string;
      aulaDetalle: string;
    }>;
  }) =>
    requestJson<{ ok: true; seccionId: number }>('/api/admin/sections', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateSectionCapacity: (seccionId: number, capacidadMaxima: number) =>
    requestJson<{ ok: true }>(`/api/admin/sections/${seccionId}/capacity`, {
      method: 'PATCH',
      body: JSON.stringify({ capacidadMaxima }),
    }),

  expandSectionCapacity: (
    seccionId: number,
    payload: { incremento: number; motivo: string; expectedCapacidad?: number; idempotencyKey?: string },
  ) =>
    requestJson<{
      ok: true;
      data: {
        seccionId: number;
        capacidadAnterior: number;
        capacidadMaxima: number;
        vacantesOcupadas: number;
        vacantesDisponibles: number;
      };
    }>(`/api/admin/sections/${seccionId}/expand`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  prepareOfferBlock: (payload: {
    periodoId?: number;
    publicacionExpresaIngresante?: boolean;
    escuelaId: number;
    planId: number;
    series: number[];
    cohorte?: 'REGULAR' | 'INGRESANTE';
    capacidadInicialA?: number;
    capacidadInicialB?: number;
  }) =>
    requestJson<{
      ok: true;
      data: { seriesPreparadas: number[]; cursosPreparados: number; seccionesAseguradas: number };
    }>('/api/admin/offer-blocks/prepare', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  publishOfferBlocks: (payload: {
    periodoId?: number;
    escuelaId: number;
    planId: number;
    series: number[];
    cohorte?: 'REGULAR' | 'INGRESANTE';
  }) =>
    requestJson<{
      ok: true;
      data: { escuelaCodigo: string; seriesPublicadas: number[]; totalSeccionesPublicadas: number };
    }>('/api/admin/offer-blocks/publish', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updatePaymentAdmin: (paymentId: number, estado: PaymentStatus) =>
    requestJson<{ ok: true }>(`/api/admin/payments/${paymentId}`, {
      method: 'PATCH',
      body: JSON.stringify({ estado }),
    }),
};
