import type {
  AcademicCondition,
  ApprovedCreditsRequirement,
  CourseSeries,
  KardexActStatus,
  OfferingSection,
  ParsedStudentCode,
  PaymentStatus,
  PrerequisiteInfo,
  PrerequisiteViolation,
  ScheduleConflict,
  SchoolPrefixEntry,
  SemesterParity,
  ValidationIssue,
  ValidationResult,
} from './types.ts';

export function parseStudentCode(
  code: string,
):
  | { ok: true; parsed: ParsedStudentCode }
  | { ok: false; code: 'CODIGO_ESTUDIANTE_INVALIDO'; message: string } {
  if (typeof code !== 'string' || !/^\d{8}$/.test(code)) {
    return {
      ok: false,
      code: 'CODIGO_ESTUDIANTE_INVALIDO',
      message:
        'El código estudiantil UNSCH debe contener exactamente 8 dígitos numéricos conservando ceros iniciales (XXYYNNNN).',
    };
  }
  const prefijoEscuela = code.slice(0, 2);
  const anioIngresoDosDigitos = code.slice(2, 4);
  const yy = Number(anioIngresoDosDigitos);
  const anioIngreso = yy >= 90 ? 1900 + yy : 2000 + yy;
  const correlativo = code.slice(4, 8);
  return {
    ok: true,
    parsed: {
      raw: code,
      prefijoEscuela,
      anioIngresoDosDigitos,
      anioIngreso,
      correlativo,
    },
  };
}

export function resolveSchoolPrefix(
  prefix: string,
  catalog: SchoolPrefixEntry[],
  confirmedProgramId?: number | null,
):
  | { ok: true; resolved: SchoolPrefixEntry }
  | {
      ok: false;
      code: 'PREFIJO_NO_ASIGNADO' | 'AFILIACION_REQUERIDA' | 'AFILIACION_INCONSISTENTE';
      message: string;
    } {
  const matches = catalog.filter((entry) => entry.prefijo === prefix);
  if (matches.length === 0) {
    return {
      ok: false,
      code: 'PREFIJO_NO_ASIGNADO',
      message: `El prefijo de escuela '${prefix}' no figura asignado en el catálogo oficial UNSCH.`,
    };
  }

  if (matches.length > 1) {
    if (!confirmedProgramId) {
      return {
        ok: false,
        code: 'AFILIACION_REQUERIDA',
        message: `El prefijo '${prefix}' es compartido por múltiples programas/especialidades y requiere una afiliación de programa confirmada.`,
      };
    }
    const exact = matches.find((m) => m.programaId === confirmedProgramId);
    if (!exact) {
      return {
        ok: false,
        code: 'AFILIACION_INCONSISTENTE',
        message: `La afiliación de programa registrada (${confirmedProgramId}) no corresponde al prefijo '${prefix}'.`,
      };
    }
    return { ok: true, resolved: exact };
  }

  const single = matches[0]!;
  if (confirmedProgramId && single.programaId && single.programaId !== confirmedProgramId) {
    return {
      ok: false,
      code: 'AFILIACION_INCONSISTENTE',
      message: `La afiliación de programa registrada (${confirmedProgramId}) no coincide con el prefijo '${prefix}' (${single.escuelaNombre}).`,
    };
  }
  return { ok: true, resolved: single };
}

function parseAcademicPeriod(code: string): number | null {
  const match = /^(\d{4})-(0|1|2|I|II|V)$/i.exec(code.trim());
  if (!match) return null;
  const term = match[2]!.toUpperCase();
  const semester = term === 'V' ? 0 : term === 'I' ? 1 : term === 'II' ? 2 : Number(term);
  return Number(match[1]) * 10 + semester;
}

export function compareAcademicPeriods(a: string, b: string): number {
  const ka = parseAcademicPeriod(a);
  const kb = parseAcademicPeriod(b);
  if (ka !== null && kb !== null) {
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  }
  return a.localeCompare(b);
}

export interface KardexAttempt {
  cursoId: number;
  periodoCodigo: string;
  nota: number;
  estadoActa?: KardexActStatus;
  planId?: number | null;
}

export function getApprovedCourseIdsFromKardex(
  entries: KardexAttempt[],
  options?: {
    currentPeriodCode?: string | null;
    planId?: number | null;
    minGrade?: number;
  },
): Set<number> {
  const minGrade = options?.minGrade ?? 11;
  const currentPeriodCode = options?.currentPeriodCode ?? null;
  const planId = options?.planId ?? null;
  const approved = new Set<number>();

  for (const entry of entries) {
    const estado = entry.estadoActa ?? 'DEFINITIVO';
    if (estado !== 'DEFINITIVO') continue;
    if (!Number.isFinite(entry.nota) || entry.nota < minGrade) continue;
    if (currentPeriodCode) {
      const attempt = parseAcademicPeriod(entry.periodoCodigo);
      const current = parseAcademicPeriod(currentPeriodCode);
      if (attempt === null || current === null || attempt >= current) continue;
    }
    if (planId !== null && entry.planId !== planId) {
      continue;
    }
    approved.add(entry.cursoId);
  }

  return approved;
}

export const ALL_COURSE_SERIES: readonly CourseSeries[] = [100, 200, 300, 400, 500, 600, 700];

export function cycleToSeries(ciclo: number): { serie: CourseSeries; paridad: SemesterParity } {
  if (!Number.isInteger(ciclo) || ciclo < 1 || ciclo > 14) {
    throw new Error(`Ciclo académico fuera de rango (1..14): ${ciclo}`);
  }
  const serieNum = Math.ceil(ciclo / 2) * 100;
  return {
    serie: serieNum as CourseSeries,
    paridad: ciclo % 2 === 1 ? 'IMPAR' : 'PAR',
  };
}

export function seriesToCycle(serie: CourseSeries, paridad: SemesterParity): number {
  const base = (serie / 100 - 1) * 2;
  return paridad === 'IMPAR' ? base + 1 : base + 2;
}

export function getAllowedSeriesForMax(serieMaxima: CourseSeries): CourseSeries[] {
  return ALL_COURSE_SERIES.filter((s) => s <= serieMaxima);
}

export function isSeriesAllowedInSchool(serie: number, serieMaxima: CourseSeries): boolean {
  return ALL_COURSE_SERIES.includes(serie as CourseSeries) && serie <= serieMaxima;
}

export const DEFAULT_CREDIT_LIMITS = {
  regular: 22,
  excelencia: 26,
  observado: 12,
  minimos: 1,
} as const;

export function parseTimeToMinutes(hhmm: string): number {
  const parts = hhmm.split(':');
  if (parts.length !== 2) {
    throw new Error(`Formato de hora inválido: ${hhmm}`);
  }
  const hours = Number(parts[0]);
  const minutes = Number(parts[1]);
  if (
    !Number.isInteger(hours) ||
    !Number.isInteger(minutes) ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59
  ) {
    throw new Error(`Hora fuera de rango: ${hhmm}`);
  }
  return hours * 60 + minutes;
}

export function getMaxCreditsForCondition(
  condicion: AcademicCondition,
  planLimits?: { regular?: number; excelencia?: number; observado?: number },
): number {
  const regular = planLimits?.regular ?? DEFAULT_CREDIT_LIMITS.regular;
  const excelencia = planLimits?.excelencia ?? DEFAULT_CREDIT_LIMITS.excelencia;
  const observado = planLimits?.observado ?? DEFAULT_CREDIT_LIMITS.observado;

  if (condicion === 'TERCIO_SUPERIOR') return excelencia;
  if (condicion === 'OBSERVADO') return observado;
  return regular;
}

export function validateCreditLimits(
  totalCredits: number,
  condicion: AcademicCondition,
  planLimits?: { regular?: number; excelencia?: number; observado?: number; minimos?: number },
): { valid: boolean; maxCredits: number; minCredits: number; message?: string } {
  const maxCredits = getMaxCreditsForCondition(condicion, planLimits);
  const minCredits = planLimits?.minimos ?? DEFAULT_CREDIT_LIMITS.minimos;

  if (totalCredits < minCredits) {
    return {
      valid: false,
      maxCredits,
      minCredits,
      message: `Debes inscribir al menos ${minCredits} crédito(s) para confirmar matrícula.`,
    };
  }
  if (totalCredits > maxCredits) {
    return {
      valid: false,
      maxCredits,
      minCredits,
      message: `Excedes el límite de ${maxCredits} créditos permitido para tu condición (${condicion}).`,
    };
  }
  return { valid: true, maxCredits, minCredits };
}

export function detectScheduleConflicts(sections: OfferingSection[]): ScheduleConflict[] {
  const conflicts: ScheduleConflict[] = [];

  for (let i = 0; i < sections.length; i++) {
    const secA = sections[i];
    if (!secA) continue;
    for (let j = i + 1; j < sections.length; j++) {
      const secB = sections[j];
      if (!secB) continue;

      if (secA.cursoId === secB.cursoId) {
        conflicts.push({
          tipo: 'CURSO_DUPLICADO',
          seccionAId: secA.id,
          seccionACodigo: secA.codigoSeccion,
          cursoACodigo: secA.cursoCodigo,
          cursoANombre: secA.cursoNombre,
          seccionBId: secB.id,
          seccionBCodigo: secB.codigoSeccion,
          cursoBCodigo: secB.cursoCodigo,
          cursoBNombre: secB.cursoNombre,
          mensaje: `No puedes seleccionar dos secciones del mismo curso (${secA.cursoCodigo} Sec. ${secA.codigoSeccion} y Sec. ${secB.codigoSeccion}).`,
        });
      }

      let overlapFound = false;
      for (const hA of secA.horarios) {
        if (overlapFound) break;
        const startA = parseTimeToMinutes(hA.horaInicio);
        const endA = parseTimeToMinutes(hA.horaFin);

        for (const hB of secB.horarios) {
          if (hA.diaSemana !== hB.diaSemana) continue;
          const startB = parseTimeToMinutes(hB.horaInicio);
          const endB = parseTimeToMinutes(hB.horaFin);

          if (startA < endB && startB < endA) {
            conflicts.push({
              tipo: 'CRUCE_HORARIO',
              diaSemana: hA.diaSemana,
              horaInicio: startA >= startB ? hA.horaInicio : hB.horaInicio,
              horaFin: endA <= endB ? hA.horaFin : hB.horaFin,
              seccionAId: secA.id,
              seccionACodigo: secA.codigoSeccion,
              cursoACodigo: secA.cursoCodigo,
              cursoANombre: secA.cursoNombre,
              seccionBId: secB.id,
              seccionBCodigo: secB.codigoSeccion,
              cursoBCodigo: secB.cursoCodigo,
              cursoBNombre: secB.cursoNombre,
              mensaje: `Cruce el ${hA.diaSemana} entre ${secA.cursoCodigo} (${hA.horaInicio}-${hA.horaFin}) y ${secB.cursoCodigo} (${hB.horaInicio}-${hB.horaFin}).`,
            });
            overlapFound = true;
            break;
          }
        }
      }
    }
  }

  return conflicts;
}

export function validatePrerequisites(
  selectedSections: Array<{
    cursoId: number;
    cursoCodigo: string;
    cursoNombre: string;
    requisitos: PrerequisiteInfo[];
  }>,
  approvedCourseIds: ReadonlySet<number>,
): PrerequisiteViolation[] {
  const violations: PrerequisiteViolation[] = [];
  const seenCourses = new Set<number>();

  for (const sec of selectedSections) {
    if (seenCourses.has(sec.cursoId)) continue;
    seenCourses.add(sec.cursoId);

    const faltantes = sec.requisitos
      .filter((req) => !(req.cumplido ?? approvedCourseIds.has(req.cursoId)))
      .map((req) => ({
        cursoId: req.cursoId,
        codigo: req.codigo,
        nombre: req.nombre,
      }));

    if (faltantes.length > 0) {
      violations.push({
        cursoId: sec.cursoId,
        cursoCodigo: sec.cursoCodigo,
        cursoNombre: sec.cursoNombre,
        faltantes,
      });
    }
  }

  return violations;
}

export function hasPendingCreditRequirement(
  requirement: ApprovedCreditsRequirement | null | undefined,
): boolean {
  return requirement != null && requirement.aprobados !== null && requirement.aprobados < requirement.minimo;
}

export function electiveLimitExceeded(sections: OfferingSection[], maxElectives: number | null | undefined): boolean {
  if (maxElectives == null) return false;
  const electiveIds = new Set(sections.filter((section) => section.tipoCurso === 'ELECTIVO').map((section) => section.cursoId));
  return electiveIds.size > maxElectives;
}

export function evaluateEnrollmentEligibility(params: {
  sections: OfferingSection[];
  approvedCourseIds: ReadonlySet<number>;
  condicionAcademica: AcademicCondition;
  paymentStatus: PaymentStatus;
  maxElectives?: number | null;
  planLimits?: { regular?: number; excelencia?: number; observado?: number; minimos?: number };
}): ValidationResult {
  const { sections, approvedCourseIds, condicionAcademica, paymentStatus, planLimits } = params;
  const issues: ValidationIssue[] = [];

  const paymentApproved = paymentStatus === 'APROBADO';
  if (!paymentApproved) {
    issues.push({
      code: 'PAGO_NO_APROBADO',
      message: `El requisito de pago está en estado ${paymentStatus}. Debe figurar como APROBADO para confirmar matrícula.`,
    });
  }

  if (sections.length === 0) {
    issues.push({
      code: 'SELECCION_VACIA',
      message: 'Debes seleccionar al menos una sección para validar tu matrícula.',
    });
  }

  // Sumar créditos deduplicando por curso para no inflar créditos si hubiera duplicado
  const uniqueCreditsByCourse = new Map<number, number>();
  for (const sec of sections) {
    if (!uniqueCreditsByCourse.has(sec.cursoId)) {
      uniqueCreditsByCourse.set(sec.cursoId, sec.creditos);
      const requirement = sec.requisitoCreditos;
      if (requirement && hasPendingCreditRequirement(requirement)) {
        issues.push({
          code: 'CREDITOS_PREVIOS_INSUFICIENTES',
          seccionId: sec.id,
          cursoId: sec.cursoId,
          message: `${sec.cursoCodigo} requiere ${requirement.minimo} créditos aprobados. Tienes ${requirement.aprobados}.`,
        });
      }
    }
    if (approvedCourseIds.has(sec.cursoId)) {
      issues.push({
        code: 'CURSO_YA_APROBADO',
        seccionId: sec.id,
        cursoId: sec.cursoId,
        message: `El curso ${sec.cursoCodigo} (${sec.cursoNombre}) ya figura como aprobado definitivo en tu Kardex.`,
      });
    }
    if (!sec.activa || sec.vacantesDisponibles <= 0) {
      issues.push({
        code: 'SECCION_SIN_VACANTES',
        seccionId: sec.id,
        cursoId: sec.cursoId,
        message: `La sección ${sec.cursoCodigo} - Sec. ${sec.codigoSeccion} no cuenta con vacantes disponibles.`,
      });
    }
  }

  if (electiveLimitExceeded(sections, params.maxElectives)) {
    issues.push({
      code: 'LIMITE_ELECTIVOS',
      message: params.maxElectives === 1
        ? 'Tu plan permite elegir un electivo por periodo.'
        : `Tu plan permite elegir hasta ${params.maxElectives} electivos por periodo.`,
    });
  }

  const totalCredits = Array.from(uniqueCreditsByCourse.values()).reduce((acc, c) => acc + c, 0);
  const creditCheck = validateCreditLimits(
    sections.length === 0 ? 0 : totalCredits,
    condicionAcademica,
    planLimits,
  );
  if (sections.length > 0 && !creditCheck.valid && creditCheck.message) {
    issues.push({
      code: 'LIMITE_CREDITOS',
      message: creditCheck.message,
    });
  }

  const conflicts = detectScheduleConflicts(sections);
  for (const conflict of conflicts) {
    issues.push({
      code: conflict.tipo,
      seccionId: conflict.seccionBId,
      message: conflict.mensaje,
    });
  }

  const prerequisiteViolations = validatePrerequisites(sections, approvedCourseIds);
  for (const pv of prerequisiteViolations) {
    const reqList = pv.faltantes.map((f) => `${f.codigo} (${f.nombre})`).join(', ');
    issues.push({
      code: 'PRERREQUISITO_PENDIENTE',
      cursoId: pv.cursoId,
      message: `No cumples el prerrequisito para ${pv.cursoCodigo} (${pv.cursoNombre}): falta aprobar ${reqList}.`,
    });
  }

  return {
    eligible: issues.length === 0,
    totalCredits,
    maxCredits: creditCheck.maxCredits,
    minCredits: creditCheck.minCredits,
    paymentApproved,
    paymentStatus,
    conflicts,
    prerequisiteViolations,
    issues,
  };
}
