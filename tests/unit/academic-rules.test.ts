import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cycleToSeries,
  detectScheduleConflicts,
  evaluateEnrollmentEligibility,
  getAllowedSeriesForMax,
  getMaxCreditsForCondition,
  isSeriesAllowedInSchool,
  parseTimeToMinutes,
  seriesToCycle,
  validateCreditLimits,
  validatePrerequisites,
} from '../../packages/shared/src/index.ts';
import type { OfferingSection } from '../../packages/shared/src/index.ts';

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
