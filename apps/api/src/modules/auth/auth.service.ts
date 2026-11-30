import type { D1Database } from '../../db/d1-types.ts';
import type { StudentProfile, UserSession } from '../../shared.ts';
import { getMaxCreditsForCondition } from '../../shared.ts';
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

export async function getStudentProfileById(
  db: D1Database,
  estudianteId: number,
): Promise<StudentProfile | null> {
  const row = await db
    .prepare(
      `SELECT e.id AS estudiante_id, e.usuario_id, u.username, u.nombre_completo, u.email,
              e.codigo_estudiante, e.dni, e.ciclo_actual, e.promedio_ponderado, e.condicion_academica,
              e.plan_id,
              f.nombre AS facultad, esc.nombre AS escuela, esc.codigo AS escuela_codigo,
              p.nombre AS programa, pe.codigo AS plan_codigo,
              pe.creditos_regulares, pe.creditos_excelencia, pe.creditos_minimos
       FROM estudiantes e
       JOIN usuarios u ON u.id = e.usuario_id
       JOIN programas p ON p.id = e.programa_id
       JOIN escuelas esc ON esc.id = p.escuela_id
       JOIN facultades f ON f.id = esc.facultad_id
       JOIN planes_estudio pe ON pe.id = e.plan_id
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
      ciclo_actual: number;
      promedio_ponderado: number;
      condicion_academica: 'REGULAR' | 'TERCIO_SUPERIOR' | 'OBSERVADO';
      plan_id: number;
      facultad: string;
      escuela: string;
      escuela_codigo: string;
      programa: string;
      plan_codigo: string;
      creditos_regulares: number;
      creditos_excelencia: number;
      creditos_minimos: number;
    }>();

  if (!row) return null;

  const kardexRes = await db
    .prepare(
      `SELECT k.curso_id, c.codigo, c.nombre, k.periodo_codigo, k.nota
       FROM kardex_aprobados k
       JOIN cursos c ON c.id = k.curso_id
       WHERE k.estudiante_id = ?
       ORDER BY k.periodo_codigo ASC, c.codigo ASC`,
    )
    .bind(estudianteId)
    .all<{
      curso_id: number;
      codigo: string;
      nombre: string;
      periodo_codigo: string;
      nota: number;
    }>();

  const aprobadosDetalle = kardexRes.results.map((r) => ({
    cursoId: r.curso_id,
    codigo: r.codigo,
    nombre: r.nombre,
    periodoCodigo: r.periodo_codigo,
    nota: r.nota,
  }));

  const creditosMaximos = getMaxCreditsForCondition(row.condicion_academica, {
    regular: row.creditos_regulares,
    excelencia: row.creditos_excelencia,
  });

  return {
    estudianteId: row.estudiante_id,
    usuarioId: row.usuario_id,
    username: row.username,
    nombreCompleto: row.nombre_completo,
    email: row.email,
    codigoEstudiante: row.codigo_estudiante,
    dni: row.dni,
    facultad: row.facultad,
    escuela: row.escuela,
    escuelaCodigo: row.escuela_codigo,
    programa: row.programa,
    planCodigo: row.plan_codigo,
    cicloActual: row.ciclo_actual,
    promedioPonderado: row.promedio_ponderado,
    condicionAcademica: row.condicion_academica,
    creditosMinimos: row.creditos_minimos,
    creditosMaximos,
    aprobadosCursoIds: aprobadosDetalle.map((a) => a.cursoId),
    aprobadosDetalle,
  };
}

export async function getStudentPlanId(db: D1Database, estudianteId: number): Promise<number> {
  const row = await db
    .prepare('SELECT plan_id FROM estudiantes WHERE id = ? LIMIT 1')
    .bind(estudianteId)
    .first<{ plan_id: number }>();
  return row?.plan_id ?? 1;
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
