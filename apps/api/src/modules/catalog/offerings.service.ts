import type { D1Database } from '../../db/d1-types.ts';
import { hasPendingCreditRequirement } from '../../shared.ts';
import type {
  CourseSeries,
  CourseType,
  DayOfWeek,
  FacultyStructureItem,
  OfferingCourse,
  OfferingSection,
  PrerequisiteInfo,
  PublicEnrollmentWindow,
  PublicPortalInfo,
  ScheduleBlock,
  SchoolPlanSummary,
  SchoolStructureItem,
  SemesterParity,
  SessionType,
} from '../../shared.ts';

export interface ActivePeriodRow {
  id: number;
  codigo: string;
  nombre: string;
  fecha_inicio: string;
  fecha_fin: string;
  estado: string;
  fase: string;
}

export async function getActivePeriod(db: D1Database): Promise<ActivePeriodRow> {
  const row = await db
    .prepare(
      `SELECT id, codigo, nombre, fecha_inicio, fecha_fin, estado, fase
       FROM periodos_academicos
       WHERE estado = 'ACTIVO'
       ORDER BY id DESC
       LIMIT 1`,
    )
    .first<ActivePeriodRow>();

  if (!row) {
    throw new Error('No existe un periodo académico ACTIVO configurado.');
  }
  return row;
}

export async function getCurrentOrLatestPeriod(db: D1Database): Promise<ActivePeriodRow | null> {
  const active = await db
    .prepare(
      `SELECT id, codigo, nombre, fecha_inicio, fecha_fin, estado, fase
       FROM periodos_academicos
       WHERE estado = 'ACTIVO'
       ORDER BY id DESC
       LIMIT 1`,
    )
    .first<ActivePeriodRow>();
  if (active) return active;

  return db
    .prepare(
      `SELECT id, codigo, nombre, fecha_inicio, fecha_fin, estado, fase
       FROM periodos_academicos
       ORDER BY id DESC
       LIMIT 1`,
    )
    .first<ActivePeriodRow>();
}

export async function getPortalPublicInfo(db: D1Database): Promise<PublicPortalInfo> {
  const period = await getCurrentOrLatestPeriod(db);
  const statsQuery = db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM cursos WHERE activo = 1) AS total_cursos,
         (SELECT COUNT(*) FROM secciones WHERE periodo_id = ? AND activa = 1) AS total_secciones,
         (SELECT COALESCE(SUM(capacidad_maxima - vacantes_ocupadas), 0)
          FROM secciones WHERE periodo_id = ? AND activa = 1) AS vacantes_disponibles`,
    )
    .bind(period?.id ?? null, period?.id ?? null)
    .first<{
      total_cursos: number;
      total_secciones: number;
      vacantes_disponibles: number;
    }>();
  const windowsQuery = period?.estado === 'ACTIVO'
    ? db.prepare(
      `SELECT id, cohorte, condicion_academica AS condicionAcademica, inicio_iso AS inicioIso, cierre_iso AS cierreIso
       FROM ventanas_matricula
       WHERE periodo_id = ? AND habilitada_oti = 1 AND julianday(inicio_iso) < julianday(cierre_iso)
       ORDER BY julianday(inicio_iso), id`,
    ).bind(period.id).all<PublicEnrollmentWindow>()
    : null;
  const [stats, windows] = await Promise.all([statsQuery, windowsQuery]);

  return {
    periodo: period,
    estadisticas: {
      totalCursos: stats?.total_cursos ?? 0,
      totalSecciones: stats?.total_secciones ?? 0,
      vacantesDisponibles: stats?.vacantes_disponibles ?? 0,
    },
    turnos: windows?.results ?? [],
  };
}

export async function getInstitutionalStructure(db: D1Database): Promise<FacultyStructureItem[]> {
  const period = await getCurrentOrLatestPeriod(db);

  const facultiesRes = await db
    .prepare('SELECT id, codigo, nombre FROM facultades WHERE activa = 1 ORDER BY id ASC')
    .all<{ id: number; codigo: string; nombre: string }>();

  const schoolsRes = await db
    .prepare(
      `SELECT e.id, e.facultad_id, e.codigo, e.codigo_numerico, e.nombre, e.prefijo_curso, e.duracion_anios, e.serie_maxima,
              (SELECT COUNT(*) FROM secciones s WHERE s.escuela_id = e.id AND s.periodo_id = ? AND s.activa = 1) AS total_secciones,
              (SELECT COALESCE(SUM(s.capacidad_maxima - s.vacantes_ocupadas), 0)
               FROM secciones s WHERE s.escuela_id = e.id AND s.periodo_id = ? AND s.activa = 1) AS vacantes_disponibles
       FROM escuelas e
       WHERE e.activa = 1
       ORDER BY e.id ASC`,
    )
    .bind(period?.id ?? null, period?.id ?? null)
    .all<{
      id: number;
      facultad_id: number;
      codigo: string;
      codigo_numerico: string | null;
      nombre: string;
      prefijo_curso: string;
      duracion_anios: number;
      serie_maxima: CourseSeries;
      total_secciones: number;
      vacantes_disponibles: number;
    }>();

  const plansRes = await db
    .prepare(
      `SELECT pe.id AS plan_id, p.id AS programa_id, p.escuela_id,
              p.codigo AS programa_codigo, p.nombre AS programa_nombre,
              pe.codigo AS plan_codigo, pe.anio,
              (SELECT COUNT(*) FROM plan_cursos pc WHERE pc.plan_id = pe.id) AS total_cursos
       FROM planes_estudio pe
       JOIN programas p ON p.id = pe.programa_id
       WHERE pe.activo = 1
       ORDER BY pe.id ASC`,
    )
    .all<{
      plan_id: number;
      programa_id: number;
      escuela_id: number;
      programa_codigo: string;
      programa_nombre: string;
      plan_codigo: string;
      anio: number;
      total_cursos: number;
    }>();

  const plansBySchool = new Map<number, SchoolPlanSummary[]>();
  for (const row of plansRes.results) {
    const list = plansBySchool.get(row.escuela_id) ?? [];
    list.push({
      planId: row.plan_id,
      programaId: row.programa_id,
      programaCodigo: row.programa_codigo,
      programaNombre: row.programa_nombre,
      planCodigo: row.plan_codigo,
      anio: row.anio,
      totalCursos: row.total_cursos,
    });
    plansBySchool.set(row.escuela_id, list);
  }

  const schoolsByFaculty = new Map<number, SchoolStructureItem[]>();
  for (const s of schoolsRes.results) {
    const planes = plansBySchool.get(s.id) ?? [];
    const primaryPlan = planes[0];
    const list = schoolsByFaculty.get(s.facultad_id) ?? [];
    list.push({
      id: s.id,
      facultadId: s.facultad_id,
      codigo: s.codigo,
      codigoNumerico: s.codigo_numerico,
      nombre: s.nombre,
      prefijoCurso: s.prefijo_curso,
      duracionAnios: s.duracion_anios,
      serieMaxima: s.serie_maxima,
      planActivoId: primaryPlan?.planId ?? s.id,
      planCodigo: primaryPlan?.planCodigo ?? '2018-R',
      totalCursos: primaryPlan?.totalCursos ?? 0,
      totalSecciones: s.total_secciones,
      vacantesDisponibles: s.vacantes_disponibles,
      planes,
    });
    schoolsByFaculty.set(s.facultad_id, list);
  }

  return facultiesRes.results.map((f) => ({
    id: f.id,
    codigo: f.codigo,
    nombre: f.nombre,
    escuelas: schoolsByFaculty.get(f.id) ?? [],
  }));
}

interface PlanCourseRow {
  plan_curso_id: number;
  curso_id: number;
  escuela_id: number;
  codigo: string;
  nombre: string;
  horas_teoria: number;
  horas_practica: number;
  horas_laboratorio: number;
  ciclo: number;
  serie: CourseSeries;
  paridad_semestre: SemesterParity;
  creditos: number;
  creditos_requisito: number;
  tipo: CourseType;
}

interface PrereqRow {
  plan_curso_id: number;
  curso_requisito_id: number;
  codigo: string;
  nombre: string;
  nota_minima: number;
}

interface SectionRow {
  id: number;
  curso_id: number;
  escuela_id: number | null;
  escuela_codigo: string | null;
  escuela_nombre: string | null;
  codigo_seccion: string;
  docente: string;
  aula: string;
  capacidad_maxima: number;
  vacantes_ocupadas: number;
  activa: number;
}

interface ScheduleRow {
  id: number;
  seccion_id: number;
  dia_semana: DayOfWeek;
  hora_inicio: string;
  hora_fin: string;
  tipo_sesion: SessionType;
  aula_detalle: string;
}

export async function getOfferingsCatalog(
  db: D1Database,
  options: {
    planId?: number;
    serie?: number;
    approvedCourseIds?: ReadonlySet<number>;
    approvedCourseGrades?: ReadonlyMap<number, number>;
    approvedCredits?: number;
    periodoId?: number;
  } = {},
): Promise<{ periodo: ActivePeriodRow; courses: OfferingCourse[]; sections: OfferingSection[] }> {
  const period = options.periodoId
    ? await db
        .prepare('SELECT id, codigo, nombre, fecha_inicio, fecha_fin, estado, fase FROM periodos_academicos WHERE id = ?')
        .bind(options.periodoId)
        .first<ActivePeriodRow>()
    : await getActivePeriod(db);

  if (!period) {
    throw new Error('Periodo académico no encontrado.');
  }

  let planEscuelaId: number | null = null;
  if (options.planId) {
    const planMeta = await db
      .prepare(
        `SELECT p.escuela_id
         FROM planes_estudio pe
         JOIN programas p ON p.id = pe.programa_id
         WHERE pe.id = ?
         LIMIT 1`,
      )
      .bind(options.planId)
      .first<{ escuela_id: number }>();
    planEscuelaId = planMeta?.escuela_id ?? null;
  }

  const whereParts: string[] = ['c.activo = 1', 'pc.ubicacion_confirmada = 1'];
  const bindParams: Array<string | number> = [];
  if (options.planId) {
    whereParts.push('pc.plan_id = ?');
    bindParams.push(options.planId);
  }
  if (options.serie) {
    whereParts.push('pc.serie = ?');
    bindParams.push(options.serie);
  }

  const planSql = `SELECT pc.id AS plan_curso_id, c.id AS curso_id, p.escuela_id,
                          COALESCE(pc.sigla_fuente, c.codigo) AS codigo,
                          COALESCE(pc.nombre_asignatura, c.nombre) AS nombre,
                          c.horas_teoria, c.horas_practica, c.horas_laboratorio,
                          pc.ciclo, pc.serie, pc.paridad_semestre, pc.creditos, pc.tipo, pc.creditos_requisito
                   FROM plan_cursos pc
                   JOIN cursos c ON c.id = pc.curso_id
                   JOIN planes_estudio pe ON pe.id = pc.plan_id
                   JOIN programas p ON p.id = pe.programa_id
                   WHERE ${whereParts.join(' AND ')}
                   ORDER BY pc.serie ASC, pc.ciclo ASC, c.codigo ASC`;
  const planStmt = bindParams.length > 0 ? db.prepare(planSql).bind(...bindParams) : db.prepare(planSql);

  const planCoursesRes = await planStmt.all<PlanCourseRow>();
  const prereqsStmt = options.planId
    ? db
        .prepare(
          `SELECT pr.plan_curso_id, pr.curso_requisito_id,
                  COALESCE(req.sigla_fuente, c.codigo) AS codigo,
                  COALESCE(req.nombre_asignatura, c.nombre) AS nombre, pr.nota_minima
           FROM prerrequisitos pr
           JOIN cursos c ON c.id = pr.curso_requisito_id
           JOIN plan_cursos origen ON origen.id = pr.plan_curso_id
           LEFT JOIN plan_cursos req ON req.plan_id = origen.plan_id AND req.curso_id = c.id
           WHERE origen.plan_id = ?`,
        )
        .bind(options.planId)
    : db.prepare(
        `SELECT pr.plan_curso_id, pr.curso_requisito_id, c.codigo, c.nombre, pr.nota_minima
         FROM prerrequisitos pr
         JOIN cursos c ON c.id = pr.curso_requisito_id`,
      );
  const prereqsRes = await prereqsStmt.all<PrereqRow>();

  const sectionsWhere =
    planEscuelaId !== null ? 's.periodo_id = ? AND (s.escuela_id = ? OR s.escuela_id IS NULL)' : 's.periodo_id = ?';
  const sectionsParams = planEscuelaId !== null ? [period.id, planEscuelaId] : [period.id];

  const sectionsRes = await db
    .prepare(
      `SELECT s.id, s.curso_id, s.escuela_id, esc.codigo AS escuela_codigo, esc.nombre AS escuela_nombre,
              s.codigo_seccion, s.docente, s.aula,
              s.capacidad_maxima, s.vacantes_ocupadas, s.activa
       FROM secciones s
       LEFT JOIN escuelas esc ON esc.id = s.escuela_id
       WHERE ${sectionsWhere}
       ORDER BY s.curso_id ASC, s.codigo_seccion ASC`,
    )
    .bind(...sectionsParams)
    .all<SectionRow>();

  const schedulesRes = await db
    .prepare(
      `SELECT h.id, h.seccion_id, h.dia_semana, h.hora_inicio, h.hora_fin, h.tipo_sesion, h.aula_detalle
       FROM horarios h
       JOIN secciones s ON s.id = h.seccion_id
       WHERE ${sectionsWhere}
       ORDER BY h.seccion_id ASC, h.id ASC`,
    )
    .bind(...sectionsParams)
    .all<ScheduleRow>();

  const prereqsByPlanCourse = new Map<number, PrerequisiteInfo[]>();
  for (const r of prereqsRes.results) {
    const list = prereqsByPlanCourse.get(r.plan_curso_id) ?? [];
    list.push({
      cursoId: r.curso_requisito_id,
      codigo: r.codigo,
      nombre: r.nombre,
      notaMinima: r.nota_minima,
      cumplido: options.approvedCourseGrades
        ? (options.approvedCourseGrades.get(r.curso_requisito_id) ?? -1) >= r.nota_minima
        : options.approvedCourseIds?.has(r.curso_requisito_id),
    });
    prereqsByPlanCourse.set(r.plan_curso_id, list);
  }

  const schedulesBySection = new Map<number, ScheduleBlock[]>();
  for (const h of schedulesRes.results) {
    const list = schedulesBySection.get(h.seccion_id) ?? [];
    list.push({
      id: h.id,
      seccionId: h.seccion_id,
      diaSemana: h.dia_semana,
      horaInicio: h.hora_inicio,
      horaFin: h.hora_fin,
      tipoSesion: h.tipo_sesion,
      aulaDetalle: h.aula_detalle,
    });
    schedulesBySection.set(h.seccion_id, list);
  }

  const sectionsByCourse = new Map<number, SectionRow[]>();
  for (const s of sectionsRes.results) {
    const list = sectionsByCourse.get(s.curso_id) ?? [];
    list.push(s);
    sectionsByCourse.set(s.curso_id, list);
  }

  const courses: OfferingCourse[] = [];
  const flatSections: OfferingSection[] = [];

  for (const pc of planCoursesRes.results) {
    const requisitos = prereqsByPlanCourse.get(pc.plan_curso_id) ?? [];
    const requisitoCreditos = pc.creditos_requisito > 0
      ? { minimo: pc.creditos_requisito, aprobados: options.approvedCredits ?? null }
      : null;
    const cumplePrerrequisitos = requisitos.every((req) => req.cumplido !== false) &&
      !hasPendingCreditRequirement(requisitoCreditos);

    const rawSections = (sectionsByCourse.get(pc.curso_id) ?? [])
      .filter((section) => section.escuela_id === null || section.escuela_id === pc.escuela_id);
    const mappedSections: OfferingSection[] = rawSections.map((s) => ({
      id: s.id,
      cursoId: pc.curso_id,
      cursoCodigo: pc.codigo,
      cursoNombre: pc.nombre,
      creditos: pc.creditos,
      ciclo: pc.ciclo,
      serie: pc.serie,
      paridadSemestre: pc.paridad_semestre,
      tipoCurso: pc.tipo,
      escuelaId: s.escuela_id,
      escuelaCodigo: s.escuela_codigo,
      escuelaNombre: s.escuela_nombre,
      codigoSeccion: s.codigo_seccion,
      docente: s.docente,
      aula: s.aula,
      capacidadMaxima: s.capacidad_maxima,
      vacantesOcupadas: s.vacantes_ocupadas,
      vacantesDisponibles: Math.max(0, s.capacidad_maxima - s.vacantes_ocupadas),
      activa: s.activa === 1,
      horarios: schedulesBySection.get(s.id) ?? [],
      requisitos,
      requisitoCreditos,
      cumplePrerrequisitos,
    }));

    flatSections.push(...mappedSections);
    courses.push({
      cursoId: pc.curso_id,
      codigo: pc.codigo,
      nombre: pc.nombre,
      ciclo: pc.ciclo,
      serie: pc.serie,
      paridadSemestre: pc.paridad_semestre,
      creditos: pc.creditos,
      tipo: pc.tipo,
      horasTeoria: pc.horas_teoria,
      horasPractica: pc.horas_practica,
      horasLaboratorio: pc.horas_laboratorio,
      requisitos,
      requisitoCreditos,
      cumplePrerrequisitos,
      secciones: mappedSections,
    });
  }

  return { periodo: period, courses, sections: flatSections };
}
