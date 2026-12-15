import type { D1Database } from '../../db/d1-types.ts';
import { compareAcademicPeriods, type EnrollmentFee } from '../../shared.ts';

// UNSCH, RCU 020-2026, TUPA PA56005810, PA5600AFF7 y PA560007CE (primera profesión).
export async function enrollmentFees(db: D1Database, student: number, period: number) {
  const info = await db.prepare(
    `SELECT pa.codigo, pa.fase, e.periodo_ingreso, pp.ciclo, pp.carne_autorizado,
            COALESCE(pp.plan_id, e.plan_id) AS plan_id
     FROM estudiantes e JOIN periodos_academicos pa ON pa.id = ?
     LEFT JOIN perfil_academico_periodo pp ON pp.estudiante_id = e.id AND pp.periodo_id = pa.id
     WHERE e.id = ?`,
  ).bind(period, student).first<{
    codigo: string; fase: string; periodo_ingreso: string | null; ciclo: number | null;
    carne_autorizado: number; plan_id: number;
  }>();
  if (!info) throw new Error('No se encontró el periodo o el estudiante.');
  const fees: EnrollmentFee[] = [
    { concepto: 'Matrícula regular', centimos: 3000 },
    { concepto: 'Autoseguro', centimos: 1500 },
    { concepto: 'FEDUP', centimos: 200 },
  ];
  if (info.carne_autorizado) fees.push({ concepto: 'Carné universitario', centimos: 1770 });
  if (info.ciclo === 1 && info.periodo_ingreso && compareAcademicPeriods(info.periodo_ingreso, info.codigo) === 0) {
    fees.push({ concepto: 'Examen médico de ingreso', centimos: 3000 });
  }
  if (/extempor[aá]nea/i.test(info.fase)) fees.push({ concepto: 'Matrícula extemporánea', centimos: 2000 });

  const term = /^(\d{4})-(I|II|1|2)$/i.exec(info.codigo);
  if (!term) return fees;
  const previous = /^(1|I)$/i.test(term[2]!) ? `${Number(term[1]) - 1}-II` : `${term[1]}-I`;
  const attempts = await db.prepare(
    `SELECT k.curso_id, k.periodo_codigo, COALESCE(pc.sigla_fuente, c.codigo) AS codigo,
       EXISTS (SELECT 1 FROM borradores_matricula b JOIN json_each(b.seccion_ids_json) j
               JOIN secciones s ON s.id = j.value AND s.periodo_id = b.periodo_id
               WHERE b.estudiante_id = k.estudiante_id AND b.periodo_id = ? AND s.curso_id = k.curso_id) AS elegido
     FROM kardex_aprobados k JOIN cursos c ON c.id = k.curso_id
     JOIN plan_cursos pc ON pc.curso_id = c.id AND pc.plan_id = k.plan_id
     WHERE k.estudiante_id = ? AND k.plan_id = ? AND k.estado_acta = 'DEFINITIVO' AND k.nota < 11`,
  ).bind(period, student, info.plan_id).all<{ curso_id: number; periodo_codigo: string; codigo: string; elegido: number }>();
  for (const row of attempts.results) {
    if (compareAcademicPeriods(row.periodo_codigo, previous) !== 0 || fees.some(f => f.cursoId === row.curso_id)) continue;
    fees.push({ concepto: `Asignatura repetida · ${row.codigo}`, centimos: 2500,
      cursoId: row.curso_id, enBorrador: Boolean(row.elegido) });
  }
  return fees;
}

export function totalFees(fees: EnrollmentFee[], sections?: { cursoId: number }[]) {
  return fees.filter(f => !f.cursoId || (sections ? sections.some(s => s.cursoId === f.cursoId) : f.enBorrador))
    .reduce((sum, f) => sum + f.centimos, 0) / 100;
}
