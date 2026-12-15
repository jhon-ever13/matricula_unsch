import type { D1Database, D1PreparedStatement } from '../../db/d1-types.ts';
import type {
  AdminEnrollmentWindow,
  AdminOverview,
  AuditLogEntry,
  CourseSeries,
  CourseType,
  CreateCourseInput,
  CreateSectionInput,
  EnrollmentWindowInput,
  PaymentStatus,
  SemesterParity,
} from '../../shared.ts';
import { cycleToSeries, isSeriesAllowedInSchool } from '../../shared.ts';
import { recordAudit } from '../audit/audit.service.ts';
import type { SelectiveCacheService } from '../cache/cache.service.ts';
import {
  getActivePeriod,
  getCurrentOrLatestPeriod,
  getInstitutionalStructure,
  getOfferingsCatalog,
} from '../catalog/offerings.service.ts';

export async function getAdminOverview(
  db: D1Database,
  filters: {
    facultadId?: number | null;
    escuelaId?: number | null;
    planId?: number | null;
    serie?: number | null;
  } = {},
): Promise<AdminOverview> {
  const period = await getCurrentOrLatestPeriod(db);
  if (!period) throw new Error('No existe un periodo académico configurado.');
  const facultades = await getInstitutionalStructure(db);

  let selectedFacultadId: number | null = filters.facultadId ?? null;
  let selectedEscuelaId: number | null = filters.escuelaId ?? null;
  let selectedPlanId: number | null = filters.planId ?? null;
  const selectedSerie: number | null = filters.serie ?? null;

  const allSchools = facultades.flatMap((f) => f.escuelas);

  if (selectedPlanId !== null && selectedPlanId > 0) {
    const school = allSchools.find(
      (s) =>
        s.planActivoId === selectedPlanId ||
        Boolean(s.planes?.some((p) => p.planId === selectedPlanId)),
    );
    if (school) {
      selectedEscuelaId = school.id;
      selectedFacultadId = school.facultadId;
    }
  } else if (selectedEscuelaId !== null && selectedEscuelaId > 0) {
    const school = allSchools.find((s) => s.id === selectedEscuelaId);
    if (school) {
      selectedFacultadId = school.facultadId;
      selectedPlanId = school.planActivoId;
    }
  } else if (selectedFacultadId !== null && selectedFacultadId > 0) {
    const fac = facultades.find((f) => f.id === selectedFacultadId);
    const firstSchool = fac?.escuelas[0];
    if (firstSchool) {
      selectedEscuelaId = firstSchool.id;
      selectedPlanId = firstSchool.planActivoId;
    }
  } else if (selectedPlanId !== 0) {
    // Por defecto mostrar EPIS (planId = 1) para mantener visible la oferta principal al abrir /admin
    const defaultSchool = allSchools.find((s) => s.planActivoId === 1) ?? allSchools[0];
    if (defaultSchool) {
      selectedFacultadId = defaultSchool.facultadId;
      selectedEscuelaId = defaultSchool.id;
      selectedPlanId = defaultSchool.planActivoId;
    }
  }

  const catalog = await getOfferingsCatalog(db, {
    periodoId: period.id,
    planId: selectedPlanId && selectedPlanId > 0 ? selectedPlanId : undefined,
    serie: selectedSerie && selectedSerie > 0 ? selectedSerie : undefined,
  });

  const kpiRow = await db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM estudiantes) AS total_estudiantes,
         (SELECT COUNT(*) FROM matriculas WHERE periodo_id = ? AND estado = 'CONFIRMADA') AS total_matriculados,
         (SELECT COUNT(*) FROM secciones WHERE periodo_id = ?) AS total_secciones,
         (SELECT COALESCE(SUM(capacidad_maxima), 0) FROM secciones WHERE periodo_id = ?) AS vacantes_totales,
         (SELECT COALESCE(SUM(vacantes_ocupadas), 0) FROM secciones WHERE periodo_id = ?) AS vacantes_ocupadas,
         (SELECT COUNT(*) FROM pagos WHERE periodo_id = ? AND estado = 'APROBADO') AS pagos_aprobados,
         (SELECT COUNT(*) FROM pagos WHERE periodo_id = ? AND estado != 'APROBADO') AS pagos_pendientes`,
    )
    .bind(period.id, period.id, period.id, period.id, period.id, period.id)
    .first<{
      total_estudiantes: number;
      total_matriculados: number;
      total_secciones: number;
      vacantes_totales: number;
      vacantes_ocupadas: number;
      pagos_aprobados: number;
      pagos_pendientes: number;
    }>();

  const courseWhere: string[] = ['c.activo = 1'];
  const courseParams: Array<string | number> = [];
  if (selectedPlanId && selectedPlanId > 0) {
    courseWhere.push('pc.plan_id = ?');
    courseParams.push(selectedPlanId);
  }
  if (selectedSerie && selectedSerie > 0) {
    courseWhere.push('pc.serie = ? AND pc.ubicacion_confirmada = 1');
    courseParams.push(selectedSerie);
  }

  const courseSql = `SELECT c.id, COALESCE(pc.sigla_fuente, c.codigo) AS codigo,
                            COALESCE(pc.nombre_asignatura, c.nombre) AS nombre, pc.ubicacion_confirmada,
                            pc.creditos, pc.ciclo, pc.serie, pc.paridad_semestre, pc.tipo,
                            pc.area_curricular, pc.es_no_exonerable, pc.creditos_requisito, pc.plan_id
                     FROM cursos c
                     JOIN plan_cursos pc ON pc.curso_id = c.id
                     WHERE ${courseWhere.join(' AND ')}
                     ORDER BY pc.serie ASC, pc.ciclo ASC, c.codigo ASC`;
  const coursesRes = await (courseParams.length > 0
    ? db.prepare(courseSql).bind(...courseParams)
    : db.prepare(courseSql)
  ).all<{
    id: number;
    codigo: string;
    nombre: string;
    ubicacion_confirmada: number;
    creditos: number;
    ciclo: number;
    serie: CourseSeries;
    paridad_semestre: SemesterParity;
    tipo: CourseType;
    area_curricular: string;
    es_no_exonerable: number;
    creditos_requisito: number;
    plan_id: number;
  }>();

  const paymentsRes = await db
    .prepare(
      `SELECT p.id, p.estudiante_id, p.periodo_id, pa.codigo AS periodo_codigo,
              p.codigo_operacion, p.concepto, p.monto, p.estado, p.pasarela, p.updated_at,
              e.codigo_estudiante, u.nombre_completo AS nombre_estudiante
       FROM pagos p
       JOIN periodos_academicos pa ON pa.id = p.periodo_id
       JOIN estudiantes e ON e.id = p.estudiante_id
       JOIN usuarios u ON u.id = e.usuario_id
       WHERE p.periodo_id = ? AND e.id < 100
       ORDER BY p.id ASC`,
    )
    .bind(period.id)
    .all<{
      id: number;
      estudiante_id: number;
      periodo_id: number;
      periodo_codigo: string;
      codigo_operacion: string;
      concepto: string;
      monto: number;
      estado: PaymentStatus;
      pasarela: string;
      updated_at: string;
      codigo_estudiante: string;
      nombre_estudiante: string;
    }>();

  const auditoria = await getAuditLogs(db, 30);

  return {
    periodo: {
      id: period.id,
      codigo: period.codigo,
      nombre: period.nombre,
      fase: period.fase,
      estado: period.estado,
    },
    kpis: {
      totalEstudiantes: kpiRow?.total_estudiantes ?? 0,
      totalMatriculados: kpiRow?.total_matriculados ?? 0,
      totalSecciones: kpiRow?.total_secciones ?? 0,
      vacantesTotales: kpiRow?.vacantes_totales ?? 0,
      vacantesOcupadas: kpiRow?.vacantes_ocupadas ?? 0,
      pagosAprobados: kpiRow?.pagos_aprobados ?? 0,
      pagosPendientes: kpiRow?.pagos_pendientes ?? 0,
    },
    facultades,
    filtros: {
      facultadId: selectedFacultadId,
      escuelaId: selectedEscuelaId,
      planId: selectedPlanId,
      serie: selectedSerie,
    },
    cursos: coursesRes.results.map((r) => ({
      id: r.id,
      codigo: r.codigo,
      nombre: r.nombre,
      creditos: r.creditos,
      ciclo: r.ubicacion_confirmada === 1 ? r.ciclo : null,
      serie: r.ubicacion_confirmada === 1 ? r.serie : null,
      paridadSemestre: r.ubicacion_confirmada === 1 ? r.paridad_semestre : null,
      ubicacionConfirmada: r.ubicacion_confirmada === 1,
      tipo: r.tipo,
      areaCurricular: r.area_curricular,
      esNoExonerable: r.es_no_exonerable === 1,
      creditosRequisito: r.creditos_requisito,
      planId: r.plan_id,
    })),
    secciones: catalog.sections,
    pagos: paymentsRes.results.map((r) => ({
      id: r.id,
      estudianteId: r.estudiante_id,
      periodoId: r.periodo_id,
      periodoCodigo: r.periodo_codigo,
      codigoOperacion: r.codigo_operacion,
      concepto: r.concepto,
      monto: r.monto,
      estado: r.estado,
      pasarela: r.pasarela,
      updatedAt: r.updated_at,
      codigoEstudiante: r.codigo_estudiante,
      nombreEstudiante: r.nombre_estudiante,
    })),
    auditoria,
  };
}

export async function confirmCourseCycle(
  db: D1Database,
  cache: SelectiveCacheService,
  params: { planId: number; cursoId: number; ciclo: number; usuarioId: number; clientIp: string },
) {
  const { planId, cursoId, ciclo, usuarioId, clientIp } = params;
  const row = await db.prepare(
    `SELECT pc.id, e.serie_maxima FROM plan_cursos pc
     JOIN cursos c ON c.id = pc.curso_id AND c.activo = 1
     JOIN planes_estudio pe ON pe.id = pc.plan_id
     JOIN programas p ON p.id = pe.programa_id
     JOIN escuelas e ON e.id = p.escuela_id
     WHERE pc.plan_id = ? AND pc.curso_id = ?`,
  ).bind(planId, cursoId).first<{ id: number; serie_maxima: number }>();
  if (!row) {
    return { ok: false, status: 404, code: 'CURSO_FUERA_DE_MALLA', message: 'Asignatura ausente del plan.' } as const;
  }
  if (ciclo > (row.serie_maxima / 100) * 2) {
    return { ok: false, status: 400, code: 'CICLO_INVALIDO', message: 'El ciclo supera la duración de la escuela.' } as const;
  }
  const { serie, paridad: paridadSemestre } = cycleToSeries(ciclo);
  const placement = { planId, cursoId, ciclo, serie, paridadSemestre };
  // Auditar solo si esta transacción resolvió el pendiente.
  const [update] = await db.batch([
    db.prepare(`UPDATE plan_cursos SET ciclo = ?, serie = ?, paridad_semestre = ?, ubicacion_confirmada = 1
                WHERE id = ? AND plan_id = ? AND curso_id = ? AND ubicacion_confirmada = 0`)
      .bind(ciclo, serie, paridadSemestre, row.id, planId, cursoId),
    db.prepare(`INSERT INTO auditoria (usuario_id, accion, entidad, entidad_id, resultado, detalle_json, ip_origen)
                SELECT ?, 'CONFIRMAR_CICLO', 'plan_cursos', ?, 'EXITO', ?, ? WHERE changes() = 1`)
      .bind(usuarioId, String(row.id), JSON.stringify(placement), clientIp),
  ]);
  if (!update?.meta.changes) {
    return { ok: false, status: 409, code: 'CICLO_CONFIRMADO', message: 'El curso ya tiene ciclo. Actualiza el panel.' } as const;
  }
  cache.invalidateOfferingsCache();
  return { ok: true, ...placement } as const;
}

export async function createCourseAdmin(
  db: D1Database,
  cache: SelectiveCacheService,
  params: { usuarioId: number; input: CreateCourseInput; clientIp: string },
): Promise<{ ok: true; cursoId: number } | { ok: false; status: number; code: string; message: string }> {
  const targetPlan = await db
    .prepare(
      `SELECT pe.id AS plan_id, e.id AS escuela_id, e.nombre AS escuela_nombre, e.serie_maxima
       FROM planes_estudio pe
       JOIN programas p ON p.id = pe.programa_id
       JOIN escuelas e ON e.id = p.escuela_id
       WHERE pe.id = ?
       LIMIT 1`,
    )
    .bind(params.input.planId)
    .first<{ plan_id: number; escuela_id: number; escuela_nombre: string; serie_maxima: CourseSeries }>();

  if (!targetPlan) {
    return {
      ok: false,
      status: 404,
      code: 'PLAN_NO_ENCONTRADO',
      message: 'El plan de estudios destino no existe.',
    };
  }

  if (!isSeriesAllowedInSchool(params.input.serie, targetPlan.serie_maxima)) {
    return {
      ok: false,
      status: 400,
      code: 'SERIE_FUERA_DE_RANGO',
      message: `La ${targetPlan.escuela_nombre} solo admite asignaturas hasta la Serie ${targetPlan.serie_maxima}.`,
    };
  }

  const existing = await db
    .prepare('SELECT id FROM cursos WHERE codigo = ? LIMIT 1')
    .bind(params.input.codigo)
    .first<{ id: number }>();

  let cursoId: number;
  if (existing) {
    const alreadyInPlan = await db
      .prepare('SELECT id FROM plan_cursos WHERE plan_id = ? AND curso_id = ? LIMIT 1')
      .bind(targetPlan.plan_id, existing.id)
      .first<{ id: number }>();

    if (alreadyInPlan) {
      return {
        ok: false,
        status: 409,
        code: 'CURSO_DUPLICADO',
        message: `El curso ${params.input.codigo} ya está registrado en el plan seleccionado.`,
      };
    }
    cursoId = existing.id;
  } else {
    const insertCourse = await db
      .prepare(
        `INSERT INTO cursos (codigo, nombre, horas_teoria, horas_practica, horas_laboratorio, activo)
         VALUES (?, ?, ?, ?, ?, 1)`,
      )
      .bind(
        params.input.codigo,
        params.input.nombre,
        params.input.horasTeoria,
        params.input.horasPractica,
        params.input.horasLaboratorio,
      )
      .run();
    cursoId = insertCourse.meta.last_row_id;
  }

  await db
    .prepare(
      `INSERT INTO plan_cursos (plan_id, curso_id, nombre_asignatura, ciclo, serie, paridad_semestre, creditos, tipo)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      targetPlan.plan_id,
      cursoId,
      params.input.nombre,
      params.input.ciclo,
      params.input.serie,
      params.input.paridadSemestre,
      params.input.creditos,
      params.input.tipo,
    )
    .run();

  await recordAudit(db, {
    usuarioId: params.usuarioId,
    accion: 'CREAR_CURSO',
    entidad: 'cursos',
    entidadId: String(cursoId),
    resultado: 'EXITO',
    detalle: {
      codigo: params.input.codigo,
      nombre: params.input.nombre,
      planId: targetPlan.plan_id,
      serie: params.input.serie,
      paridad: params.input.paridadSemestre,
    },
    ipOrigen: params.clientIp,
  });

  cache.invalidateOfferingsCache();
  return { ok: true, cursoId };
}

export async function createSectionAdmin(
  db: D1Database,
  cache: SelectiveCacheService,
  params: { usuarioId: number; input: CreateSectionInput; clientIp: string },
): Promise<{ ok: true; seccionId: number } | { ok: false; status: number; code: string; message: string }> {
  const period = params.input.periodoId
    ? await db.prepare('SELECT id, codigo, estado FROM periodos_academicos WHERE id = ?')
        .bind(params.input.periodoId).first<{ id: number; codigo: string; estado: string }>()
    : await getCurrentOrLatestPeriod(db);
  if (!period || period.estado === 'CERRADO') {
    return { ok: false, status: 409, code: 'PERIODO_NO_DISPONIBLE', message: 'Selecciona un periodo que admita preparar secciones.' };
  }
  const course = await db
    .prepare('SELECT id, codigo FROM cursos WHERE id = ? LIMIT 1')
    .bind(params.input.cursoId)
    .first<{ id: number; codigo: string }>();

  if (!course) {
    return { ok: false, status: 404, code: 'CURSO_NO_ENCONTRADO', message: 'El curso no existe.' };
  }

  const owner = await db
      .prepare(
        `SELECT p.escuela_id
         FROM plan_cursos pc
         JOIN planes_estudio pe ON pe.id = pc.plan_id
         JOIN programas p ON p.id = pe.programa_id
         WHERE pc.curso_id = ? AND pe.activo = 1 AND pc.ubicacion_confirmada = 1
           AND (? IS NULL OR p.escuela_id = ?)
         ORDER BY pe.id
         LIMIT 1`,
      )
      .bind(params.input.cursoId, params.input.escuelaId ?? null, params.input.escuelaId ?? null)
      .first<{ escuela_id: number }>();
  if (!owner) {
    return { ok: false, status: 422, code: 'CURSO_FUERA_DE_MALLA', message: 'El curso debe pertenecer a una malla vigente de la escuela y tener semestre confirmado.' };
  }
  const escuelaId = owner.escuela_id;

  const dup = await db
    .prepare(
      'SELECT id FROM secciones WHERE curso_id = ? AND periodo_id = ? AND escuela_id = ? AND codigo_seccion = ? LIMIT 1',
    )
    .bind(params.input.cursoId, period.id, escuelaId, params.input.codigoSeccion)
    .first<{ id: number }>();

  if (dup) {
    return {
      ok: false,
      status: 409,
      code: 'SECCION_DUPLICADA',
      message: `La sección ${params.input.codigoSeccion} de ${course.codigo} ya existe en ${period.codigo} para esta escuela.`,
    };
  }

  const insertSection = db
    .prepare(
      `INSERT INTO secciones (curso_id, periodo_id, escuela_id, codigo_seccion, docente, aula, capacidad_maxima, vacantes_ocupadas, activa)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`,
    )
    .bind(
      params.input.cursoId,
      period.id,
      escuelaId,
      params.input.codigoSeccion,
      params.input.docente,
      params.input.aula,
      params.input.capacidadMaxima,
      period.estado === 'ACTIVO' ? 1 : 0,
    );
  const lookup = 'SELECT id FROM secciones WHERE curso_id = ? AND periodo_id = ? AND escuela_id = ? AND codigo_seccion = ?';
  const scope = [params.input.cursoId, period.id, escuelaId, params.input.codigoSeccion];

  const scheduleStatements = params.input.horarios.map((h) =>
    db
      .prepare(
        `INSERT INTO horarios (seccion_id, dia_semana, hora_inicio, hora_fin, tipo_sesion, aula_detalle)
         VALUES ((${lookup}), ?, ?, ?, ?, ?)`,
      )
      .bind(...scope, h.diaSemana, h.horaInicio, h.horaFin, h.tipoSesion, h.aulaDetalle),
  );

  const audit = db.prepare(
    `INSERT INTO auditoria (usuario_id, accion, entidad, entidad_id, resultado, detalle_json, ip_origen)
     VALUES (?, 'CREAR_SECCION', 'secciones', CAST((${lookup}) AS TEXT), 'EXITO', ?, ?)`,
  ).bind(params.usuarioId, ...scope,
    JSON.stringify({ curso: course.codigo, seccion: params.input.codigoSeccion, capacidad: params.input.capacidadMaxima }),
    params.clientIp);
  let seccionId: number;
  try {
    const [inserted] = await db.batch([insertSection, ...scheduleStatements, audit]);
    if (!inserted) throw new Error('La sección no pudo registrarse.');
    seccionId = inserted.meta.last_row_id;
  } catch (error) {
    if (!String(error).includes('UNIQUE constraint failed: secciones.')) throw error;
    return { ok: false, status: 409, code: 'SECCION_DUPLICADA', message: 'La sección ya existe en el periodo y escuela.' };
  }

  cache.invalidateOfferingsCache();
  return { ok: true, seccionId };
}

export async function updateSectionCapacityAdmin(
  db: D1Database,
  cache: SelectiveCacheService,
  params: { usuarioId: number; seccionId: number; capacidadMaxima: number; clientIp: string },
): Promise<
  | { ok: true; seccionId: number; capacidadMaxima: number; vacantesOcupadas: number }
  | { ok: false; status: number; code: string; message: string }
> {
  const existing = await db
    .prepare('SELECT id, vacantes_ocupadas, capacidad_maxima FROM secciones WHERE id = ? LIMIT 1')
    .bind(params.seccionId)
    .first<{ id: number; vacantes_ocupadas: number; capacidad_maxima: number }>();

  if (!existing) {
    return { ok: false, status: 404, code: 'SECCION_NO_ENCONTRADA', message: 'Sección no encontrada.' };
  }

  if (params.capacidadMaxima < existing.vacantes_ocupadas) {
    return {
      ok: false,
      status: 400,
      code: 'CAPACIDAD_MENOR_OCUPADAS',
      message: `No puedes reducir la capacidad a ${params.capacidadMaxima} porque ya existen ${existing.vacantes_ocupadas} vacantes ocupadas.`,
    };
  }
  if (existing.vacantes_ocupadas === existing.capacidad_maxima && params.capacidadMaxima > existing.capacidad_maxima) {
    return { ok: false, status: 422, code: 'MOTIVO_REQUERIDO', message: 'Usa la ampliación con motivo para una sección llena.' };
  }

  const upd = await db
    .prepare('UPDATE secciones SET capacidad_maxima = ? WHERE id = ? AND ? >= vacantes_ocupadas')
    .bind(params.capacidadMaxima, params.seccionId, params.capacidadMaxima)
    .run();

  if ((upd.meta?.changes ?? 0) === 0) {
    return {
      ok: false,
      status: 409,
      code: 'CAPACIDAD_MENOR_OCUPADAS',
      message: `No puedes reducir la capacidad a ${params.capacidadMaxima} por debajo de la ocupación vigente.`,
    };
  }

  await recordAudit(db, {
    usuarioId: params.usuarioId,
    accion: 'ACTUALIZAR_CAPACIDAD',
    entidad: 'secciones',
    entidadId: String(params.seccionId),
    resultado: 'EXITO',
    detalle: { anterior: existing.capacidad_maxima, nueva: params.capacidadMaxima },
    ipOrigen: params.clientIp,
  });

  cache.invalidateOfferingsCache();
  return {
    ok: true,
    seccionId: params.seccionId,
    capacidadMaxima: params.capacidadMaxima,
    vacantesOcupadas: existing.vacantes_ocupadas,
  };
}

export async function updatePaymentAdmin(
  db: D1Database,
  params: { usuarioId: number; paymentId: number; estado: PaymentStatus; clientIp: string },
): Promise<{ ok: true } | { ok: false; status: number; code: string; message: string }> {
  const existing = await db
    .prepare('SELECT id, estudiante_id FROM pagos WHERE id = ? LIMIT 1')
    .bind(params.paymentId)
    .first<{ id: number; estudiante_id: number }>();

  if (!existing) {
    return { ok: false, status: 404, code: 'PAGO_NO_ENCONTRADO', message: 'Registro de pago no encontrado.' };
  }

  await db
    .prepare(`UPDATE pagos SET estado = ?, updated_at = datetime('now') WHERE id = ?`)
    .bind(params.estado, params.paymentId)
    .run();

  await recordAudit(db, {
    usuarioId: params.usuarioId,
    accion: 'ADMIN_ACTUALIZAR_PAGO',
    entidad: 'pagos',
    entidadId: String(params.paymentId),
    resultado: 'EXITO',
    detalle: { estado: params.estado },
    ipOrigen: params.clientIp,
  });

  return { ok: true };
}

export async function getAuditLogs(db: D1Database, limit = 40): Promise<AuditLogEntry[]> {
  const res = await db
    .prepare(
      `SELECT a.id, a.usuario_id, u.username, a.accion, a.entidad, a.entidad_id,
              a.resultado, a.detalle_json, a.ip_origen, a.created_at
       FROM auditoria a
       LEFT JOIN usuarios u ON u.id = a.usuario_id
       ORDER BY a.id DESC
       LIMIT ?`,
    )
    .bind(limit)
    .all<{
      id: number;
      usuario_id: number | null;
      username: string | null;
      accion: string;
      entidad: string;
      entidad_id: string | null;
      resultado: 'EXITO' | 'RECHAZO' | 'ERROR';
      detalle_json: string;
      ip_origen: string;
      created_at: string;
    }>();

  return res.results.map((r) => ({
    id: r.id,
    usuarioId: r.usuario_id,
    username: r.username,
    accion: r.accion,
    entidad: r.entidad,
    entidadId: r.entidad_id,
    resultado: r.resultado,
    detalleJson: r.detalle_json,
    ipOrigen: r.ip_origen,
    createdAt: r.created_at,
  }));
}

/**
 * CU-09: Consultar auditoria paginada con cursor y filtros
 */
export async function getAuditLogsPaginated(
  db: D1Database,
  params: {
    limit?: number;
    cursor?: number | null;
    accion?: string | null;
    entidad?: string | null;
    resultado?: string | null;
  },
): Promise<{ logs: AuditLogEntry[]; nextCursor: number | null }> {
  const limit = Math.min(Math.max(params.limit ?? 25, 1), 100);
  const where: string[] = [];
  const binds: Array<string | number> = [];

  if (params.cursor !== undefined && params.cursor !== null) {
    where.push('a.id < ?');
    binds.push(params.cursor);
  }
  if (params.accion) {
    where.push('a.accion = ?');
    binds.push(params.accion);
  }
  if (params.entidad) {
    where.push('a.entidad = ?');
    binds.push(params.entidad);
  }
  if (params.resultado) {
    where.push('a.resultado = ?');
    binds.push(params.resultado);
  }

  const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const res = await db
    .prepare(
      `SELECT a.id, a.usuario_id, u.username, a.accion, a.entidad, a.entidad_id,
              a.resultado, a.detalle_json, a.ip_origen, a.created_at
       FROM auditoria a
       LEFT JOIN usuarios u ON u.id = a.usuario_id
       ${whereClause}
       ORDER BY a.id DESC
       LIMIT ?`,
    )
    .bind(...binds, limit + 1)
    .all<{
      id: number;
      usuario_id: number | null;
      username: string | null;
      accion: string;
      entidad: string;
      entidad_id: string | null;
      resultado: 'EXITO' | 'RECHAZO' | 'ERROR';
      detalle_json: string;
      ip_origen: string;
      created_at: string;
    }>();

  const hasMore = res.results.length > limit;
  const slice = hasMore ? res.results.slice(0, limit) : res.results;
  const logs: AuditLogEntry[] = slice.map((r) => ({
    id: r.id,
    usuarioId: r.usuario_id,
    username: r.username,
    accion: r.accion,
    entidad: r.entidad,
    entidadId: r.entidad_id,
    resultado: r.resultado,
    detalleJson: r.detalle_json,
    ipOrigen: r.ip_origen,
    createdAt: r.created_at,
  }));

  return {
    logs,
    nextCursor: hasMore && logs.length > 0 ? logs[logs.length - 1]!.id : null,
  };
}

/**
 * CU-07: Gestionar periodos academicos (crear en CONFIGURACION, activar, cerrar)
 */
export async function listPeriodsAdmin(db: D1Database) {
  const res = await db
    .prepare(
      `SELECT id, codigo, nombre, fecha_inicio, fecha_fin, estado, fase
       FROM periodos_academicos
       ORDER BY id DESC`,
    )
    .all<{
      id: number;
      codigo: string;
      nombre: string;
      fecha_inicio: string;
      fecha_fin: string;
      estado: 'PLANIFICADO' | 'CONFIGURACION' | 'ACTIVO' | 'CERRADO';
      fase: string;
    }>();

  return res.results.map((r) => ({
    id: r.id,
    codigo: r.codigo,
    nombre: r.nombre,
    fechaInicio: r.fecha_inicio,
    fechaFin: r.fecha_fin,
    estado: r.estado,
    fase: r.fase,
  }));
}

export async function createPeriodAdmin(
  db: D1Database,
  params: {
    usuarioId: number;
    codigo: string;
    nombre: string;
    fechaInicio: string;
    fechaFin: string;
    fase?: string;
    clientIp: string;
  },
): Promise<
  | { ok: true; periodId: number; codigo: string; estado: string }
  | { ok: false; status: number; code: string; message: string }
> {
  const codigo = params.codigo.trim().toUpperCase();
  const nombre = params.nombre.trim();
  if (!/^\d{4}-(?:[012]|I|II|V)$/.test(codigo) || nombre.length < 4) {
    return { ok: false, status: 400, code: 'VALIDACION_PERIODO', message: 'Ingresa un código de periodo válido, como 2026-2, y su nombre.' };
  }
  if (!params.fechaInicio || !params.fechaFin || params.fechaInicio >= params.fechaFin) {
    return { ok: false, status: 400, code: 'FECHAS_INVALIDAS', message: 'La fecha de inicio debe ser anterior a la fecha de fin.' };
  }

  const dup = await db
    .prepare('SELECT id FROM periodos_academicos WHERE codigo = ? LIMIT 1')
    .bind(codigo)
    .first<{ id: number }>();
  if (dup) {
    return { ok: false, status: 409, code: 'PERIODO_DUPLICADO', message: `Ya existe un periodo con el código ${codigo}.` };
  }

  const ins = await db
    .prepare(
      `INSERT INTO periodos_academicos (codigo, nombre, fecha_inicio, fecha_fin, estado, fase)
       VALUES (?, ?, ?, ?, 'CONFIGURACION', ?)`,
    )
    .bind(codigo, nombre, params.fechaInicio, params.fechaFin, params.fase?.trim() || 'Fase Regular')
    .run();

  const periodId = Number(ins.meta.last_row_id);
  await recordAudit(db, {
    usuarioId: params.usuarioId,
    accion: 'CREAR_PERIODO',
    entidad: 'periodos_academicos',
    entidadId: codigo,
    resultado: 'EXITO',
    detalle: { periodId, codigo, estado: 'CONFIGURACION' },
    ipOrigen: params.clientIp,
  });

  return { ok: true, periodId, codigo, estado: 'CONFIGURACION' };
}

export async function updatePeriodStatusAdmin(
  db: D1Database,
  cache: SelectiveCacheService,
  params: {
    usuarioId: number;
    periodId: number;
    estado: 'CONFIGURACION' | 'ACTIVO' | 'CERRADO';
    clientIp: string;
  },
): Promise<
  | { ok: true; periodId: number; anterior: string; nuevo: string }
  | { ok: false; status: number; code: string; message: string }
> {
  const current = await db
    .prepare('SELECT id, codigo, estado FROM periodos_academicos WHERE id = ? LIMIT 1')
    .bind(params.periodId)
    .first<{ id: number; codigo: string; estado: string }>();

  if (!current) {
    return { ok: false, status: 404, code: 'PERIODO_NO_ENCONTRADO', message: 'Periodo académico no encontrado.' };
  }

  // Transiciones validas segun CU-07: CONFIGURACION/PLANIFICADO -> ACTIVO -> CERRADO
  const validTransitions: Record<string, string[]> = {
    PLANIFICADO: ['CONFIGURACION', 'ACTIVO'],
    CONFIGURACION: ['ACTIVO'],
    ACTIVO: ['CERRADO'],
    CERRADO: [],
  };
  const allowed = validTransitions[current.estado] ?? [];
  if (!allowed.includes(params.estado)) {
    return {
      ok: false,
      status: 409,
      code: 'TRANSICION_PERIODO_INVALIDA',
      message: `No se permite cambiar el periodo ${current.codigo} de ${current.estado} a ${params.estado}.`,
    };
  }

  const statements: D1PreparedStatement[] = [];
  if (params.estado === 'ACTIVO') {
    statements.push(db.prepare(
      "UPDATE periodos_academicos SET estado = 'CERRADO' WHERE estado = 'ACTIVO' AND id <> ?",
    ).bind(params.periodId));
  }
  statements.push(
    db.prepare(`UPDATE periodos_academicos SET estado = CASE WHEN estado = ? THEN ? ELSE NULL END
      WHERE id = ?`).bind(current.estado, params.estado, params.periodId),
    db.prepare(
      `INSERT INTO auditoria (usuario_id, accion, entidad, entidad_id, resultado, detalle_json, ip_origen)
       VALUES (?, 'CAMBIAR_ESTADO_PERIODO', 'periodos_academicos', ?, 'EXITO', ?, ?)`,
    ).bind(params.usuarioId, current.codigo, JSON.stringify({ anterior: current.estado, posterior: params.estado }), params.clientIp),
  );
  try {
    await db.batch(statements);
  } catch (error) {
    if (!String(error).includes('periodos_academicos.estado')) throw error;
    return { ok: false, status: 409, code: 'PERIODO_DESACTUALIZADO', message: 'El estado del periodo cambió. Actualiza los datos.' };
  }

  cache.clearAll();
  return { ok: true, periodId: params.periodId, anterior: current.estado, nuevo: params.estado };
}

/**
 * RF-16 / CU-10: Gestion de ventanas de matricula por grupo/cohorte en America/Lima
 */
async function getWindowPeriod(db: D1Database, periodoId?: number | null) {
  if (periodoId != null) {
    return db.prepare('SELECT id, estado FROM periodos_academicos WHERE id = ?')
      .bind(periodoId).first<{ id: number; estado: string }>();
  }
  const current = await getCurrentOrLatestPeriod(db);
  return current?.estado === 'ACTIVO' ? current : null;
}

export async function listWindowsAdmin(db: D1Database, periodoId?: number | null): Promise<AdminEnrollmentWindow[] | null> {
  const period = await getWindowPeriod(db, periodoId);
  if (!period) return null;
  const res = await db
    .prepare(
      `SELECT id, periodo_id, condicion_academica, cohorte, inicio_iso, cierre_iso, habilitada_oti, updated_at
       FROM ventanas_matricula
       WHERE periodo_id = ?
       ORDER BY cohorte DESC, condicion_academica, id`,
    )
    .bind(period.id)
    .all<{
      id: number;
      periodo_id: number;
      condicion_academica: EnrollmentWindowInput['condicionAcademica'];
      cohorte: EnrollmentWindowInput['cohorte'];
      inicio_iso: string;
      cierre_iso: string;
      habilitada_oti: number;
      updated_at: string;
    }>();

  const now = Date.now();
  return res.results.map((r) => {
    const start = Date.parse(r.inicio_iso);
    const end = Date.parse(r.cierre_iso);
    let estado: AdminEnrollmentWindow['estado'];
    if (!r.habilitada_oti) estado = 'DESHABILITADO';
    else if (period.estado === 'CERRADO' || !(start < end) || end <= now) estado = 'CERRADO';
    else if (period.estado !== 'ACTIVO') estado = 'PENDIENTE_PERIODO';
    else estado = now < start ? 'PROGRAMADO' : 'ABIERTO';
    return {
      id: r.id,
      periodoId: r.periodo_id,
      condicionAcademica: r.condicion_academica,
      cohorte: r.cohorte,
      inicioIso: r.inicio_iso,
      cierreIso: r.cierre_iso,
      habilitadaOti: r.habilitada_oti === 1,
      updatedAt: r.updated_at,
      estado,
    };
  });
}

function parseLimaWindowTime(value: string): number {
  const limaDateTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?-05:00$/;
  if (!limaDateTime.test(value)) return NaN;
  const epoch = Date.parse(value);
  if (!Number.isFinite(epoch)) return NaN;
  const limaTime = new Date(epoch - 5 * 60 * 60 * 1000).toISOString().slice(0, 19);
  return limaTime === value.slice(0, 19) ? epoch : NaN;
}

export async function setWindowEnabledAdmin(
  db: D1Database,
  params: { id: number; habilitadaOti: boolean; usuarioId: number; clientIp: string },
) {
  const row = await db.prepare('SELECT id FROM ventanas_matricula WHERE id = ?').bind(params.id).first();
  if (!row) return { ok: false, status: 404, code: 'TURNO_NO_ENCONTRADO', message: 'El turno ya no existe.' } as const;
  const [update] = await db.batch([
    db.prepare(`UPDATE ventanas_matricula SET habilitada_oti = ?, updated_at = datetime('now')
      WHERE id = ? AND (? = 0 OR (
        julianday(cierre_iso) > julianday('now') AND julianday(inicio_iso) < julianday(cierre_iso)
        AND EXISTS (SELECT 1 FROM periodos_academicos p WHERE p.id = periodo_id AND p.estado <> 'CERRADO')
      ))`).bind(params.habilitadaOti ? 1 : 0, params.id, params.habilitadaOti ? 1 : 0),
    db.prepare(`INSERT INTO auditoria (usuario_id, accion, entidad, entidad_id, resultado, detalle_json, ip_origen)
      SELECT ?, ?, 'ventanas_matricula', ?, 'EXITO', ?, ? WHERE changes() = 1`)
      .bind(params.usuarioId, params.habilitadaOti ? 'ACTIVAR_TURNO' : 'DESACTIVAR_TURNO',
        String(params.id), JSON.stringify({ habilitadaOti: params.habilitadaOti }), params.clientIp),
  ]);
  if (!update?.meta.changes) return {
    ok: false, status: 409, code: 'TURNO_VENCIDO',
    message: 'El turno venció o el periodo está cerrado. Revisa las fechas antes de activarlo.',
  } as const;
  return { ok: true } as const;
}

export async function upsertWindowAdmin(
  db: D1Database,
  params: Omit<EnrollmentWindowInput, 'periodoId' | 'cohorte'> & {
    usuarioId: number;
    periodoId?: number;
    cohorte?: EnrollmentWindowInput['cohorte'];
    clientIp: string;
  },
): Promise<
  | { ok: true; periodoId: number; condicionAcademica: string; cohorte: string; habilitadaOti: boolean }
  | { ok: false; status: number; code: string; message: string }
> {
  if (!(parseLimaWindowTime(params.inicioIso) < parseLimaWindowTime(params.cierreIso))) {
    return {
      ok: false,
      status: 400,
      code: 'VENTANA_FECHAS_INVALIDAS',
      message: 'Ingresa fechas válidas en hora de Lima. El inicio debe ser anterior al cierre.',
    };
  }
  const period = await getWindowPeriod(db, params.periodoId);
  if (!period) {
    return { ok: false, status: 404, code: 'PERIODO_NO_ENCONTRADO', message: 'Periodo académico no encontrado.' };
  }
  const cohorte = params.cohorte ?? 'REGULAR';
  const habilitada = params.habilitadaOti ? 1 : 0;

  await db.batch([
    db.prepare(
      `INSERT INTO ventanas_matricula (periodo_id, condicion_academica, cohorte, inicio_iso, cierre_iso, habilitada_oti, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(periodo_id, condicion_academica, cohorte)
       DO UPDATE SET inicio_iso = excluded.inicio_iso,
                     cierre_iso = excluded.cierre_iso,
                     habilitada_oti = excluded.habilitada_oti,
                     updated_at = datetime('now')`,
    )
      .bind(period.id, params.condicionAcademica, cohorte, params.inicioIso, params.cierreIso, habilitada),
    db.prepare(
      `INSERT INTO auditoria (usuario_id, accion, entidad, entidad_id, resultado, detalle_json, ip_origen)
       VALUES (?, 'CONFIGURAR_VENTANA_MATRICULA', 'ventanas_matricula', ?, 'EXITO', ?, ?)`,
    ).bind(
      params.usuarioId,
      `${period.id}:${params.condicionAcademica}:${cohorte}`,
      JSON.stringify({ inicioIso: params.inicioIso, cierreIso: params.cierreIso, habilitadaOti: params.habilitadaOti }),
      params.clientIp,
    ),
  ]);

  return {
    ok: true,
    periodoId: period.id,
    condicionAcademica: params.condicionAcademica,
    cohorte,
    habilitadaOti: params.habilitadaOti,
  };
}

/**
 * RF-20 / CU-14: Politicas academicas versionadas por periodo, plan y condicion
 */
export async function listPoliciesAdmin(db: D1Database, periodoId?: number | null) {
  const period = periodoId ? { id: periodoId } : await getActivePeriod(db);
  const res = await db
    .prepare(
      `SELECT id, periodo_id, plan_id, condicion_academica, max_creditos, version, vigente, created_at
       FROM politicas_academicas
       WHERE periodo_id = ?
       ORDER BY condicion_academica ASC, version DESC`,
    )
    .bind(period.id)
    .all<{
      id: number;
      periodo_id: number;
      plan_id: number | null;
      condicion_academica: 'REGULAR' | 'TERCIO_SUPERIOR' | 'OBSERVADO';
      max_creditos: number;
      version: number;
      vigente: number;
      created_at: string;
    }>();

  return res.results.map((r) => ({
    id: r.id,
    periodoId: r.periodo_id,
    planId: r.plan_id,
    condicionAcademica: r.condicion_academica,
    maxCreditos: r.max_creditos,
    version: r.version,
    vigente: r.vigente === 1,
    createdAt: r.created_at,
  }));
}

export async function createPolicyAdmin(
  db: D1Database,
  params: {
    usuarioId: number;
    periodoId?: number;
    planId?: number | null;
    condicionAcademica: 'REGULAR' | 'TERCIO_SUPERIOR' | 'OBSERVADO';
    maxCreditos: number;
    clientIp: string;
  },
): Promise<
  | { ok: true; policyId: number; version: number; maxCreditos: number }
  | { ok: false; status: number; code: string; message: string }
> {
  const ceiling = params.condicionAcademica === 'TERCIO_SUPERIOR' ? 26 : 22;
  if (!Number.isInteger(params.maxCreditos) || params.maxCreditos < 1 || params.maxCreditos > ceiling) {
    return {
      ok: false,
      status: 400,
      code: 'POLITICA_CREDITOS_INVALIDA',
      message: `El tope debe ser un entero entre 1 y ${ceiling} créditos.`,
    };
  }
  const period = params.periodoId
    ? await db.prepare('SELECT id, estado FROM periodos_academicos WHERE id = ?')
        .bind(params.periodoId).first<{ id: number; estado: string }>()
    : await getCurrentOrLatestPeriod(db);
  if (!period) return { ok: false, status: 404, code: 'PERIODO_NO_ENCONTRADO', message: 'Periodo académico no encontrado.' };
  if (period.estado === 'CERRADO') {
    return { ok: false, status: 409, code: 'PERIODO_CERRADO', message: 'El periodo cerrado conserva sus políticas.' };
  }
  const planId = params.planId ?? null;

  const scope = 'periodo_id = ? AND condicion_academica = ? AND plan_id IS ?';
  const bindings = [period.id, params.condicionAcademica, planId];
  const [, , result] = await db.batch<{ id: number; version: number }>([
    db.prepare(`UPDATE politicas_academicas SET vigente = 0 WHERE ${scope} AND vigente = 1`).bind(...bindings),
    db.prepare(
      `INSERT INTO politicas_academicas (periodo_id, plan_id, condicion_academica, max_creditos, version, vigente)
       SELECT ?, ?, ?, ?, COALESCE(MAX(version), 0) + 1, 1 FROM politicas_academicas WHERE ${scope}`,
    ).bind(period.id, planId, params.condicionAcademica, params.maxCreditos, ...bindings),
    db.prepare(`SELECT id, version FROM politicas_academicas WHERE ${scope} AND vigente = 1 ORDER BY id DESC LIMIT 1`)
      .bind(...bindings),
    db.prepare(
      `INSERT INTO auditoria (usuario_id, accion, entidad, entidad_id, resultado, detalle_json, ip_origen)
       SELECT ?, 'PUBLICAR_POLITICA_ACADEMICA', 'politicas_academicas', CAST(id AS TEXT), 'EXITO',
         json_object('periodoId', periodo_id, 'planId', plan_id, 'condicionAcademica', condicion_academica,
                     'maxCreditos', max_creditos, 'version', version), ?
       FROM politicas_academicas WHERE ${scope} AND vigente = 1 ORDER BY id DESC LIMIT 1`,
    ).bind(params.usuarioId, params.clientIp, ...bindings),
  ]);
  const policy = result?.results[0];
  if (!policy) throw new Error('No se pudo recuperar la versión publicada.');
  return { ok: true, policyId: policy.id, version: policy.version, maxCreditos: params.maxCreditos };
}

/**
 * Deduce la paridad del periodo academico a partir de su codigo (ej. 2025-I -> IMPAR, 2026-2 -> PAR).
 */
export function inferPeriodParity(periodCode: string): SemesterParity {
  const upper = periodCode.trim().toUpperCase();
  if (/(?:^|[-\s])(?:II|2|PAR)$/.test(upper)) {
    return 'PAR';
  }
  return 'IMPAR';
}

/**
 * RN-10 / CU-07: Listar bloques de oferta preparados o publicados por escuela y plan
 */
export async function listOfferBlocksAdmin(
  db: D1Database,
  params: { periodoId?: number | null; escuelaId: number; planId: number },
) {
  const period = params.periodoId
    ? await db
        .prepare('SELECT id, codigo, nombre, estado FROM periodos_academicos WHERE id = ? LIMIT 1')
        .bind(params.periodoId)
        .first<{ id: number; codigo: string; nombre: string; estado: string }>()
    : await getActivePeriod(db);

  if (!period) return { periodo: null, blocks: [] };

  const res = await db
    .prepare(
      `SELECT id, periodo_id, escuela_id, plan_id, serie, paridad_semestre, cohorte, estado,
              electivos_ids_json, version, publicado_at, updated_at
       FROM bloques_oferta
       WHERE periodo_id = ? AND escuela_id = ? AND plan_id = ?
       ORDER BY serie ASC, cohorte ASC`,
    )
    .bind(period.id, params.escuelaId, params.planId)
    .all<{
      id: number;
      periodo_id: number;
      escuela_id: number;
      plan_id: number;
      serie: CourseSeries;
      paridad_semestre: SemesterParity;
      cohorte: 'REGULAR' | 'INGRESANTE';
      estado: 'PREPARACION' | 'PUBLICADO' | 'CERRADO';
      electivos_ids_json: string;
      version: number;
      publicado_at: string | null;
      updated_at: string;
    }>();

  return {
    periodo: period,
    blocks: res.results.map((r) => ({
      id: r.id,
      periodoId: r.periodo_id,
      escuelaId: r.escuela_id,
      planId: r.plan_id,
      serie: r.serie,
      paridadSemestre: r.paridad_semestre,
      cohorte: r.cohorte,
      estado: r.estado,
      electivosIds: JSON.parse(r.electivos_ids_json || '[]') as number[],
      version: r.version,
      publicadoAt: r.publicado_at,
      updatedAt: r.updated_at,
    })),
  };
}

/**
 * RN-11 & RN-12 / CU-08 (CA-13, CA-14):
 * Prepara de forma idempotente un bloque de oferta por escuela/plan/series creando grupos A y B
 * con horarios y capacidades iniciales independientes, validando:
 * - Ingresantes (serie 100): obligatorios de primer ciclo según su malla; requiere publicación expresa en semestre par.
 * - Series superiores (200..700): obligatorios de la paridad + hasta 2 electivos maximo por serie y malla.
 */
export async function prepareOfferBlockAdmin(
  db: D1Database,
  params: {
    usuarioId: number;
    periodoId?: number;
    escuelaId: number;
    planId: number;
    series: number[];
    paridadSemestre?: SemesterParity;
    cohorte?: 'REGULAR' | 'INGRESANTE';
    capacidadInicialA?: number;
    capacidadInicialB?: number;
    electivosPorSerie?: Record<number, number[]>;
    publicacionExpresaIngresante?: boolean;
    requestId?: string;
    clientIp: string;
  },
): Promise<
  | {
      ok: true;
      periodoId: number;
      paridadSemestre: SemesterParity;
      seriesPreparadas: number[];
      cursosPreparados: number;
      seccionesAseguradas: number;
    }
  | { ok: false; status: number; code: string; message: string }
> {
  const period = params.periodoId
    ? await db
        .prepare('SELECT id, codigo, nombre, estado FROM periodos_academicos WHERE id = ? LIMIT 1')
        .bind(params.periodoId)
        .first<{ id: number; codigo: string; nombre: string; estado: string }>()
    : await getActivePeriod(db);

  if (!period) {
    return { ok: false, status: 404, code: 'PERIODO_NO_ENCONTRADO', message: 'Periodo académico no encontrado.' };
  }

  const school = await db
    .prepare('SELECT id, codigo, nombre, serie_maxima FROM escuelas WHERE id = ? AND activa = 1 LIMIT 1')
    .bind(params.escuelaId)
    .first<{ id: number; codigo: string; nombre: string; serie_maxima: number }>();

  if (!school) {
    return { ok: false, status: 404, code: 'ESCUELA_NO_ENCONTRADA', message: 'Escuela profesional no encontrada.' };
  }

  const capA = params.capacidadInicialA ?? 30;
  const capB = params.capacidadInicialB ?? 30;
  if (!Number.isInteger(capA) || capA < 1 || capA > 200 || !Number.isInteger(capB) || capB < 1 || capB > 200) {
    return {
      ok: false,
      status: 400,
      code: 'CAPACIDAD_INVALIDA',
      message: 'Las capacidades iniciales para los grupos A y B deben ser enteros entre 1 y 200.',
    };
  }

  const validPlan = await db.prepare(
    `SELECT pe.id FROM planes_estudio pe JOIN programas p ON p.id = pe.programa_id
     WHERE pe.id = ? AND p.escuela_id = ? AND pe.activo = 1`,
  ).bind(params.planId, school.id).first<{ id: number }>();
  if (!validPlan || period.estado === 'CERRADO') {
    return { ok: false, status: 422, code: 'BLOQUE_INVALIDO', message: 'El plan debe estar vigente en la escuela y el periodo debe admitir cambios.' };
  }

  const uniqueSeries = Array.from(new Set(params.series));
  if (!uniqueSeries.length || uniqueSeries.some((serie) =>
    ![100, 200, 300, 400, 500, 600, 700].includes(serie) || serie > school.serie_maxima
  )) {
    return {
      ok: false,
      status: 400,
      code: 'SERIES_INVALIDAS',
      message: `Debes seleccionar al menos una serie válida (100 a ${school.serie_maxima}).`,
    };
  }

  const paridad: SemesterParity = params.paridadSemestre ?? inferPeriodParity(period.codigo);
  const cohorte = params.cohorte ?? 'REGULAR';
  if (cohorte === 'INGRESANTE' && (uniqueSeries.length !== 1 || uniqueSeries[0] !== 100)) {
    return { ok: false, status: 422, code: 'SERIES_INVALIDAS', message: 'La cohorte ingresante corresponde a la serie 100.' };
  }
  const electivosMap = params.electivosPorSerie ?? {};
  if (paridad !== inferPeriodParity(period.codigo)) {
    return { ok: false, status: 422, code: 'PARIDAD_INCORRECTA', message: 'La paridad del bloque debe coincidir con el periodo académico.' };
  }

  // Validar composicion RN-11 antes de escribir
  const coursesToPrepare: Array<{ serie: number; cursoId: number; codigo: string }> = [];
  const resolvedElectivesBySerie = new Map<number, number[]>();

  for (const serie of uniqueSeries) {
    const requestedElectives = electivosMap[serie] ?? [];

    if (cohorte === 'INGRESANTE' && serie === 100) {
      if (paridad === 'PAR' && !params.publicacionExpresaIngresante) {
        return {
          ok: false,
          status: 422,
          code: 'INGRESANTE_SEMESTRE_PAR_REQUIERE_PUBLICACION_EXPRESA',
          message: 'Una cohorte ingresante en semestre par requiere publicación expresa de OTI (RN-11).',
        };
      }
      if (requestedElectives.length > 0) {
        return {
          ok: false,
          status: 422,
          code: 'INGRESANTE_SIN_ELECTIVOS',
          message: 'Los ingresantes de Serie 100 solo cursan los obligatorios de primer ciclo de su malla (RN-11).',
        };
      }

      const firstCycleRes = await db
        .prepare(
          `SELECT pc.curso_id, c.codigo
           FROM plan_cursos pc
           JOIN cursos c ON c.id = pc.curso_id
           WHERE pc.plan_id = ? AND pc.ciclo = 1 AND pc.serie = 100 AND pc.tipo = 'OBLIGATORIO'
             AND pc.ubicacion_confirmada = 1 AND c.activo = 1
           ORDER BY pc.id ASC`,
        )
        .bind(params.planId)
        .all<{ curso_id: number; codigo: string }>();

      if (firstCycleRes.results.length === 0) {
        return {
          ok: false,
          status: 422,
          code: 'CURSOS_PRIMER_CICLO_INVALIDOS',
          message: 'El plan debe tener cursos obligatorios activos y confirmados de primer ciclo.',
        };
      }
      for (const r of firstCycleRes.results) {
        coursesToPrepare.push({ serie, cursoId: r.curso_id, codigo: r.codigo });
      }
      resolvedElectivesBySerie.set(serie, []);
      continue;
    }

    // Series superiores o regulares: validar tope de 2 electivos por serie y malla (RN-11 / CA-13)
    if (requestedElectives.length > 2) {
      return {
        ok: false,
        status: 422,
        code: 'EXCESO_ELECTIVOS',
        message: `La Serie ${serie} excede el máximo de 2 electivos permitidos por serie y malla (RN-11).`,
      };
    }

    const obligRes = await db
      .prepare(
        `SELECT pc.curso_id, c.codigo
         FROM plan_cursos pc
         JOIN cursos c ON c.id = pc.curso_id
         WHERE pc.plan_id = ? AND pc.serie = ? AND pc.paridad_semestre = ? AND pc.tipo = 'OBLIGATORIO'
           AND pc.ubicacion_confirmada = 1 AND c.activo = 1
         ORDER BY pc.id ASC`,
      )
      .bind(params.planId, serie, paridad)
      .all<{ curso_id: number; codigo: string }>();

    for (const r of obligRes.results) {
      coursesToPrepare.push({ serie, cursoId: r.curso_id, codigo: r.codigo });
    }

    let selectedElectives: Array<{ curso_id: number; codigo: string }> = [];
    if (requestedElectives.length > 0) {
      const placeholders = requestedElectives.map(() => '?').join(',');
      const elRes = await db
        .prepare(
          `SELECT pc.curso_id, c.codigo
           FROM plan_cursos pc
           JOIN cursos c ON c.id = pc.curso_id
           WHERE pc.plan_id = ? AND pc.serie = ? AND pc.paridad_semestre = ? AND pc.tipo = 'ELECTIVO'
             AND pc.ubicacion_confirmada = 1 AND c.activo = 1 AND pc.curso_id IN (${placeholders})`,
        )
        .bind(params.planId, serie, paridad, ...requestedElectives)
        .all<{ curso_id: number; codigo: string }>();
      selectedElectives = elRes.results;
      if (serie < 200 || selectedElectives.length !== requestedElectives.length) {
        return { ok: false, status: 422, code: 'ELECTIVOS_INVALIDOS', message: 'Los electivos deben pertenecer a la serie, paridad y malla del bloque.' };
      }
    } else if (serie >= 200 && !(serie in electivosMap)) {
      const elRes = await db
        .prepare(
          `SELECT pc.curso_id, c.codigo
           FROM plan_cursos pc
           JOIN cursos c ON c.id = pc.curso_id
           WHERE pc.plan_id = ? AND pc.serie = ? AND pc.paridad_semestre = ? AND pc.tipo = 'ELECTIVO'
             AND pc.ubicacion_confirmada = 1 AND c.activo = 1
           ORDER BY pc.id ASC
           LIMIT 2`,
        )
        .bind(params.planId, serie, paridad)
        .all<{ curso_id: number; codigo: string }>();
      selectedElectives = elRes.results;
    }

    if (!obligRes.results.length && !selectedElectives.length) {
      return { ok: false, status: 422, code: 'BLOQUE_SIN_CURSOS', message: `La serie ${serie} carece de cursos activos para el periodo.` };
    }
    for (const el of selectedElectives) {
      coursesToPrepare.push({ serie, cursoId: el.curso_id, codigo: el.codigo });
    }
    resolvedElectivesBySerie.set(
      serie,
      selectedElectives.map((e) => e.curso_id),
    );
  }

  const existingBlocks = await db.prepare(
    `SELECT serie, paridad_semestre, electivos_ids_json
     FROM bloques_oferta WHERE periodo_id = ? AND escuela_id = ? AND plan_id = ?
       AND cohorte = ? AND estado = 'PUBLICADO'`,
  ).bind(period.id, school.id, params.planId, cohorte)
    .all<{ serie: number; paridad_semestre: SemesterParity; electivos_ids_json: string }>();
  for (const block of existingBlocks.results) {
    const electives = resolvedElectivesBySerie.get(block.serie);
    if (electives && (block.paridad_semestre !== paridad ||
      JSON.stringify([...electives].sort((a, b) => a - b)) !==
        JSON.stringify((JSON.parse(block.electivos_ids_json) as number[]).sort((a, b) => a - b)))) {
      return { ok: false, status: 409, code: 'BLOQUE_YA_PUBLICADO', message: 'La composición de un bloque publicado ya está vigente.' };
    }
  }

  // Crear de forma idempotente los grupos A y B con horarios y capacidades independientes (RN-12 / CA-14)
  const statements: D1PreparedStatement[] = [];
  const sectionsEnsured = coursesToPrepare.length * 2;
  const daysA = ['LUNES', 'MIERCOLES', 'VIERNES'] as const;
  const daysB = ['MARTES', 'JUEVES', 'SABADO'] as const;

  for (let idx = 0; idx < coursesToPrepare.length; idx++) {
    const item = coursesToPrepare[idx]!;
    const groups = [
      {
        code: 'A',
        cap: capA,
        docente: `Docente Titular A — ${school.codigo}`,
        aula: `Pab. ${school.codigo} ${item.serie / 100}01`,
        dia: daysA[idx % daysA.length]!,
        hi: `${String(8 + (idx % 4) * 2).padStart(2, '0')}:00`,
        hf: `${String(10 + (idx % 4) * 2).padStart(2, '0')}:00`,
      },
      {
        code: 'B',
        cap: capB,
        docente: `Docente Titular B — ${school.codigo}`,
        aula: `Pab. ${school.codigo} ${item.serie / 100}02`,
        dia: daysB[idx % daysB.length]!,
        hi: `${String(8 + (idx % 4) * 2).padStart(2, '0')}:00`,
        hf: `${String(10 + (idx % 4) * 2).padStart(2, '0')}:00`,
      },
    ];

    for (const g of groups) {
      statements.push(
        db.prepare(
          `INSERT INTO secciones (curso_id, periodo_id, escuela_id, codigo_seccion, docente, aula, capacidad_maxima, vacantes_ocupadas, activa)
           VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0)
          ON CONFLICT(curso_id, periodo_id, escuela_id, codigo_seccion) DO NOTHING`,
        ).bind(item.cursoId, period.id, school.id, g.code, g.docente, g.aula, g.cap),
        db.prepare(
          `INSERT INTO horarios (seccion_id, dia_semana, hora_inicio, hora_fin, tipo_sesion, aula_detalle)
           SELECT s.id, ?, ?, ?, 'TEORIA', ? FROM secciones s
           WHERE s.curso_id = ? AND s.periodo_id = ? AND s.escuela_id = ? AND s.codigo_seccion = ?
             AND NOT EXISTS (SELECT 1 FROM horarios h WHERE h.seccion_id = s.id)`,
        ).bind(g.dia, g.hi, g.hf, g.aula, item.cursoId, period.id, school.id, g.code),
      );
    }
  }

  for (const serie of uniqueSeries) {
    const electives = JSON.stringify(resolvedElectivesBySerie.get(serie) ?? []);
    statements.push(db.prepare(
      `INSERT INTO bloques_oferta (periodo_id, escuela_id, plan_id, serie, paridad_semestre, cohorte, estado, electivos_ids_json)
       VALUES (?, ?, ?, ?, ?, ?, 'PREPARACION', ?)
       ON CONFLICT(periodo_id, escuela_id, plan_id, serie, cohorte)
       DO UPDATE SET paridad_semestre = excluded.paridad_semestre,
                     electivos_ids_json = excluded.electivos_ids_json,
                     version = bloques_oferta.version + 1,
                     updated_at = datetime('now')
       WHERE bloques_oferta.estado <> 'PUBLICADO'`,
    ).bind(period.id, school.id, params.planId, serie, paridad, cohorte, electives));
  }

  statements.push(db.prepare(
    `INSERT INTO auditoria (usuario_id, accion, entidad, entidad_id, resultado, detalle_json, ip_origen)
     VALUES (?, 'PREPARAR_BLOQUE_OFERTA', 'bloques_oferta', ?, 'EXITO', ?, ?)`,
  ).bind(params.usuarioId, `${school.codigo}:${period.codigo}:${uniqueSeries.join(',')}`,
    JSON.stringify({ escuelaId: school.id, periodoId: period.id, planId: params.planId,
      series: uniqueSeries, paridadSemestre: paridad, cohorte, cursosPreparados: coursesToPrepare.length,
      seccionesAseguradas: sectionsEnsured, requestId: params.requestId }),
    params.clientIp));
  await db.batch(statements);

  return {
    ok: true,
    periodoId: period.id,
    paridadSemestre: paridad,
    seriesPreparadas: uniqueSeries,
    cursosPreparados: coursesToPrepare.length,
    seccionesAseguradas: sectionsEnsured,
  };
}

/**
 * RN-10, RN-11, RN-12, RN-14 / CU-07 (CA-11, CA-12, CA-13, CA-14):
 * Publica de forma ATOMICA (en una sola transaccion db.batch()) todas las series seleccionadas
 * de una escuela y periodo, junto con el evento de auditoria de exito.
 * Si un grupo obligatorio A/B carece de horario o capacidad, o falla una sentencia,
 * se revierte todo el lote y no se publica nada ni queda evento de exito.
 */
export async function publishOfferBlocksAdmin(
  db: D1Database,
  cache: SelectiveCacheService,
  params: {
    usuarioId: number;
    periodoId?: number;
    escuelaId: number;
    planId: number;
    series: number[];
    cohorte?: 'REGULAR' | 'INGRESANTE';
    requestId?: string;
    clientIp: string;
  },
): Promise<
  | {
      ok: true;
      periodoId: number;
      escuelaCodigo: string;
      seriesPublicadas: number[];
      totalSeccionesPublicadas: number;
    }
  | { ok: false; status: number; code: string; message: string }
> {
  const period = params.periodoId
    ? await db
        .prepare('SELECT id, codigo, nombre, estado FROM periodos_academicos WHERE id = ? LIMIT 1')
        .bind(params.periodoId)
        .first<{ id: number; codigo: string; nombre: string; estado: string }>()
    : await getActivePeriod(db);

  if (!period) {
    return { ok: false, status: 404, code: 'PERIODO_NO_ENCONTRADO', message: 'Periodo académico no encontrado.' };
  }

  const school = await db
    .prepare('SELECT id, codigo, nombre, serie_maxima FROM escuelas WHERE id = ? AND activa = 1 LIMIT 1')
    .bind(params.escuelaId)
    .first<{ id: number; codigo: string; nombre: string; serie_maxima: number }>();
  if (!school) {
    return { ok: false, status: 404, code: 'ESCUELA_NO_ENCONTRADA', message: 'Escuela no encontrada.' };
  }

  const validPlan = await db.prepare(
    `SELECT pe.id FROM planes_estudio pe JOIN programas p ON p.id = pe.programa_id
     WHERE pe.id = ? AND p.escuela_id = ? AND pe.activo = 1`,
  ).bind(params.planId, school.id).first<{ id: number }>();
  if (!validPlan || period.estado === 'CERRADO') {
    return { ok: false, status: 422, code: 'BLOQUE_INVALIDO', message: 'El plan debe estar vigente en la escuela y el periodo debe admitir cambios.' };
  }

  const uniqueSeries = Array.from(new Set(params.series));
  if (!uniqueSeries.length || uniqueSeries.some((serie) =>
    ![100, 200, 300, 400, 500, 600, 700].includes(serie) || serie > school.serie_maxima
  )) {
    return { ok: false, status: 400, code: 'SERIES_INVALIDAS', message: 'Selecciona al menos una serie válida.' };
  }

  const cohorte = params.cohorte ?? 'REGULAR';
  if (cohorte === 'INGRESANTE' && (uniqueSeries.length !== 1 || uniqueSeries[0] !== 100)) {
    return { ok: false, status: 422, code: 'SERIES_INVALIDAS', message: 'La cohorte ingresante corresponde a la serie 100.' };
  }
  const blockRows: Array<{
    id: number;
    serie: number;
    paridad_semestre: SemesterParity;
    electivos_ids_json: string;
    version: number;
  }> = [];

  const sectionIdsToActivate: number[] = [];

  for (const serie of uniqueSeries) {
    const blk = await db
      .prepare(
        `SELECT id, serie, paridad_semestre, electivos_ids_json, version
         FROM bloques_oferta
         WHERE periodo_id = ? AND escuela_id = ? AND plan_id = ? AND serie = ? AND cohorte = ?
         LIMIT 1`,
      )
      .bind(period.id, params.escuelaId, params.planId, serie, cohorte)
      .first<{
        id: number;
        serie: number;
        paridad_semestre: SemesterParity;
        electivos_ids_json: string;
    version: number;
      }>();

    if (!blk) {
      return {
        ok: false,
        status: 422,
        code: 'BLOQUE_NO_PREPARADO',
        message: `La Serie ${serie} (${cohorte}) aún no ha sido preparada con grupos A y B antes de publicar.`,
      };
    }

    const electivosIds = JSON.parse(blk.electivos_ids_json || '[]') as number[];
    if (blk.paridad_semestre !== inferPeriodParity(period.codigo)) {
      return { ok: false, status: 422, code: 'PARIDAD_INCORRECTA', message: 'La paridad del bloque debe coincidir con el periodo académico.' };
    }
    if (cohorte === 'INGRESANTE' && serie === 100 && electivosIds.length > 0) {
      return {
        ok: false,
        status: 422,
        code: 'INGRESANTE_SIN_ELECTIVOS',
        message: 'Un bloque ingresante de Serie 100 no puede incluir electivos (RN-11).',
      };
    }
    if (electivosIds.length > 2) {
      return {
        ok: false,
        status: 422,
        code: 'EXCESO_ELECTIVOS',
        message: `La Serie ${serie} supera el máximo de 2 electivos permitidos por malla (RN-11).`,
      };
    }

    // Verificar RN-12 / CA-14: cada curso del bloque tiene grupos A y B con horario y capacidad valida
    const requiredCoursesRes =
      cohorte === 'INGRESANTE' && serie === 100
        ? await db
            .prepare(
              `SELECT pc.curso_id, c.codigo
               FROM plan_cursos pc
               JOIN cursos c ON c.id = pc.curso_id
               WHERE pc.plan_id = ? AND pc.ciclo = 1 AND pc.serie = 100 AND pc.tipo = 'OBLIGATORIO'
                 AND pc.ubicacion_confirmada = 1 AND c.activo = 1
               ORDER BY pc.id ASC`,
            )
            .bind(params.planId)
            .all<{ curso_id: number; codigo: string }>()
        : await db
            .prepare(
              `SELECT pc.curso_id, c.codigo
               FROM plan_cursos pc
               JOIN cursos c ON c.id = pc.curso_id
               WHERE pc.plan_id = ? AND pc.serie = ? AND pc.paridad_semestre = ? AND pc.tipo = 'OBLIGATORIO'
                 AND pc.ubicacion_confirmada = 1 AND c.activo = 1`,
            )
            .bind(params.planId, serie, blk.paridad_semestre)
            .all<{ curso_id: number; codigo: string }>();

    if (!requiredCoursesRes.results.length && !electivosIds.length) {
      return { ok: false, status: 422, code: 'BLOQUE_INCOMPLETO', message: 'La composición del bloque no cumple los requisitos del periodo.' };
    }
    if (electivosIds.length) {
      const placeholders = electivosIds.map(() => '?').join(',');
      const valid = await db.prepare(
        `SELECT COUNT(*) AS total FROM plan_cursos pc JOIN cursos c ON c.id = pc.curso_id
         WHERE pc.plan_id = ? AND pc.serie = ? AND pc.paridad_semestre = ?
           AND pc.tipo = 'ELECTIVO' AND pc.ubicacion_confirmada = 1 AND c.activo = 1 AND pc.curso_id IN (${placeholders})`,
      ).bind(params.planId, serie, blk.paridad_semestre, ...electivosIds).first<{ total: number }>();
      if (serie < 200 || valid?.total !== electivosIds.length) {
        return { ok: false, status: 422, code: 'ELECTIVOS_INVALIDOS', message: 'El bloque contiene electivos ajenos a su malla o paridad.' };
      }
    }

    const allTargetCourseIds = [
      ...requiredCoursesRes.results.map((r) => ({ id: r.curso_id, codigo: r.codigo })),
      ...electivosIds.map((id) => ({ id, codigo: `ELECTIVO-${id}` })),
    ];

    const sectionRows = await db.prepare(
      `SELECT s.id, s.curso_id, s.codigo_seccion,
              (s.capacidad_maxima > 0 AND length(trim(s.docente)) > 0 AND length(trim(s.aula)) > 0
               AND EXISTS (SELECT 1 FROM horarios h WHERE h.seccion_id = s.id)
               AND NOT EXISTS (SELECT 1 FROM horarios h WHERE h.seccion_id = s.id
                 AND (time(h.hora_inicio) IS NULL OR time(h.hora_fin) IS NULL OR h.hora_inicio >= h.hora_fin))) AS completa
       FROM secciones s
       WHERE s.periodo_id = ? AND s.escuela_id = ? AND s.codigo_seccion IN ('A', 'B')
         AND s.curso_id IN (SELECT value FROM json_each(?))`,
    ).bind(period.id, school.id, JSON.stringify(allTargetCourseIds.map(({ id }) => id)))
      .all<{ id: number; curso_id: number; codigo_seccion: string; completa: number }>();
    const groups = new Map(sectionRows.results.map((row) => [`${row.curso_id}:${row.codigo_seccion}`, row]));
    for (const course of allTargetCourseIds) {
      const groupA = groups.get(`${course.id}:A`);
      const groupB = groups.get(`${course.id}:B`);
      if (!groupA?.completa || !groupB?.completa) {
        return {
          ok: false,
          status: 422,
          code: 'BLOQUE_INCOMPLETO',
          message: `El curso ${course.codigo} de la serie ${serie} requiere secciones A y B con horario y capacidad válidos.`,
        };
      }
      sectionIdsToActivate.push(groupA.id, groupB.id);
    }

    blockRows.push(blk);
  }

  // Construir lote atomico db.batch() (RN-10 & RN-14: bloques + secciones + auditoria en 1 sola transaccion)
  const statements = [
    ...blockRows.map((blk) =>
      db
        .prepare(
          `UPDATE bloques_oferta
           SET estado = CASE WHEN version = ? THEN 'PUBLICADO' ELSE NULL END, publicado_at = datetime('now'), version = version + 1, updated_at = datetime('now')
           WHERE id = ?`,
        )
        .bind(blk.version, blk.id),
    ),
    ...sectionIdsToActivate.map((secId) =>
      db.prepare('UPDATE secciones SET activa = 1 WHERE id = ?').bind(secId),
    ),
    db
      .prepare(
        `INSERT INTO auditoria (usuario_id, accion, entidad, entidad_id, resultado, detalle_json, ip_origen)
         VALUES (?, 'PUBLICAR_BLOQUE_OFERTA', 'bloques_oferta', ?, 'EXITO', ?, ?)`,
      )
      .bind(
        params.usuarioId,
        `${school.codigo}:${period.codigo}:${uniqueSeries.join(',')}`,
        JSON.stringify({
          escuelaId: params.escuelaId,
          escuelaCodigo: school.codigo,
          periodoId: period.id,
          periodoCodigo: period.codigo,
          planId: params.planId,
          cohorte,
          series: uniqueSeries,
          totalSeccionesPublicadas: sectionIdsToActivate.length,
          requestId: params.requestId,
        }),
        params.clientIp,
      ),
  ];

  try {
    await db.batch(statements);
  } catch {
    return {
      ok: false,
      status: 500,
      code: 'ERROR_PUBLICACION_BLOQUE',
      message: 'La publicación del bloque fue revertida íntegramente.',
    };
  }

  try {
    cache.invalidateOfferingsCache();
  } catch {
    // Cache aislada tras commit exitoso (RN-14)
  }

  return {
    ok: true,
    periodoId: period.id,
    escuelaCodigo: school.codigo,
    seriesPublicadas: uniqueSeries,
    totalSeccionesPublicadas: sectionIdsToActivate.length,
  };
}

/**
 * RN-13 & RN-14 / CU-08 (CA-15, CA-16, CA-17):
 * Ampliacion manual atomica de capacidad con incremento entero positivo, motivo obligatorio,
 * control de concurrencia optimista (expectedCapacidad) e idempotencia opcional (idempotencyKey).
 */
export async function expandSectionCapacityAdmin(
  db: D1Database,
  cache: SelectiveCacheService,
  params: {
    usuarioId: number;
    seccionId: number;
    incremento: number;
    motivo: string;
    expectedCapacidad?: number;
    idempotencyKey?: string;
    requestId?: string;
    clientIp: string;
  },
): Promise<
  | {
      ok: true;
      status: number;
      idempotentReplay: boolean;
      seccionId: number;
      capacidadAnterior: number;
      capacidadMaxima: number;
      vacantesOcupadas: number;
      vacantesDisponibles: number;
    }
  | { ok: false; status: number; code: string; message: string; details?: unknown }
> {
  if (!Number.isInteger(params.incremento) || params.incremento <= 0 || params.incremento > 200) {
    return {
      ok: false,
      status: 400,
      code: 'INCREMENTO_INVALIDO',
      message: 'El incremento de cupos debe ser un número entero positivo (1 a 200).',
    };
  }

  const motivo = params.motivo.trim();
  if (motivo.length < 3 || motivo.length > 240) {
    return {
      ok: false,
      status: 400,
      code: 'MOTIVO_REQUERIDO',
      message: 'Consigna un motivo de entre 3 y 240 caracteres.',
    };
  }

  // Verificar idempotencia antes de escribir (CA-16)
  if (params.idempotencyKey) {
    const existingAdj = await db
      .prepare(
        `SELECT ac.seccion_id, ac.capacidad_anterior, ac.capacidad_nueva, ac.incremento, ac.motivo, s.vacantes_ocupadas
         FROM ajustes_capacidad ac
         JOIN secciones s ON s.id = ac.seccion_id
         WHERE ac.idempotency_key = ?
         LIMIT 1`,
      )
      .bind(params.idempotencyKey)
      .first<{
        seccion_id: number;
        capacidad_anterior: number;
        capacidad_nueva: number;
        incremento: number;
        motivo: string;
        vacantes_ocupadas: number;
      }>();

    if (existingAdj) {
      if (existingAdj.seccion_id !== params.seccionId || existingAdj.incremento !== params.incremento ||
        existingAdj.motivo !== motivo ||
        (params.expectedCapacidad !== undefined && existingAdj.capacidad_anterior !== params.expectedCapacidad)) {
        return { ok: false, status: 409, code: 'IDEMPOTENCY_CONFLICT', message: 'La clave pertenece a otro ajuste de capacidad.' };
      }
      return {
        ok: true,
        status: 200,
        idempotentReplay: true,
        seccionId: existingAdj.seccion_id,
        capacidadAnterior: existingAdj.capacidad_anterior,
        capacidadMaxima: existingAdj.capacidad_nueva,
        vacantesOcupadas: existingAdj.vacantes_ocupadas,
        vacantesDisponibles: Math.max(0, existingAdj.capacidad_nueva - existingAdj.vacantes_ocupadas),
      };
    }
  }

  const existing = await db
    .prepare('SELECT id, capacidad_maxima, vacantes_ocupadas FROM secciones WHERE id = ? LIMIT 1')
    .bind(params.seccionId)
    .first<{ id: number; capacidad_maxima: number; vacantes_ocupadas: number }>();

  if (!existing) {
    return { ok: false, status: 404, code: 'SECCION_NO_ENCONTRADA', message: 'Sección no encontrada.' };
  }

  if (
    params.expectedCapacidad !== undefined &&
    existing.capacidad_maxima !== params.expectedCapacidad
  ) {
    return {
      ok: false,
      status: 409,
      code: 'CAPACIDAD_DESACTUALIZADA',
      message: `La capacidad actual de la sección ya cambió a ${existing.capacidad_maxima}. Revisa el valor actualizado antes de aplicar otro incremento.`,
      details: {
        capacidadActual: existing.capacidad_maxima,
        vacantesOcupadas: existing.vacantes_ocupadas,
      },
    };
  }
  if (existing.vacantes_ocupadas !== existing.capacidad_maxima) {
    return { ok: false, status: 409, code: 'SECCION_NO_AGOTADA', message: 'La ampliación manual corresponde a una sección con todas sus plazas ocupadas.' };
  }

  const prevCap = existing.capacidad_maxima;
  const nextCap = prevCap + params.incremento;
  const idemKey = params.idempotencyKey ?? null;

  // El historial comprueba la capacidad anterior dentro del mismo lote que modifica la sección.
  const statements = [
    db
      .prepare(
        `INSERT INTO ajustes_capacidad (seccion_id, usuario_id, capacidad_anterior, capacidad_nueva, incremento, motivo, idempotency_key)
         VALUES ((SELECT id FROM secciones WHERE id = ? AND capacidad_maxima = ? AND vacantes_ocupadas = capacidad_maxima), ?, ?, ?, ?, ?, ?)`,
      )
      .bind(params.seccionId, prevCap, params.usuarioId, prevCap, nextCap, params.incremento, motivo, idemKey),
    db
      .prepare(
        `UPDATE secciones
         SET capacidad_maxima = ?
         WHERE id = ? AND capacidad_maxima = ? AND ? >= vacantes_ocupadas`,
      )
      .bind(nextCap, params.seccionId, prevCap, nextCap),
    db
      .prepare(
        `INSERT INTO auditoria (usuario_id, accion, entidad, entidad_id, resultado, detalle_json, ip_origen)
         VALUES (?, 'AMPLIAR_CAPACIDAD', 'secciones', ?, 'EXITO', ?, ?)`,
      )
      .bind(
        params.usuarioId,
        String(params.seccionId),
        JSON.stringify({
          seccionId: params.seccionId,
          anterior: prevCap,
          nueva: nextCap,
          incremento: params.incremento,
          motivo,
          requestId: params.requestId,
        }),
        params.clientIp,
      ),
  ];

  try {
    await db.batch(statements);
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    if (idemKey) {
      const existingAdj = await db
        .prepare(
          `SELECT ac.seccion_id, ac.capacidad_anterior, ac.capacidad_nueva, ac.incremento, ac.motivo, s.vacantes_ocupadas
           FROM ajustes_capacidad ac
           JOIN secciones s ON s.id = ac.seccion_id
           WHERE ac.idempotency_key = ?
           LIMIT 1`,
        )
        .bind(idemKey)
        .first<{
          seccion_id: number;
          capacidad_anterior: number;
          capacidad_nueva: number;
          incremento: number;
          motivo: string;
          vacantes_ocupadas: number;
        }>();
      if (existingAdj) {
        if (existingAdj.seccion_id !== params.seccionId || existingAdj.incremento !== params.incremento ||
          existingAdj.motivo !== motivo ||
          (params.expectedCapacidad !== undefined && existingAdj.capacidad_anterior !== params.expectedCapacidad)) {
          return { ok: false, status: 409, code: 'IDEMPOTENCY_CONFLICT', message: 'La clave pertenece a otro ajuste de capacidad.' };
        }
        return {
          ok: true,
          status: 200,
          idempotentReplay: true,
          seccionId: existingAdj.seccion_id,
          capacidadAnterior: existingAdj.capacidad_anterior,
          capacidadMaxima: existingAdj.capacidad_nueva,
          vacantesOcupadas: existingAdj.vacantes_ocupadas,
          vacantesDisponibles: Math.max(0, existingAdj.capacidad_nueva - existingAdj.vacantes_ocupadas),
        };
      }
    }
    if (!rawMsg.includes('ajustes_capacidad.seccion_id')) throw err;
    const fresh = await db
      .prepare('SELECT capacidad_maxima, vacantes_ocupadas FROM secciones WHERE id = ? LIMIT 1')
      .bind(params.seccionId)
      .first<{ capacidad_maxima: number; vacantes_ocupadas: number }>();
    return {
      ok: false,
      status: 409,
      code: 'CAPACIDAD_DESACTUALIZADA',
      message: 'Otro administrador modificó la capacidad de la sección. Revisa el dato actualizado.',
      details: {
        capacidadActual: fresh?.capacidad_maxima ?? prevCap,
        vacantesOcupadas: fresh?.vacantes_ocupadas ?? existing.vacantes_ocupadas,
      },
    };
  }

  try {
    cache.invalidateOfferingsCache();
  } catch {
    // Cache aislada tras commit exitoso (RN-14)
  }

  const after = await db
    .prepare('SELECT capacidad_maxima, vacantes_ocupadas FROM secciones WHERE id = ? LIMIT 1')
    .bind(params.seccionId)
    .first<{ capacidad_maxima: number; vacantes_ocupadas: number }>();

  const finalCap = after?.capacidad_maxima ?? nextCap;
  const finalOcc = after?.vacantes_ocupadas ?? existing.vacantes_ocupadas;

  return {
    ok: true,
    status: 200,
    idempotentReplay: false,
    seccionId: params.seccionId,
    capacidadAnterior: prevCap,
    capacidadMaxima: finalCap,
    vacantesOcupadas: finalOcc,
    vacantesDisponibles: Math.max(0, finalCap - finalOcc),
  };
}
