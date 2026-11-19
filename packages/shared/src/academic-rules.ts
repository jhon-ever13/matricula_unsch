import type {
  AcademicCondition,
  CourseSeries,
  OfferingSection,
  PaymentStatus,
  PrerequisiteInfo,
  PrerequisiteViolation,
  ScheduleConflict,
  SemesterParity,
  ValidationIssue,
  ValidationResult,
} from './types.ts';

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
  observado: 14,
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
      .filter((req) => !approvedCourseIds.has(req.cursoId))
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

export function evaluateEnrollmentEligibility(params: {
  sections: OfferingSection[];
  approvedCourseIds: ReadonlySet<number>;
  condicionAcademica: AcademicCondition;
  paymentStatus: PaymentStatus;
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
