import { cycleToSeries, seriesToCycle } from './academic-rules.ts';
import type {
  CourseSeries,
  CourseType,
  DayOfWeek,
  PaymentStatus,
  SemesterParity,
  SessionType,
} from './types.ts';

export type ParseResult<T> = { ok: true; data: T } | { ok: false; error: string };

export interface LoginInput {
  identifier: string;
  password: string;
}

export interface SimulatePaymentInput {
  estado: PaymentStatus;
  pasarela?: string;
}

export interface SelectionInput {
  seccionIds: number[];
}

export interface ConfirmEnrollmentInput {
  seccionIds: number[];
  idempotencyKey: string;
}

export interface CreateCourseInput {
  codigo: string;
  nombre: string;
  creditos: number;
  ciclo: number;
  serie: CourseSeries;
  paridadSemestre: SemesterParity;
  tipo: CourseType;
  horasTeoria: number;
  horasPractica: number;
  horasLaboratorio: number;
  planId: number;
}

export interface ScheduleBlockInput {
  diaSemana: DayOfWeek;
  horaInicio: string;
  horaFin: string;
  tipoSesion: SessionType;
  aulaDetalle: string;
}

export interface CreateSectionInput {
  cursoId: number;
  periodoId?: number;
  escuelaId?: number;
  codigoSeccion: string;
  docente: string;
  aula: string;
  capacidadMaxima: number;
  horarios: ScheduleBlockInput[];
}

export interface UpdateCapacityInput {
  capacidadMaxima: number;
}

const VALID_DAYS = new Set<DayOfWeek>([
  'LUNES',
  'MARTES',
  'MIERCOLES',
  'JUEVES',
  'VIERNES',
  'SABADO',
]);

const VALID_SESSIONS = new Set<SessionType>([
  'TEORIA',
  'PRACTICA',
  'LABORATORIO',
  'TALLER',
]);

const VALID_PAYMENT_STATUS = new Set<PaymentStatus>(['PENDIENTE', 'APROBADO', 'RECHAZADO']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asPositiveIntArray(value: unknown): number[] | null {
  if (!Array.isArray(value)) return null;
  const result: number[] = [];
  for (const item of value) {
    if (typeof item !== 'number' || !Number.isInteger(item) || item <= 0) {
      return null;
    }
    if (!result.includes(item)) {
      result.push(item);
    }
  }
  return result;
}

function isValidTime(value: unknown): value is string {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function validateLoginInput(body: unknown): ParseResult<LoginInput> {
  if (!isRecord(body)) return { ok: false, error: 'Cuerpo JSON inválido.' };
  const identifier = typeof body.identifier === 'string' ? body.identifier.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (identifier.length < 3 || password.length < 4) {
    return { ok: false, error: 'Ingresa tu código/usuario y contraseña válidos.' };
  }
  return { ok: true, data: { identifier, password } };
}

export function validateSimulatePaymentInput(body: unknown): ParseResult<SimulatePaymentInput> {
  if (!isRecord(body)) return { ok: false, error: 'Cuerpo JSON inválido.' };
  const estado = body.estado;
  if (typeof estado !== 'string' || !VALID_PAYMENT_STATUS.has(estado as PaymentStatus)) {
    return { ok: false, error: 'Estado de pago permitido: PENDIENTE, APROBADO o RECHAZADO.' };
  }
  const pasarela = typeof body.pasarela === 'string' && body.pasarela.trim().length > 0
    ? body.pasarela.trim()
    : undefined;
  return { ok: true, data: { estado: estado as PaymentStatus, pasarela } };
}

export function validateSelectionInput(body: unknown): ParseResult<SelectionInput> {
  if (!isRecord(body)) return { ok: false, error: 'Cuerpo JSON inválido.' };
  const seccionIds = asPositiveIntArray(body.seccionIds);
  if (!seccionIds || seccionIds.length === 0) {
    return { ok: false, error: 'Debes seleccionar al menos una sección válida.' };
  }
  return { ok: true, data: { seccionIds } };
}

export function validateConfirmEnrollmentInput(
  body: unknown,
  headerIdempotencyKey?: string | null,
): ParseResult<ConfirmEnrollmentInput> {
  if (!isRecord(body)) return { ok: false, error: 'Cuerpo JSON inválido.' };
  const seccionIds = asPositiveIntArray(body.seccionIds);
  if (!seccionIds || seccionIds.length === 0) {
    return { ok: false, error: 'Debes seleccionar al menos una sección válida para confirmar.' };
  }
  const bodyKey = typeof body.idempotencyKey === 'string' ? body.idempotencyKey.trim() : '';
  const headerKey = typeof headerIdempotencyKey === 'string' ? headerIdempotencyKey.trim() : '';
  if (bodyKey && headerKey && bodyKey !== headerKey) {
    return {
      ok: false,
      error: 'La cabecera Idempotency-Key no coincide con idempotencyKey del cuerpo.',
    };
  }
  const idempotencyKey = bodyKey || headerKey;
  if (idempotencyKey.length < 8 || idempotencyKey.length > 128) {
    return { ok: false, error: 'Falta idempotencyKey válido (8 a 128 caracteres).' };
  }
  return { ok: true, data: { seccionIds, idempotencyKey } };
}

const VALID_SERIES = new Set<number>([100, 200, 300, 400, 500, 600, 700]);

export function validateCreateCourseInput(body: unknown): ParseResult<CreateCourseInput> {
  if (!isRecord(body)) return { ok: false, error: 'Cuerpo JSON inválido.' };
  const codigo = typeof body.codigo === 'string' ? body.codigo.trim().toUpperCase() : '';
  const nombre = typeof body.nombre === 'string' ? body.nombre.trim() : '';
  const creditos = Number(body.creditos);
  const tipo = body.tipo === 'ELECTIVO' ? 'ELECTIVO' : 'OBLIGATORIO';
  const horasTeoria = Number(body.horasTeoria ?? 2);
  const horasPractica = Number(body.horasPractica ?? 2);
  const horasLaboratorio = Number(body.horasLaboratorio ?? 0);
  const planId = body.planId !== undefined ? Number(body.planId) : 1;
  if (!Number.isSafeInteger(planId) || planId <= 0) {
    return { ok: false, error: 'Selecciona un plan de estudios válido.' };
  }

  if (codigo.length < 3 || nombre.length < 3) {
    return { ok: false, error: 'Código y nombre del curso son obligatorios (mín. 3 caracteres).' };
  }
  if (!Number.isInteger(creditos) || creditos < 0 || creditos > 24) {
    return { ok: false, error: 'Los créditos deben ser un entero entre 0 y 24.' };
  }

  let serie: CourseSeries;
  let paridadSemestre: SemesterParity;
  let ciclo: number;
  const requestedParity = body.paridadSemestre;
  if (requestedParity !== undefined && requestedParity !== 'PAR' && requestedParity !== 'IMPAR') {
    return { ok: false, error: 'La paridad debe ser PAR o IMPAR.' };
  }

  if (body.serie !== undefined) {
    const rawSerie = Number(body.serie);
    if (!VALID_SERIES.has(rawSerie)) {
      return { ok: false, error: 'Serie permitida: 100, 200, 300, 400, 500, 600 o 700.' };
    }
    serie = rawSerie as CourseSeries;
    const rawCiclo = Number(body.ciclo);
    if (requestedParity === undefined && (!Number.isInteger(rawCiclo) || rawCiclo < 1 || rawCiclo > 14)) {
      return { ok: false, error: 'Indica el ciclo o el semestre par o impar de la serie.' };
    }
    paridadSemestre = requestedParity ?? cycleToSeries(rawCiclo).paridad;
    ciclo = seriesToCycle(serie, paridadSemestre);
    if (body.ciclo !== undefined && rawCiclo !== ciclo) {
      return { ok: false, error: 'El ciclo no coincide con la serie y el semestre indicados.' };
    }
  } else {
    const rawCiclo = Number(body.ciclo);
    if (!Number.isInteger(rawCiclo) || rawCiclo < 1 || rawCiclo > 14) {
      return { ok: false, error: 'El ciclo debe estar entre 1 y 14 (Series 100 a 700).' };
    }
    ciclo = rawCiclo;
    const derived = cycleToSeries(ciclo);
    serie = derived.serie;
    paridadSemestre = derived.paridad;
    if (requestedParity !== undefined && requestedParity !== paridadSemestre) {
      return { ok: false, error: 'El semestre indicado no coincide con el ciclo.' };
    }
  }

  return {
    ok: true,
    data: {
      codigo,
      nombre,
      creditos,
      ciclo,
      serie,
      paridadSemestre,
      tipo,
      horasTeoria: Number.isFinite(horasTeoria) && horasTeoria >= 0 ? horasTeoria : 2,
      horasPractica: Number.isFinite(horasPractica) && horasPractica >= 0 ? horasPractica : 2,
      horasLaboratorio: Number.isFinite(horasLaboratorio) && horasLaboratorio >= 0 ? horasLaboratorio : 0,
      planId,
    },
  };
}

export function validateCreateSectionInput(body: unknown): ParseResult<CreateSectionInput> {
  if (!isRecord(body)) return { ok: false, error: 'Cuerpo JSON inválido.' };
  const cursoId = Number(body.cursoId);
  const periodoId = body.periodoId === undefined ? undefined : Number(body.periodoId);
  const rawEscuelaId = body.escuelaId !== undefined ? Number(body.escuelaId) : undefined;
  const escuelaId = rawEscuelaId && Number.isInteger(rawEscuelaId) && rawEscuelaId > 0 ? rawEscuelaId : undefined;
  const codigoSeccion = typeof body.codigoSeccion === 'string' ? body.codigoSeccion.trim().toUpperCase() : '';
  const docente = typeof body.docente === 'string' ? body.docente.trim() : '';
  const aula = typeof body.aula === 'string' ? body.aula.trim() : '';
  const capacidadMaxima = Number(body.capacidadMaxima);
  const rawHorarios = Array.isArray(body.horarios) ? body.horarios : [];

  if (!Number.isInteger(cursoId) || cursoId <= 0) {
    return { ok: false, error: 'cursoId inválido.' };
  }
  if (periodoId !== undefined && (!Number.isSafeInteger(periodoId) || periodoId <= 0)) {
    return { ok: false, error: 'El periodo debe ser válido.' };
  }
  if (codigoSeccion.length < 1 || docente.length < 3 || aula.length < 2) {
    return { ok: false, error: 'Sección, docente y aula son obligatorios.' };
  }
  if (!Number.isInteger(capacidadMaxima) || capacidadMaxima < 1 || capacidadMaxima > 200) {
    return { ok: false, error: 'Capacidad máxima debe estar entre 1 y 200.' };
  }
  if (rawHorarios.length === 0) {
    return { ok: false, error: 'La sección debe tener al menos un bloque horario.' };
  }

  const horarios: ScheduleBlockInput[] = [];
  for (const h of rawHorarios) {
    if (!isRecord(h)) return { ok: false, error: 'Bloque horario inválido.' };
    if (typeof h.diaSemana !== 'string' || !VALID_DAYS.has(h.diaSemana as DayOfWeek)) {
      return { ok: false, error: 'Día de semana inválido.' };
    }
    if (!isValidTime(h.horaInicio) || !isValidTime(h.horaFin) || h.horaInicio >= h.horaFin) {
      return { ok: false, error: 'Rango horario inválido (HH:MM inicio < fin).' };
    }
    if (typeof h.tipoSesion !== 'string' || !VALID_SESSIONS.has(h.tipoSesion as SessionType)) {
      return { ok: false, error: 'Tipo de sesión inválido.' };
    }
    const aulaDetalle = typeof h.aulaDetalle === 'string' && h.aulaDetalle.trim() ? h.aulaDetalle.trim() : aula;
    horarios.push({
      diaSemana: h.diaSemana as DayOfWeek,
      horaInicio: h.horaInicio,
      horaFin: h.horaFin,
      tipoSesion: h.tipoSesion as SessionType,
      aulaDetalle,
    });
  }

  return {
    ok: true,
    data: { cursoId, periodoId, escuelaId, codigoSeccion, docente, aula, capacidadMaxima, horarios },
  };
}

export function validateUpdateCapacityInput(body: unknown): ParseResult<UpdateCapacityInput> {
  if (!isRecord(body)) return { ok: false, error: 'Cuerpo JSON inválido.' };
  const capacidadMaxima = Number(body.capacidadMaxima);
  if (!Number.isInteger(capacidadMaxima) || capacidadMaxima < 1 || capacidadMaxima > 500) {
    return { ok: false, error: 'capacidadMaxima debe ser un entero entre 1 y 500.' };
  }
  return { ok: true, data: { capacidadMaxima } };
}
