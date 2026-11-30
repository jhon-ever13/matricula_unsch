import type { D1Database } from '../../db/d1-types.ts';
import type {
  EnrollmentReceipt,
  EnrollmentReceiptItem,
  ScheduleBlock,
  ValidationResult,
} from '../../shared.ts';
import { evaluateEnrollmentEligibility } from '../../shared.ts';
import { recordAudit } from '../audit/audit.service.ts';
import { getStudentPlanId, getStudentProfileById } from '../auth/auth.service.ts';
import type { SelectiveCacheService } from '../cache/cache.service.ts';
import { getActivePeriod, getSectionsByIds } from '../catalog/offerings.service.ts';
import { getPaymentForStudent } from '../payments/payments.service.ts';

export async function validateStudentSelection(
  db: D1Database,
  params: { estudianteId: number; seccionIds: number[] },
): Promise<
  | { ok: true; validation: ValidationResult }
  | { ok: false; status: number; code: string; message: string }
> {
  const profile = await getStudentProfileById(db, params.estudianteId);
  if (!profile) {
    return { ok: false, status: 404, code: 'ESTUDIANTE_NO_ENCONTRADO', message: 'Perfil no encontrado.' };
  }

  const planId = await getStudentPlanId(db, params.estudianteId);
  const payment = await getPaymentForStudent(db, params.estudianteId);
  const approvedSet = new Set(profile.aprobadosCursoIds);
  const sections = await getSectionsByIds(db, {
    planId,
    approvedCourseIds: approvedSet,
    seccionIds: params.seccionIds,
  });

  if (sections.length !== params.seccionIds.length) {
    return {
      ok: false,
      status: 400,
      code: 'SECCION_INVALIDA',
      message: 'Una o más secciones seleccionadas no pertenecen al plan u oferta vigente.',
    };
  }

  const validation = evaluateEnrollmentEligibility({
    sections,
    approvedCourseIds: approvedSet,
    condicionAcademica: profile.condicionAcademica,
    paymentStatus: payment.estado,
    planLimits: {
      regular: profile.condicionAcademica === 'REGULAR' ? profile.creditosMaximos : undefined,
      excelencia: profile.condicionAcademica === 'TERCIO_SUPERIOR' ? profile.creditosMaximos : undefined,
      minimos: 1,
    },
  });

  return { ok: true, validation };
}

export async function confirmStudentEnrollment(
  db: D1Database,
  cache: SelectiveCacheService,
  params: {
    usuarioId: number;
    estudianteId: number;
    seccionIds: number[];
    idempotencyKey: string;
    clientIp: string;
  },
): Promise<
  | { ok: true; status: number; idempotentReplay: boolean; receipt: EnrollmentReceipt }
  | { ok: false; status: number; code: string; message: string; details?: unknown }
> {
  const period = await getActivePeriod(db);
  const normalizedSeccionIds = Array.from(new Set(params.seccionIds)).sort((a, b) => a - b);
  const selectionFingerprint = normalizedSeccionIds.join(',');

  // 1. Verificar idempotencia antes de cualquier validacion de cupos (ambito estudiante + periodo + huella)
  const existingByKey = await db
    .prepare(
      `SELECT id, selection_fingerprint FROM matriculas
       WHERE idempotency_key = ? AND estudiante_id = ? AND periodo_id = ?
       LIMIT 1`,
    )
    .bind(params.idempotencyKey, params.estudianteId, period.id)
    .first<{ id: number; selection_fingerprint: string }>();

  if (existingByKey) {
    if (
      existingByKey.selection_fingerprint &&
      existingByKey.selection_fingerprint !== selectionFingerprint
    ) {
      await recordAudit(db, {
        usuarioId: params.usuarioId,
        accion: 'CONFIRMAR_MATRICULA',
        entidad: 'matriculas',
        entidadId: String(existingByKey.id),
        resultado: 'RECHAZO',
        detalle: {
          code: 'IDEMPOTENCY_CONFLICT',
          idempotencyKey: params.idempotencyKey,
          expectedFingerprint: existingByKey.selection_fingerprint,
          receivedFingerprint: selectionFingerprint,
        },
        ipOrigen: params.clientIp,
      });
      return {
        ok: false,
        status: 409,
        code: 'IDEMPOTENCY_CONFLICT',
        message: 'La clave de idempotencia ya fue utilizada con una selección diferente de secciones.',
      };
    }

    const receipt = await getEnrollmentReceiptByStudent(db, params.estudianteId);
    if (receipt) {
      return { ok: true, status: 200, idempotentReplay: true, receipt };
    }
  }

  // 2. Verificar que no exista ya una matricula CONFIRMADA en el periodo
  const existingPeriodEnrollment = await db
    .prepare(
      `SELECT id, codigo_verificacion FROM matriculas
       WHERE estudiante_id = ? AND periodo_id = ? AND estado = 'CONFIRMADA'
       LIMIT 1`,
    )
    .bind(params.estudianteId, period.id)
    .first<{ id: number; codigo_verificacion: string }>();

  if (existingPeriodEnrollment) {
    await recordAudit(db, {
      usuarioId: params.usuarioId,
      accion: 'CONFIRMAR_MATRICULA',
      entidad: 'matriculas',
      entidadId: String(existingPeriodEnrollment.id),
      resultado: 'RECHAZO',
      detalle: { code: 'MATRICULA_DUPLICADA', codigoVerificacion: existingPeriodEnrollment.codigo_verificacion },
      ipOrigen: params.clientIp,
    });
    return {
      ok: false,
      status: 409,
      code: 'MATRICULA_DUPLICADA',
      message: `Ya cuentas con matrícula confirmada (${existingPeriodEnrollment.codigo_verificacion}) en el periodo ${period.codigo}.`,
    };
  }

  // 3. Revalidar reglas academicas, pago y cupos contra datos frescos de BD
  const profile = await getStudentProfileById(db, params.estudianteId);
  if (!profile) {
    return { ok: false, status: 404, code: 'ESTUDIANTE_NO_ENCONTRADO', message: 'Perfil no encontrado.' };
  }

  const planId = await getStudentPlanId(db, params.estudianteId);
  const payment = await getPaymentForStudent(db, params.estudianteId);
  const approvedSet = new Set(profile.aprobadosCursoIds);
  const sections = await getSectionsByIds(db, {
    planId,
    approvedCourseIds: approvedSet,
    seccionIds: params.seccionIds,
  });

  if (sections.length !== params.seccionIds.length) {
    return {
      ok: false,
      status: 400,
      code: 'SECCION_INVALIDA',
      message: 'Una o más secciones seleccionadas no pertenecen a tu plan o no están disponibles.',
    };
  }

  const validation = evaluateEnrollmentEligibility({
    sections,
    approvedCourseIds: approvedSet,
    condicionAcademica: profile.condicionAcademica,
    paymentStatus: payment.estado,
    planLimits: {
      regular: profile.condicionAcademica === 'REGULAR' ? profile.creditosMaximos : undefined,
      excelencia: profile.condicionAcademica === 'TERCIO_SUPERIOR' ? profile.creditosMaximos : undefined,
      minimos: 1,
    },
  });

  if (!validation.eligible) {
    const primaryIssue = validation.issues[0];
    const code = primaryIssue?.code ?? 'VALIDACION_FALLIDA';
    const status =
      code === 'SECCION_SIN_VACANTES' || code === 'CRUCE_HORARIO' || code === 'CURSO_DUPLICADO'
        ? 409
        : 400;

    await recordAudit(db, {
      usuarioId: params.usuarioId,
      accion: 'CONFIRMAR_MATRICULA',
      entidad: 'matriculas',
      entidadId: profile.codigoEstudiante,
      resultado: 'RECHAZO',
      detalle: { code, issues: validation.issues },
      ipOrigen: params.clientIp,
    });

    return {
      ok: false,
      status,
      code,
      message: primaryIssue?.message ?? 'La selección no cumple los requisitos de matrícula.',
      details: validation,
    };
  }

  // 4. Construir lote transaccional atomico para D1 / SQLite
  const shortSuffix = crypto.randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
  const codigoVerificacion = `MAT-${period.codigo}-${profile.codigoEstudiante}-${shortSuffix}`;

  const statements = [
    db
      .prepare(
        `INSERT INTO matriculas (codigo_verificacion, estudiante_id, periodo_id, estado, total_creditos, idempotency_key, selection_fingerprint)
         VALUES (?, ?, ?, 'CONFIRMADA', ?, ?, ?)`,
      )
      .bind(
        codigoVerificacion,
        params.estudianteId,
        period.id,
        validation.totalCredits,
        params.idempotencyKey,
        selectionFingerprint,
      ),
    ...sections.map((sec) =>
      db
        .prepare(
          `UPDATE secciones
           SET vacantes_ocupadas = vacantes_ocupadas + 1
           WHERE id = ? AND activa = 1`,
        )
        .bind(sec.id),
    ),
    ...sections.map((sec) =>
      db
        .prepare(
          `INSERT INTO detalle_matricula (matricula_id, seccion_id, creditos, vez_matricula)
           VALUES (
             (SELECT id FROM matriculas WHERE estudiante_id = ? AND periodo_id = ? AND idempotency_key = ?),
             (SELECT id FROM secciones WHERE id = ? AND activa = 1),
             ?,
             1
           )`,
        )
        .bind(params.estudianteId, period.id, params.idempotencyKey, sec.id, sec.creditos),
    ),
    db
      .prepare(
        `INSERT INTO auditoria (usuario_id, accion, entidad, entidad_id, resultado, detalle_json, ip_origen)
         VALUES (?, 'CONFIRMAR_MATRICULA', 'matriculas', ?, 'EXITO', ?, ?)`,
      )
      .bind(
        params.usuarioId,
        codigoVerificacion,
        JSON.stringify({
          seccionIds: normalizedSeccionIds,
          selectionFingerprint,
          totalCreditos: validation.totalCredits,
        }),
        params.clientIp,
      ),
  ];

  try {
    await db.batch(statements);
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);

    if (rawMsg.includes('idempotency_key')) {
      const concurrent = await db
        .prepare(
          `SELECT id, selection_fingerprint FROM matriculas
           WHERE idempotency_key = ? AND estudiante_id = ? AND periodo_id = ?
           LIMIT 1`,
        )
        .bind(params.idempotencyKey, params.estudianteId, period.id)
        .first<{ id: number; selection_fingerprint: string }>();
      if (concurrent) {
        if (
          concurrent.selection_fingerprint &&
          concurrent.selection_fingerprint !== selectionFingerprint
        ) {
          return {
            ok: false,
            status: 409,
            code: 'IDEMPOTENCY_CONFLICT',
            message: 'La clave de idempotencia ya fue utilizada con una selección diferente de secciones.',
          };
        }
        const receipt = await getEnrollmentReceiptByStudent(db, params.estudianteId);
        if (receipt) {
          return { ok: true, status: 200, idempotentReplay: true, receipt };
        }
      }
    }

    if (rawMsg.includes('matriculas.estudiante_id') || rawMsg.includes('UNIQUE')) {
      await recordAudit(db, {
        usuarioId: params.usuarioId,
        accion: 'CONFIRMAR_MATRICULA',
        entidad: 'matriculas',
        entidadId: profile.codigoEstudiante,
        resultado: 'RECHAZO',
        detalle: { code: 'MATRICULA_DUPLICADA', rawMsg },
        ipOrigen: params.clientIp,
      });
      return {
        ok: false,
        status: 409,
        code: 'MATRICULA_DUPLICADA',
        message: 'Ya existe una matrícula confirmada para este periodo académico.',
      };
    }

    // Violacion CHECK (vacantes_ocupadas <= capacidad_maxima) o guarda activa = 1 -> rollback atomico ejecutado
    await recordAudit(db, {
      usuarioId: params.usuarioId,
      accion: 'CONFIRMAR_MATRICULA',
      entidad: 'secciones',
      entidadId: normalizedSeccionIds.join(','),
      resultado: 'RECHAZO',
      detalle: {
        code: 'SECCION_SIN_VACANTES',
        aliasCode: 'VACANTES_AGOTADAS',
        motivo: 'Concurrencia en última vacante o sección inactiva',
        rawMsg,
      },
      ipOrigen: params.clientIp,
    });

    return {
      ok: false,
      status: 409,
      code: 'SECCION_SIN_VACANTES',
      message:
        'Una o más secciones se quedaron sin vacantes durante la confirmación. Ningún cupo fue descontado.',
      details: { aliasCode: 'VACANTES_AGOTADAS' },
    };
  }

  try {
    cache.invalidateOfferingsCache();
  } catch {
    // Una falla de cache se trata por separado del exito persistido de matricula (SDD §4)
  }
  const receipt = await getEnrollmentReceiptByStudent(db, params.estudianteId);
  if (!receipt) {
    throw new Error('La matrícula se confirmó pero no se pudo construir la constancia.');
  }
  return { ok: true, status: 201, idempotentReplay: false, receipt };
}

export async function getEnrollmentReceiptByStudent(
  db: D1Database,
  estudianteId: number,
): Promise<EnrollmentReceipt | null> {
  const period = await getActivePeriod(db);
  const header = await db
    .prepare(
      `SELECT m.id AS matricula_id, m.codigo_verificacion, m.estado, m.total_creditos, m.created_at,
              pa.codigo AS periodo_codigo, pa.nombre AS periodo_nombre,
              e.codigo_estudiante, u.nombre_completo, e.dni,
              f.nombre AS facultad, esc.nombre AS escuela, p.nombre AS programa,
              pe.codigo AS plan_codigo, e.condicion_academica
       FROM matriculas m
       JOIN periodos_academicos pa ON pa.id = m.periodo_id
       JOIN estudiantes e ON e.id = m.estudiante_id
       JOIN usuarios u ON u.id = e.usuario_id
       JOIN programas p ON p.id = e.programa_id
       JOIN escuelas esc ON esc.id = p.escuela_id
       JOIN facultades f ON f.id = esc.facultad_id
       JOIN planes_estudio pe ON pe.id = e.plan_id
       WHERE m.estudiante_id = ? AND m.periodo_id = ? AND m.estado = 'CONFIRMADA'
       LIMIT 1`,
    )
    .bind(estudianteId, period.id)
    .first<{
      matricula_id: number;
      codigo_verificacion: string;
      estado: 'CONFIRMADA' | 'ANULADA';
      total_creditos: number;
      created_at: string;
      periodo_codigo: string;
      periodo_nombre: string;
      codigo_estudiante: string;
      nombre_completo: string;
      dni: string;
      facultad: string;
      escuela: string;
      programa: string;
      plan_codigo: string;
      condicion_academica: 'REGULAR' | 'TERCIO_SUPERIOR' | 'OBSERVADO';
    }>();

  if (!header) return null;

  const itemsRes = await db
    .prepare(
      `SELECT dm.seccion_id, c.codigo AS curso_codigo, c.nombre AS curso_nombre,
              s.codigo_seccion, s.docente, s.aula, dm.creditos, dm.vez_matricula
       FROM detalle_matricula dm
       JOIN secciones s ON s.id = dm.seccion_id
       JOIN cursos c ON c.id = s.curso_id
       WHERE dm.matricula_id = ?
       ORDER BY c.codigo ASC`,
    )
    .bind(header.matricula_id)
    .all<{
      seccion_id: number;
      curso_codigo: string;
      curso_nombre: string;
      codigo_seccion: string;
      docente: string;
      aula: string;
      creditos: number;
      vez_matricula: number;
    }>();

  const items: EnrollmentReceiptItem[] = [];
  for (const row of itemsRes.results) {
    const schedulesRes = await db
      .prepare(
        `SELECT id, seccion_id, dia_semana, hora_inicio, hora_fin, tipo_sesion, aula_detalle
         FROM horarios
         WHERE seccion_id = ?
         ORDER BY id ASC`,
      )
      .bind(row.seccion_id)
      .all<{
        id: number;
        seccion_id: number;
        dia_semana: ScheduleBlock['diaSemana'];
        hora_inicio: string;
        hora_fin: string;
        tipo_sesion: ScheduleBlock['tipoSesion'];
        aula_detalle: string;
      }>();

    items.push({
      seccionId: row.seccion_id,
      cursoCodigo: row.curso_codigo,
      cursoNombre: row.curso_nombre,
      codigoSeccion: row.codigo_seccion,
      docente: row.docente,
      aula: row.aula,
      creditos: row.creditos,
      vezMatricula: row.vez_matricula,
      horarios: schedulesRes.results.map((h) => ({
        id: h.id,
        seccionId: h.seccion_id,
        diaSemana: h.dia_semana,
        horaInicio: h.hora_inicio,
        horaFin: h.hora_fin,
        tipoSesion: h.tipo_sesion,
        aulaDetalle: h.aula_detalle,
      })),
    });
  }

  return {
    matriculaId: header.matricula_id,
    codigoVerificacion: header.codigo_verificacion,
    estado: header.estado,
    totalCreditos: header.total_creditos,
    createdAt: header.created_at,
    periodoCodigo: header.periodo_codigo,
    periodoNombre: header.periodo_nombre,
    estudiante: {
      codigoEstudiante: header.codigo_estudiante,
      nombreCompleto: header.nombre_completo,
      dni: header.dni,
      facultad: header.facultad,
      escuela: header.escuela,
      programa: header.programa,
      planCodigo: header.plan_codigo,
      condicionAcademica: header.condicion_academica,
    },
    items,
  };
}
