import assert from 'node:assert/strict';
import test from 'node:test';
import {
  compareAcademicPeriods,
  cycleToSeries,
  detectScheduleConflicts,
  evaluateEnrollmentEligibility,
  getAllowedSeriesForMax,
  getApprovedCourseIdsFromKardex,
  getMaxCreditsForCondition,
  isSeriesAllowedInSchool,
  parseStudentCode,
  parseTimeToMinutes,
  resolveSchoolPrefix,
  seriesToCycle,
  validateCreditLimits,
  validatePrerequisites,
} from '../../packages/shared/src/index.ts';
import type { OfferingSection, SchoolPrefixEntry } from '../../packages/shared/src/index.ts';

function makeSection(overrides: Partial<OfferingSection> = {}): OfferingSection {
  return {
    id: 1,
    cursoId: 10,
    cursoCodigo: 'IS-401',
    cursoNombre: 'Arquitectura de Software',
    creditos: 4,
    ciclo: 7,
    serie: 400,
    paridadSemestre: 'IMPAR',
    tipoCurso: 'OBLIGATORIO',
    codigoSeccion: 'A',
    docente: 'Dr. Chávez',
    aula: 'S-304',
    capacidadMaxima: 30,
    vacantesOcupadas: 10,
    vacantesDisponibles: 20,
    activa: true,
    horarios: [
      {
        id: 1,
        seccionId: 1,
        diaSemana: 'LUNES',
        horaInicio: '07:00',
        horaFin: '09:00',
        tipoSesion: 'TEORIA',
        aulaDetalle: 'S-304',
      },
    ],
    requisitos: [],
    requisitoCreditos: null,
    cumplePrerrequisitos: true,
    ...overrides,
  };
}

test('parseTimeToMinutes convierte horas HH:MM correctamente', () => {
  assert.equal(parseTimeToMinutes('07:00'), 420);
  assert.equal(parseTimeToMinutes('09:30'), 570);
  assert.throws(() => parseTimeToMinutes('25:00'));
});

test('getMaxCreditsForCondition y validateCreditLimits distinguen Regular vs Tercio Superior vs Observado', () => {
  assert.equal(getMaxCreditsForCondition('REGULAR'), 22);
  assert.equal(getMaxCreditsForCondition('TERCIO_SUPERIOR'), 26);
  assert.equal(getMaxCreditsForCondition('OBSERVADO'), 12);

  assert.equal(validateCreditLimits(22, 'REGULAR').valid, true);
  assert.equal(validateCreditLimits(23, 'REGULAR').valid, false);
  assert.equal(validateCreditLimits(26, 'TERCIO_SUPERIOR').valid, true);
  assert.equal(validateCreditLimits(27, 'TERCIO_SUPERIOR').valid, false);
  assert.equal(validateCreditLimits(12, 'OBSERVADO').valid, true);
  assert.equal(validateCreditLimits(13, 'OBSERVADO').valid, false);
});

test('detectScheduleConflicts permite bloques contiguos y detecta solapamientos reales y curso duplicado', () => {
  const secA = makeSection({
    id: 1,
    cursoId: 4,
    cursoCodigo: 'IS-341',
    horarios: [
      { id: 1, seccionId: 1, diaSemana: 'LUNES', horaInicio: '07:00', horaFin: '09:00', tipoSesion: 'TEORIA', aulaDetalle: 'S-201' },
    ],
  });
  const secContigua = makeSection({
    id: 4,
    cursoId: 6,
    cursoCodigo: 'IS-402',
    horarios: [
      { id: 2, seccionId: 4, diaSemana: 'LUNES', horaInicio: '09:00', horaFin: '11:00', tipoSesion: 'TEORIA', aulaDetalle: 'S-202' },
    ],
  });
  assert.equal(detectScheduleConflicts([secA, secContigua]).length, 0);

  const secSolapada = makeSection({
    id: 6,
    cursoId: 8,
    cursoCodigo: 'IS-404',
    horarios: [
      { id: 3, seccionId: 6, diaSemana: 'LUNES', horaInicio: '09:30', horaFin: '11:30', tipoSesion: 'TEORIA', aulaDetalle: 'S-104' },
    ],
  });
  const conflicts = detectScheduleConflicts([secContigua, secSolapada]);
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0]?.tipo, 'CRUCE_HORARIO');
  assert.equal(conflicts[0]?.diaSemana, 'LUNES');

  const secMismoCurso = makeSection({
    id: 7,
    cursoId: 8,
    cursoCodigo: 'IS-404',
    codigoSeccion: 'B',
    horarios: [
      { id: 4, seccionId: 7, diaSemana: 'VIERNES', horaInicio: '10:00', horaFin: '12:00', tipoSesion: 'TEORIA', aulaDetalle: 'S-105' },
    ],
  });
  const dupConflicts = detectScheduleConflicts([secSolapada, secMismoCurso]);
  assert.equal(dupConflicts[0]?.tipo, 'CURSO_DUPLICADO');
});

test('validatePrerequisites bloquea cursos con requisitos no aprobados en Kardex', () => {
  const secDist = makeSection({
    id: 8,
    cursoId: 9,
    cursoCodigo: 'IS-405',
    cursoNombre: 'Sistemas Distribuidos',
    requisitos: [{ cursoId: 7, codigo: 'IS-403', nombre: 'Redes y Teleproceso', notaMinima: 11 }],
  });

  const violacionesSinIS403 = validatePrerequisites([secDist], new Set([1, 2, 3]));
  assert.equal(violacionesSinIS403.length, 1);
  assert.equal(violacionesSinIS403[0]?.faltantes[0]?.codigo, 'IS-403');

  const violacionesConIS403 = validatePrerequisites([secDist], new Set([1, 2, 3, 7]));
  assert.equal(violacionesConIS403.length, 0);
});

test('evaluateEnrollmentEligibility bloquea pago PENDIENTE o RECHAZADO y aprueba pago APROBADO sin errores', () => {
  const sec = makeSection({ id: 1, cursoId: 4, cursoCodigo: 'IS-341' });

  const pendingRes = evaluateEnrollmentEligibility({
    sections: [sec],
    approvedCourseIds: new Set([2]),
    condicionAcademica: 'REGULAR',
    paymentStatus: 'PENDIENTE',
  });
  assert.equal(pendingRes.eligible, false);
  assert.equal(pendingRes.issues[0]?.code, 'PAGO_NO_APROBADO');

  const rejectedRes = evaluateEnrollmentEligibility({
    sections: [sec],
    approvedCourseIds: new Set([2]),
    condicionAcademica: 'REGULAR',
    paymentStatus: 'RECHAZADO',
  });
  assert.equal(rejectedRes.eligible, false);

  const okRes = evaluateEnrollmentEligibility({
    sections: [sec],
    approvedCourseIds: new Set([2]),
    condicionAcademica: 'REGULAR',
    paymentStatus: 'APROBADO',
  });
  assert.equal(okRes.eligible, true);
  assert.equal(okRes.totalCredits, 4);
});

test('cycleToSeries, seriesToCycle y getAllowedSeriesForMax calculan series 100 a 700 correctamente', () => {
  assert.deepEqual(cycleToSeries(1), { serie: 100, paridad: 'IMPAR' });
  assert.deepEqual(cycleToSeries(6), { serie: 300, paridad: 'PAR' });
  assert.deepEqual(cycleToSeries(13), { serie: 700, paridad: 'IMPAR' });
  assert.deepEqual(cycleToSeries(14), { serie: 700, paridad: 'PAR' });

  assert.equal(seriesToCycle(500, 'IMPAR'), 9);
  assert.equal(seriesToCycle(600, 'PAR'), 12);
  assert.equal(seriesToCycle(700, 'IMPAR'), 13);

  assert.deepEqual(getAllowedSeriesForMax(500), [100, 200, 300, 400, 500]);
  assert.deepEqual(getAllowedSeriesForMax(600), [100, 200, 300, 400, 500, 600]);
  assert.deepEqual(getAllowedSeriesForMax(700), [100, 200, 300, 400, 500, 600, 700]);

  assert.equal(isSeriesAllowedInSchool(600, 500), false);
  assert.equal(isSeriesAllowedInSchool(700, 700), true);
});

test('RN-15 / CA-18: parseStudentCode valida 8 digitos conservando ceros iniciales y rechaza formatos invalidos', () => {
  const agr = parseStudentCode('01220001');
  assert.equal(agr.ok, true);
  if (agr.ok) {
    assert.equal(agr.parsed.raw, '01220001');
    assert.equal(agr.parsed.prefijoEscuela, '01');
    assert.equal(agr.parsed.anioIngreso, 2022);
    assert.equal(agr.parsed.correlativo, '0001');
  }

  const epis = parseStudentCode('27220452');
  assert.equal(epis.ok, true);
  if (epis.ok) {
    assert.equal(epis.parsed.prefijoEscuela, '27');
    assert.equal(epis.parsed.anioIngreso, 2022);
    assert.equal(epis.parsed.correlativo, '0452');
  }

  assert.equal(parseStudentCode('1220001').ok, false);
  assert.equal(parseStudentCode('202100452').ok, false);
  assert.equal(parseStudentCode('27-22001').ok, false);
  assert.equal(parseStudentCode('2722000A').ok, false);
});

test('RN-16 / CA-19: resolveSchoolPrefix resuelve prefijo compartido 11 con afiliacion y reporta prefijo 25 ausente', () => {
  const catalog: SchoolPrefixEntry[] = [
    { prefijo: '01', escuelaId: 9, escuelaCodigo: 'EPAG', escuelaNombre: 'Agronomía', programaId: 9, programaNombre: 'Agronomía' },
    { prefijo: '11', escuelaId: 24, escuelaCodigo: 'EPAH', escuelaNombre: 'Arqueología e Historia', programaId: 24, programaNombre: 'Arqueología' },
    { prefijo: '11', escuelaId: 24, escuelaCodigo: 'EPAH', escuelaNombre: 'Arqueología e Historia', programaId: 32, programaNombre: 'Historia' },
    { prefijo: '27', escuelaId: 1, escuelaCodigo: 'EPIS', escuelaNombre: 'Ingeniería de Sistemas', programaId: 1, programaNombre: 'Ingeniería de Sistemas' },
  ];

  // Prefijo 11 con afiliacion confirmada (Arqueologia = 24 o Historia = 32)
  const arq = resolveSchoolPrefix('11', catalog, 24);
  assert.equal(arq.ok, true);
  if (arq.ok) assert.equal(arq.resolved.programaNombre, 'Arqueología');

  const his = resolveSchoolPrefix('11', catalog, 32);
  assert.equal(his.ok, true);
  if (his.ok) assert.equal(his.resolved.programaNombre, 'Historia');

  // Prefijo 11 sin afiliacion confirmada -> AFILIACION_REQUERIDA
  const missingAff = resolveSchoolPrefix('11', catalog, null);
  assert.equal(missingAff.ok, false);
  if (!missingAff.ok) assert.equal(missingAff.code, 'AFILIACION_REQUERIDA');

  // Prefijo 25 sin asignar -> PREFIJO_NO_ASIGNADO
  const unassigned = resolveSchoolPrefix('25', catalog, null);
  assert.equal(unassigned.ok, false);
  if (!unassigned.ok) assert.equal(unassigned.code, 'PREFIJO_NO_ASIGNADO');
});

test('RN-02 / RN-18 / CA-21: getApprovedCourseIdsFromKardex exige acta DEFINITIVO, nota >= 11, periodo anterior y plan aplicable', () => {
  assert.equal(compareAcademicPeriods('2024-II', '2025-I'), -1);
  assert.equal(compareAcademicPeriods('2025-I', '2025-I'), 0);
  assert.equal(compareAcademicPeriods('2026-1', '2026-2'), -1);

  const approved = getApprovedCourseIdsFromKardex(
    [
      // Curso 1: desaprobado 09 en 2023-II, luego aprobado definitivo 14 en 2024-I -> ACREDITA
      { cursoId: 1, periodoCodigo: '2023-II', nota: 9, estadoActa: 'DEFINITIVO', planId: 1 },
      { cursoId: 1, periodoCodigo: '2024-I', nota: 14, estadoActa: 'DEFINITIVO', planId: 1 },
      // Curso 2: solo desaprobado 09 -> NO ACREDITA
      { cursoId: 2, periodoCodigo: '2024-II', nota: 9, estadoActa: 'DEFINITIVO', planId: 1 },
      // Curso 3: nota 15 PROVISIONAL sin cierre -> NO ACREDITA
      { cursoId: 3, periodoCodigo: '2024-II', nota: 15, estadoActa: 'PROVISIONAL', planId: 1 },
      // Curso 4: nota 16 DEFINITIVO en el mismo periodo actual 2025-I (no anterior) -> NO ACREDITA
      { cursoId: 4, periodoCodigo: '2025-I', nota: 16, estadoActa: 'DEFINITIVO', planId: 1 },
      // Curso 5: nota 15 DEFINITIVO pero de otro plan (planId=2) -> NO ACREDITA para planId=1
      { cursoId: 5, periodoCodigo: '2024-I', nota: 15, estadoActa: 'DEFINITIVO', planId: 2 },
    ],
    { currentPeriodCode: '2025-I', planId: 1, minGrade: 11 },
  );

  assert.equal(approved.has(1), true);
  assert.equal(approved.has(2), false);
  assert.equal(approved.has(3), false);
  assert.equal(approved.has(4), false);
  assert.equal(approved.has(5), false);

  // RN-01 / CA-22: intentar seleccionar un curso ya aprobado en Kardex genera CURSO_YA_APROBADO
  const alreadyPassedSec = makeSection({ id: 99, cursoId: 1, cursoCodigo: 'IS-301' });
  const evalRes = evaluateEnrollmentEligibility({
    sections: [alreadyPassedSec],
    approvedCourseIds: approved,
    condicionAcademica: 'REGULAR',
    paymentStatus: 'APROBADO',
  });
  assert.equal(evalRes.eligible, false);
  assert.ok(evalRes.issues.some((i) => i.code === 'CURSO_YA_APROBADO'));
});
