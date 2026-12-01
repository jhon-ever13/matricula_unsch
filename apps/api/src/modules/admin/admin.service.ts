import type { D1Database } from '../../db/d1-types.ts';
import type {
  AdminOverview,
  AuditLogEntry,
  CourseSeries,
  CourseType,
  CreateCourseInput,
  CreateSectionInput,
  PaymentStatus,
  SemesterParity,
} from '../../shared.ts';
import { isSeriesAllowedInSchool } from '../../shared.ts';
import { recordAudit } from '../audit/audit.service.ts';
import type { SelectiveCacheService } from '../cache/cache.service.ts';
import {
  getActivePeriod,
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
  const period = await getActivePeriod(db);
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
    courseWhere.push('pc.serie = ?');
    courseParams.push(selectedSerie);
  }

  const courseSql = `SELECT c.id, c.codigo, COALESCE(pc.nombre_asignatura, c.nombre) AS nombre,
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
      ciclo: r.ciclo,
      serie: r.serie,
      paridadSemestre: r.paridad_semestre,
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
  const period = await getActivePeriod(db);
  const course = await db
    .prepare('SELECT id, codigo FROM cursos WHERE id = ? LIMIT 1')
    .bind(params.input.cursoId)
    .first<{ id: number; codigo: string }>();

  if (!course) {
    return { ok: false, status: 404, code: 'CURSO_NO_ENCONTRADO', message: 'El curso no existe.' };
  }

  let escuelaId = params.input.escuelaId ?? null;
  if (!escuelaId) {
    const owner = await db
      .prepare(
        `SELECT p.escuela_id
         FROM plan_cursos pc
         JOIN planes_estudio pe ON pe.id = pc.plan_id
         JOIN programas p ON p.id = pe.programa_id
         WHERE pc.curso_id = ?
         LIMIT 1`,
      )
      .bind(params.input.cursoId)
      .first<{ escuela_id: number }>();
    escuelaId = owner?.escuela_id ?? 1;
  }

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

  const res = await db
    .prepare(
      `INSERT INTO secciones (curso_id, periodo_id, escuela_id, codigo_seccion, docente, aula, capacidad_maxima, vacantes_ocupadas, activa)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, 1)`,
    )
    .bind(
      params.input.cursoId,
      period.id,
      escuelaId,
      params.input.codigoSeccion,
      params.input.docente,
      params.input.aula,
      params.input.capacidadMaxima,
    )
    .run();

  const seccionId = res.meta.last_row_id;

  const scheduleStatements = params.input.horarios.map((h) =>
    db
      .prepare(
        `INSERT INTO horarios (seccion_id, dia_semana, hora_inicio, hora_fin, tipo_sesion, aula_detalle)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .bind(seccionId, h.diaSemana, h.horaInicio, h.horaFin, h.tipoSesion, h.aulaDetalle),
  );

  await db.batch(scheduleStatements);

  await recordAudit(db, {
    usuarioId: params.usuarioId,
    accion: 'CREAR_SECCION',
    entidad: 'secciones',
    entidadId: String(seccionId),
    resultado: 'EXITO',
    detalle: { curso: course.codigo, seccion: params.input.codigoSeccion, capacidad: params.input.capacidadMaxima },
    ipOrigen: params.clientIp,
  });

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
  if (codigo.length < 4 || nombre.length < 4) {
    return { ok: false, status: 400, code: 'VALIDACION_PERIODO', message: 'Código y nombre del periodo son obligatorios.' };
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

  if (params.estado === 'ACTIVO') {
    await db
      .prepare(`UPDATE periodos_academicos SET estado = 'CERRADO' WHERE estado = 'ACTIVO' AND id != ?`)
      .bind(params.periodId)
      .run();
  }

  await db
    .prepare('UPDATE periodos_academicos SET estado = ? WHERE id = ?')
    .bind(params.estado, params.periodId)
    .run();

  await recordAudit(db, {
    usuarioId: params.usuarioId,
    accion: 'CAMBIAR_ESTADO_PERIODO',
    entidad: 'periodos_academicos',
    entidadId: current.codigo,
    resultado: 'EXITO',
    detalle: { anterior: current.estado, posterior: params.estado },
    ipOrigen: params.clientIp,
  });

  cache.clearAll();
  return { ok: true, periodId: params.periodId, anterior: current.estado, nuevo: params.estado };
}

/**
 * RF-16 / CU-10: Gestion de ventanas de matricula por grupo/cohorte en America/Lima
 */
export async function listWindowsAdmin(db: D1Database, periodoId?: number | null) {
  const period = periodoId ? { id: periodoId } : await getActivePeriod(db);
  const res = await db
    .prepare(
      `SELECT id, periodo_id, condicion_academica, cohorte, inicio_iso, cierre_iso, habilitada_oti, updated_at
       FROM ventanas_matricula
       WHERE periodo_id = ?
       ORDER BY id ASC`,
    )
    .bind(period.id)
    .all<{
      id: number;
      periodo_id: number;
      condicion_academica: 'REGULAR' | 'TERCIO_SUPERIOR' | 'OBSERVADO';
      cohorte: 'REGULAR' | 'INGRESANTE';
      inicio_iso: string;
      cierre_iso: string;
      habilitada_oti: number;
      updated_at: string;
    }>();

  return res.results.map((r) => ({
    id: r.id,
    periodoId: r.periodo_id,
    condicionAcademica: r.condicion_academica,
    cohorte: r.cohorte,
    inicioIso: r.inicio_iso,
    cierreIso: r.cierre_iso,
    habilitadaOti: r.habilitada_oti === 1,
    updatedAt: r.updated_at,
  }));
}

export async function upsertWindowAdmin(
  db: D1Database,
  params: {
    usuarioId: number;
    periodoId?: number;
    condicionAcademica: 'REGULAR' | 'TERCIO_SUPERIOR' | 'OBSERVADO';
    cohorte?: 'REGULAR' | 'INGRESANTE';
    inicioIso: string;
    cierreIso: string;
    habilitadaOti: boolean;
    clientIp: string;
  },
): Promise<
  | { ok: true; periodoId: number; condicionAcademica: string; cohorte: string; habilitadaOti: boolean }
  | { ok: false; status: number; code: string; message: string }
> {
  const startMs = Date.parse(params.inicioIso);
  const endMs = Date.parse(params.cierreIso);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || startMs >= endMs) {
    return {
      ok: false,
      status: 400,
      code: 'VENTANA_FECHAS_INVALIDAS',
      message: 'La fecha/hora de inicio debe ser estrictamente anterior al cierre (formato ISO con zona -05:00).',
    };
  }
  const period = params.periodoId ? { id: params.periodoId } : await getActivePeriod(db);
  const cohorte = params.cohorte ?? 'REGULAR';
  const habilitada = params.habilitadaOti ? 1 : 0;

  await db
    .prepare(
      `INSERT INTO ventanas_matricula (periodo_id, condicion_academica, cohorte, inicio_iso, cierre_iso, habilitada_oti, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(periodo_id, condicion_academica, cohorte)
       DO UPDATE SET inicio_iso = excluded.inicio_iso,
                     cierre_iso = excluded.cierre_iso,
                     habilitada_oti = excluded.habilitada_oti,
                     updated_at = datetime('now')`,
    )
    .bind(period.id, params.condicionAcademica, cohorte, params.inicioIso, params.cierreIso, habilitada)
    .run();

  await recordAudit(db, {
    usuarioId: params.usuarioId,
    accion: 'CONFIGURAR_VENTANA_MATRICULA',
    entidad: 'ventanas_matricula',
    entidadId: `${period.id}:${params.condicionAcademica}:${cohorte}`,
    resultado: 'EXITO',
    detalle: {
      inicioIso: params.inicioIso,
      cierreIso: params.cierreIso,
      habilitadaOti: params.habilitadaOti,
    },
    ipOrigen: params.clientIp,
  });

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
  if (!Number.isInteger(params.maxCreditos) || params.maxCreditos < 1 || params.maxCreditos > 30) {
    return {
      ok: false,
      status: 400,
      code: 'POLITICA_CREDITOS_INVALIDA',
      message: 'maxCreditos debe ser un entero entre 1 y 30.',
    };
  }
  const period = params.periodoId ? { id: params.periodoId } : await getActivePeriod(db);
  const planId = params.planId ?? null;

  const latest = await db
    .prepare(
      `SELECT COALESCE(MAX(version), 0) AS max_ver
       FROM politicas_academicas
       WHERE periodo_id = ? AND condicion_academica = ? AND ((plan_id IS NULL AND ? IS NULL) OR plan_id = ?)`,
    )
    .bind(period.id, params.condicionAcademica, planId, planId)
    .first<{ max_ver: number }>();

  const nextVersion = (latest?.max_ver ?? 0) + 1;

  await db
    .prepare(
      `UPDATE politicas_academicas
       SET vigente = 0
       WHERE periodo_id = ? AND condicion_academica = ? AND ((plan_id IS NULL AND ? IS NULL) OR plan_id = ?)`,
    )
    .bind(period.id, params.condicionAcademica, planId, planId)
    .run();

  const ins = await db
    .prepare(
      `INSERT INTO politicas_academicas (periodo_id, plan_id, condicion_academica, max_creditos, version, vigente)
       VALUES (?, ?, ?, ?, ?, 1)`,
    )
    .bind(period.id, planId, params.condicionAcademica, params.maxCreditos, nextVersion)
    .run();

  const policyId = Number(ins.meta.last_row_id);
  await recordAudit(db, {
    usuarioId: params.usuarioId,
    accion: 'PUBLICAR_POLITICA_ACADEMICA',
    entidad: 'politicas_academicas',
    entidadId: String(policyId),
    resultado: 'EXITO',
    detalle: {
      periodoId: period.id,
      planId,
      condicionAcademica: params.condicionAcademica,
      maxCreditos: params.maxCreditos,
      version: nextVersion,
    },
    ipOrigen: params.clientIp,
  });

  return { ok: true, policyId, version: nextVersion, maxCreditos: params.maxCreditos };
}
