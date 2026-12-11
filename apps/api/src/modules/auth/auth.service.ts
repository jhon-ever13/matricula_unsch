import type { D1Database } from '../../db/d1-types.ts';
import type {
  CourseSeries,
  KardexActStatus,
  SchoolPrefixEntry,
  StudentProfile,
  UserSession,
} from '../../shared.ts';
import {
  getApprovedCourseIdsFromKardex,
  getMaxCreditsForCondition,
  cycleToSeries,
  compareAcademicPeriods,
  parseStudentCode,
  resolveSchoolPrefix,
} from '../../shared.ts';
import { recordAudit } from '../audit/audit.service.ts';
import { signJwt, verifyPassword } from './crypto.ts';

interface UserRow {
  id: number;
  username: string;
  email: string;
  password_hash: string;
  rol: 'ESTUDIANTE' | 'ADMIN';
  nombre_completo: string;
  activo: number;
  estudiante_id: number | null;
}

export async function loginWithCredentials(
  db: D1Database,
  jwtSecret: string,
  params: { identifier: string; password: string; clientIp: string },
): Promise<
  | { ok: true; token: string; user: UserSession; profile: StudentProfile | null }
  | { ok: false; status: number; code: string; message: string }
> {
  const row = await db
    .prepare(
      `SELECT u.id, u.username, u.email, u.password_hash, u.rol, u.nombre_completo, u.activo,
              e.id AS estudiante_id
       FROM usuarios u
       LEFT JOIN estudiantes e ON e.usuario_id = u.id
       WHERE u.username = ? OR u.email = ? OR e.codigo_estudiante = ? OR e.dni = ?
       LIMIT 1`,
    )
    .bind(params.identifier, params.identifier, params.identifier, params.identifier)
    .first<UserRow>();

  if (!row || row.activo !== 1) {
    await recordAudit(db, {
      usuarioId: null,
      accion: 'LOGIN',
      entidad: 'usuarios',
      entidadId: params.identifier,
      resultado: 'RECHAZO',
      detalle: { motivo: 'Usuario no encontrado o inactivo' },
      ipOrigen: params.clientIp,
    });
    return {
      ok: false,
      status: 401,
      code: 'CREDENCIALES_INVALIDAS',
      message: 'Código/usuario o contraseña incorrectos.',
    };
  }

  const passwordValid = await verifyPassword(params.password, row.password_hash);
  if (!passwordValid) {
    await recordAudit(db, {
      usuarioId: row.id,
      accion: 'LOGIN',
      entidad: 'usuarios',
      entidadId: String(row.id),
      resultado: 'RECHAZO',
      detalle: { motivo: 'Contraseña incorrecta' },
      ipOrigen: params.clientIp,
    });
    return {
      ok: false,
      status: 401,
      code: 'CREDENCIALES_INVALIDAS',
      message: 'Código/usuario o contraseña incorrectos.',
    };
  }

  const user: UserSession = {
    usuarioId: row.id,
    username: row.username,
    email: row.email,
    nombreCompleto: row.nombre_completo,
    rol: row.rol,
    estudianteId: row.estudiante_id,
  };

  const token = await signJwt(
    {
      sub: row.id,
      username: row.username,
      rol: row.rol,
      estudianteId: row.estudiante_id,
    },
    jwtSecret,
  );

  const profile =
    row.estudiante_id !== null ? await getStudentProfileById(db, row.estudiante_id) : null;

  await recordAudit(db, {
    usuarioId: row.id,
    accion: 'LOGIN',
    entidad: 'usuarios',
    entidadId: String(row.id),
    resultado: 'EXITO',
    detalle: { rol: row.rol },
    ipOrigen: params.clientIp,
  });

  return { ok: true, token, user, profile };
}

export async function getUserSessionById(
  db: D1Database,
  usuarioId: number,
): Promise<UserSession | null> {
  const row = await db
    .prepare(
      `SELECT u.id, u.username, u.email, u.rol, u.nombre_completo, e.id AS estudiante_id
       FROM usuarios u
       LEFT JOIN estudiantes e ON e.usuario_id = u.id
       WHERE u.id = ? AND u.activo = 1
       LIMIT 1`,
    )
    .bind(usuarioId)
    .first<{
      id: number;
      username: string;
      email: string;
      rol: 'ESTUDIANTE' | 'ADMIN';
      nombre_completo: string;
      estudiante_id: number | null;
    }>();

  if (!row) return null;
  return {
    usuarioId: row.id,
    username: row.username,
    email: row.email,
    nombreCompleto: row.nombre_completo,
    rol: row.rol,
    estudianteId: row.estudiante_id,
  };
}

export async function getSchoolPrefixCatalog(db: D1Database): Promise<SchoolPrefixEntry[]> {
  const res = await db
    .prepare(
      `SELECT pe.prefijo, pe.escuela_id, e.codigo AS escuela_codigo, e.nombre AS escuela_nombre,
              pe.programa_id, p.nombre AS programa_nombre
       FROM prefijos_escuela pe
       JOIN escuelas e ON e.id = pe.escuela_id
       LEFT JOIN programas p ON p.id = pe.programa_id
       WHERE pe.activo = 1 AND e.activa = 1
         AND (pe.programa_id IS NULL OR p.escuela_id = e.id)
       ORDER BY pe.prefijo ASC, pe.id ASC`,
    )
    .all<{
      prefijo: string;
      escuela_id: number;
      escuela_codigo: string;
      escuela_nombre: string;
      programa_id: number | null;
      programa_nombre: string | null;
    }>();

  return res.results.map((r) => ({
    prefijo: r.prefijo,
    escuelaId: r.escuela_id,
    escuelaCodigo: r.escuela_codigo,
    escuelaNombre: r.escuela_nombre,
    programaId: r.programa_id,
    programaNombre: r.programa_nombre,
  }));
}

export async function validateStudentCodeAgainstCatalog(
  db: D1Database,
  params: { code: string; confirmedProgramId?: number | null; excludeEstudianteId?: number | null },
) {
  const parsedRes = parseStudentCode(params.code);
  if (!parsedRes.ok) {
    return {
      ok: false as const,
      code: parsedRes.code,
      message: parsedRes.message,
    };
  }

  const dupRow = await db
    .prepare(
      `SELECT id FROM estudiantes
       WHERE codigo_estudiante = ?
         AND (? IS NULL OR id != ?)
       LIMIT 1`,
    )
    .bind(
      parsedRes.parsed.raw,
      params.excludeEstudianteId ?? null,
      params.excludeEstudianteId ?? null,
    )
    .first<{ id: number }>();

  const catalog = await getSchoolPrefixCatalog(db);
  const resolved = resolveSchoolPrefix(
    parsedRes.parsed.prefijoEscuela,
    catalog,
    params.confirmedProgramId ?? null,
  );

  if (!resolved.ok) {
    return {
      ok: false as const,
      code: resolved.code,
      message: resolved.message,
      parsed: parsedRes.parsed,
      duplicado: dupRow !== null,
    };
  }

  if (dupRow !== null) {
    return {
      ok: false as const,
      code: 'CODIGO_DUPLICADO' as const,
      message: `El código estudiantil ${parsedRes.parsed.raw} ya se encuentra registrado en el sistema.`,
      parsed: parsedRes.parsed,
      afiliacion: resolved.resolved,
      duplicado: true,
    };
  }

  return {
    ok: true as const,
    parsed: parsedRes.parsed,
    afiliacion: resolved.resolved,
    duplicado: false,
  };
}

export async function getStudentProfileById(
  db: D1Database,
  estudianteId: number,
  periodoIdOverride?: number,
): Promise<StudentProfile | null> {
  const row = await db
    .prepare(
      `SELECT e.id AS estudiante_id, e.usuario_id, u.username, u.nombre_completo, u.email,
              e.codigo_estudiante, e.dni, e.programa_id, e.plan_id,
              e.anio_ingreso, e.periodo_ingreso, e.afiliacion_confirmada,
              e.ciclo_actual, e.serie_actual, e.promedio_ponderado, e.condicion_academica,
              f.nombre AS facultad, esc.nombre AS escuela, esc.codigo AS escuela_codigo,
              esc.codigo_numerico AS escuela_codigo_numerico, esc.serie_maxima,
              p.nombre AS programa, pe.codigo AS plan_codigo,
              pe.creditos_regulares, pe.creditos_excelencia, pe.creditos_minimos
       FROM estudiantes e
       JOIN usuarios u ON u.id = e.usuario_id
       LEFT JOIN programas p ON p.id = e.programa_id
       LEFT JOIN escuelas esc ON esc.id = p.escuela_id
       LEFT JOIN facultades f ON f.id = esc.facultad_id
       LEFT JOIN planes_estudio pe ON pe.id = e.plan_id
       WHERE e.id = ?
       LIMIT 1`,
    )
    .bind(estudianteId)
    .first<{
      estudiante_id: number;
      usuario_id: number;
      username: string;
      nombre_completo: string;
      email: string;
      codigo_estudiante: string;
      dni: string;
      programa_id: number | null;
      plan_id: number | null;
      anio_ingreso: number | null;
      periodo_ingreso: string | null;
      afiliacion_confirmada: number;
      ciclo_actual: number;
      serie_actual: CourseSeries;
      promedio_ponderado: number;
      condicion_academica: 'REGULAR' | 'TERCIO_SUPERIOR' | 'OBSERVADO';
      facultad: string | null;
      escuela: string | null;
      escuela_codigo: string | null;
      escuela_codigo_numerico: string | null;
      serie_maxima: CourseSeries | null;
      programa: string | null;
      plan_codigo: string | null;
      creditos_regulares: number | null;
      creditos_excelencia: number | null;
      creditos_minimos: number | null;
    }>();

  if (!row) return null;

  // Determinar periodo vigente (o el solicitado) para RF-24 y evaluacion de Kardex (CA-20, CA-21)
  const currentPeriod = periodoIdOverride
    ? await db
        .prepare('SELECT id, codigo FROM periodos_academicos WHERE id = ? LIMIT 1')
        .bind(periodoIdOverride)
        .first<{ id: number; codigo: string }>()
    : (await db
        .prepare(
          `SELECT id, codigo FROM periodos_academicos
           WHERE estado = 'ACTIVO' ORDER BY id DESC LIMIT 1`,
        )
        .first<{ id: number; codigo: string }>()) ??
      (await db
        .prepare('SELECT id, codigo FROM periodos_academicos ORDER BY id DESC LIMIT 1')
        .first<{ id: number; codigo: string }>());

  const incidencias: string[] = [];

  // RF-23 / RN-15 / RN-16 / CA-18 / CA-19: validar codigo de 8 digitos y resolver prefijo con afiliacion
  const parsedCode = parseStudentCode(row.codigo_estudiante);
  if (!parsedCode.ok) {
    incidencias.push(parsedCode.message);
  } else {
    const prefixCatalog = await getSchoolPrefixCatalog(db);
    const resolved = resolveSchoolPrefix(
      parsedCode.parsed.prefijoEscuela,
      prefixCatalog,
      row.afiliacion_confirmada === 1 ? row.programa_id : null,
    );
    if (!resolved.ok) {
      incidencias.push(resolved.message);
    } else if (row.escuela_codigo !== resolved.resolved.escuelaCodigo) {
      incidencias.push('La escuela registrada no coincide con el prefijo del código estudiantil.');
    }
  }

  if (row.afiliacion_confirmada !== 1 || !row.programa_id) {
    incidencias.push('El estudiante no tiene un programa o especialidad confirmado en su ficha.');
  }

  if (
    !row.periodo_ingreso ||
    !/^[0-9]{4}-(?:I{1,2}|V|[012])$/.test(row.periodo_ingreso) ||
    row.periodo_ingreso.slice(0, 4) !== String(row.anio_ingreso) ||
    (parsedCode.ok && parsedCode.parsed.anioIngresoDosDigitos !== String(row.anio_ingreso).slice(-2)) ||
    (currentPeriod && compareAcademicPeriods(row.periodo_ingreso, currentPeriod.codigo) > 0)
  ) {
    incidencias.push('Falta un periodo de ingreso válido que coincida con el código estudiantil.');
  }

  // RF-24 / RN-17 / CA-20: progresion academica (plan, serie, ciclo) por periodo
  let effectivePlanId: number | null = null;
  let effectivePlanCodigo: string | null = null;
  let effectiveRegCredits = row.creditos_regulares ?? 22;
  let effectiveExcCredits = row.creditos_excelencia ?? 26;
  let effectiveMinCredits = row.creditos_minimos ?? 12;
  let effectiveSerie: CourseSeries | null = null;
  let effectiveCiclo: number | null = null;
  let effectiveCondicion = row.condicion_academica;
  let invictoAcreditado = false;
  let creditosObligatorios: number | null = null;
  let maxElectivosPorPeriodo: number | null = null;

  if (currentPeriod) {
    const periodProfile = await db
      .prepare(
        `SELECT pp.plan_id, pp.serie, pp.ciclo, pp.condicion_academica,
                pp.invicto_acreditado, pp.creditos_obligatorios, pe.programa_id, pe.activo,
                pe.codigo AS plan_codigo, pe.creditos_regulares, pe.creditos_excelencia,
                pe.creditos_minimos, pe.max_electivos_por_periodo
         FROM perfil_academico_periodo pp
         JOIN planes_estudio pe ON pe.id = pp.plan_id
         WHERE pp.estudiante_id = ? AND pp.periodo_id = ?
         LIMIT 1`,
      )
      .bind(estudianteId, currentPeriod.id)
      .first<{
        plan_id: number;
        serie: CourseSeries;
        ciclo: number;
        condicion_academica: 'REGULAR' | 'TERCIO_SUPERIOR' | 'OBSERVADO';
        invicto_acreditado: number;
        creditos_obligatorios: number | null;
        programa_id: number;
        activo: number;
        plan_codigo: string;
        creditos_regulares: number;
        creditos_excelencia: number;
        creditos_minimos: number;
        max_electivos_por_periodo: number | null;
      }>();

    if (periodProfile) {
      effectivePlanId = periodProfile.plan_id;
      effectivePlanCodigo = periodProfile.plan_codigo;
      effectiveRegCredits = periodProfile.creditos_regulares;
      effectiveExcCredits = periodProfile.creditos_excelencia;
      effectiveMinCredits = periodProfile.creditos_minimos;
      effectiveSerie = periodProfile.serie;
      effectiveCiclo = periodProfile.ciclo;
      effectiveCondicion = periodProfile.condicion_academica;
      invictoAcreditado = periodProfile.invicto_acreditado === 1;
      creditosObligatorios = periodProfile.creditos_obligatorios;
      maxElectivosPorPeriodo = periodProfile.max_electivos_por_periodo;
      if (periodProfile.programa_id !== row.programa_id || periodProfile.activo !== 1) {
        incidencias.push('El plan del periodo no está vigente para el programa registrado.');
      }
      if (
        cycleToSeries(periodProfile.ciclo).serie !== periodProfile.serie ||
        (row.serie_maxima !== null && periodProfile.serie > row.serie_maxima)
      ) {
        incidencias.push('La serie y el ciclo del periodo no coinciden con la progresión de la escuela.');
      }
    } else {
      incidencias.push(
        `Falta registrar la progresión académica (plan, serie y ciclo) para el periodo ${currentPeriod.codigo}.`,
      );
    }
  } else {
    incidencias.push('No existe un periodo académico configurado para consultar la progresión.');
  }

  if (!effectivePlanId) {
    incidencias.push('El estudiante no tiene un plan de estudios asignado para el periodo vigente.');
  }

  // RF-05 / RN-02 / RN-18 / CA-21: evaluar Kardex por acta definitiva, nota >= 11, periodo anterior y plan aplicable
  const kardexRes = await db
    .prepare(
      `SELECT k.curso_id, c.codigo, COALESCE(pc.nombre_asignatura, c.nombre) AS nombre,
              k.periodo_codigo, k.nota, k.estado_acta, k.plan_id, pc.creditos
       FROM kardex_aprobados k
       JOIN cursos c ON c.id = k.curso_id
       LEFT JOIN plan_cursos pc ON pc.curso_id = k.curso_id AND pc.plan_id = ?
       WHERE k.estudiante_id = ?
       ORDER BY k.periodo_codigo ASC, c.codigo ASC`,
    )
    .bind(effectivePlanId, estudianteId)
    .all<{
      curso_id: number;
      codigo: string;
      nombre: string;
      periodo_codigo: string;
      nota: number;
      estado_acta: KardexActStatus;
      plan_id: number | null;
      creditos: number | null;
    }>();

  const creditsByCourse = new Map<number, number>();
  const kardexHistorial = kardexRes.results.map((r) => {
    const singleApproved = r.creditos !== null && currentPeriod !== null && getApprovedCourseIdsFromKardex(
      [
        {
          cursoId: r.curso_id,
          periodoCodigo: r.periodo_codigo,
          nota: r.nota,
          estadoActa: r.estado_acta,
          planId: r.plan_id,
        },
      ],
      {
        currentPeriodCode: currentPeriod?.codigo ?? null,
        planId: effectivePlanId,
        minGrade: 11,
      },
    ).has(r.curso_id);
    if (singleApproved && r.creditos !== null) creditsByCourse.set(r.curso_id, r.creditos);

    return {
      cursoId: r.curso_id,
      codigo: r.codigo,
      nombre: r.nombre,
      periodoCodigo: r.periodo_codigo,
      nota: r.nota,
      estadoActa: r.estado_acta,
      planId: r.plan_id,
      aprobadoDefinitivo: singleApproved,
    };
  });

  const aprobadosDetalle = kardexHistorial.filter((k) => k.aprobadoDefinitivo);
  const creditosAprobados = Array.from(creditsByCourse.values()).reduce((total, credits) => total + credits, 0);

  const creditosMaximos = getMaxCreditsForCondition(effectiveCondicion, {
    regular: effectiveRegCredits,
    excelencia: effectiveExcCredits,
  });

  const uniqueIncidencias = Array.from(new Set(incidencias));

  return {
    estudianteId: row.estudiante_id,
    usuarioId: row.usuario_id,
    username: row.username,
    nombreCompleto: row.nombre_completo,
    email: row.email,
    codigoEstudiante: row.codigo_estudiante,
    dni: row.dni,
    facultad: row.facultad ?? 'Sin facultad asignada',
    escuela: row.escuela ?? 'Sin escuela asignada',
    escuelaCodigo: row.escuela_codigo ?? 'SIN_ASIGNAR',
    escuelaCodigoNumerico: row.escuela_codigo_numerico ?? null,
    programaId: row.programa_id,
    programa: row.programa ?? 'Sin programa confirmado',
    planId: effectivePlanId,
    planCodigo: effectivePlanCodigo ?? 'SIN_PLAN',
    anioIngreso: row.anio_ingreso,
    periodoIngreso: row.periodo_ingreso,
    periodoCodigo: currentPeriod?.codigo ?? null,
    creditosObligatorios,
    creditosAprobados,
    maxElectivosPorPeriodo,
    invictoAcreditado,
    serieActual: effectiveSerie,
    cicloActual: effectiveCiclo,
    promedioPonderado: row.promedio_ponderado,
    condicionAcademica: effectiveCondicion,
    creditosMinimos: effectiveMinCredits,
    creditosMaximos,
    perfilCompleto: uniqueIncidencias.length === 0,
    perfilIncidencias: uniqueIncidencias,
    aprobadosCursoIds: Array.from(creditsByCourse.keys()),
    aprobadosDetalle,
    kardexHistorial,
  };
}

export async function isTokenRevoked(db: D1Database, jti: string): Promise<boolean> {
  const row = await db
    .prepare('SELECT jti FROM sesiones_revocadas WHERE jti = ? LIMIT 1')
    .bind(jti)
    .first<{ jti: string }>();
  return row !== null;
}

export async function revokeSessionToken(
  db: D1Database,
  params: { jti: string; usuarioId: number; expiresAt: number; clientIp: string },
): Promise<void> {
  await db
    .prepare(
      `INSERT OR IGNORE INTO sesiones_revocadas (jti, usuario_id, expires_at)
       VALUES (?, ?, ?)`,
    )
    .bind(params.jti, params.usuarioId, params.expiresAt)
    .run();

  await recordAudit(db, {
    usuarioId: params.usuarioId,
    accion: 'LOGOUT',
    entidad: 'sesiones_revocadas',
    entidadId: params.jti,
    resultado: 'EXITO',
    detalle: { jti: params.jti },
    ipOrigen: params.clientIp,
  });
}
