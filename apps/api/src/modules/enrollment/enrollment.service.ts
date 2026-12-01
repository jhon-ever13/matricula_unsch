import type { D1Database } from '../../db/d1-types.ts';
import type {
  EnrollmentReceipt,
  EnrollmentReceiptItem,
  OfferingSection,
  ScheduleBlock,
  ValidationResult,
} from '../../shared.ts';
import { detectScheduleConflicts, evaluateEnrollmentEligibility } from '../../shared.ts';
import { recordAudit } from '../audit/audit.service.ts';
import { getStudentPlanId, getStudentProfileById } from '../auth/auth.service.ts';
import type { SelectiveCacheService } from '../cache/cache.service.ts';
import {
  getActivePeriod,
  getCurrentOrLatestPeriod,
  getOfferingsCatalog,
  getSectionsByIds,
} from '../catalog/offerings.service.ts';
import { getPaymentForStudent } from '../payments/payments.service.ts';

export async function getEffectiveCreditPolicy(
  db: D1Database,
  params: {
    periodoId: number;
    planId: number;
    condicionAcademica: 'REGULAR' | 'TERCIO_SUPERIOR' | 'OBSERVADO';
    fallbackMax: number;
  },
): Promise<{ maxCredits: number; policyVersion: number }> {
  const row = await db
    .prepare(
      `SELECT max_creditos, version
       FROM politicas_academicas
       WHERE periodo_id = ?
         AND condicion_academica = ?
         AND vigente = 1
         AND (plan_id = ? OR plan_id IS NULL)
       ORDER BY CASE WHEN plan_id = ? THEN 0 ELSE 1 END, version DESC
       LIMIT 1`,
    )
    .bind(params.periodoId, params.condicionAcademica, params.planId, params.planId)
    .first<{ max_creditos: number; version: number }>();

  if (!row) {
    return { maxCredits: params.fallbackMax, policyVersion: 1 };
  }
  return { maxCredits: row.max_creditos, policyVersion: row.version };
}

export async function evaluateEnrollmentWindow(
  db: D1Database,
  estudianteId: number,
  referenceNowIso?: string,
): Promise<{
  periodId: number;
  periodoCodigo: string;
  periodoNombre: string;
  periodoEstado: string;
  zonaHoraria: 'America/Lima';
  condicionAcademica: 'REGULAR' | 'TERCIO_SUPERIOR' | 'OBSERVADO';
  cohorte: 'REGULAR' | 'INGRESANTE';
  grupo: string;
  inicioLima: string;
  cierreLima: string;
  estadoTurno: 'PREVIO' | 'ABIERTO' | 'CERRADO';
  puedeConfirmar: boolean;
  reasonCode: string | null;
  reasonMessage: string | null;
} | null> {
  const period = await getCurrentOrLatestPeriod(db);
  const profile = await getStudentProfileById(db, estudianteId);
  if (!period || !profile) return null;

  const cohorte: 'REGULAR' | 'INGRESANTE' = profile.cicloActual === 1 ? 'INGRESANTE' : 'REGULAR';
  const groupLabels = {
    TERCIO_SUPERIOR: 'Grupo de Excelencia (Invicto / Tercio Superior)',
    REGULAR: cohorte === 'INGRESANTE' ? 'Cohorte Ingresante (Ciclo I)' : 'Estudiantes Regulares',
    OBSERVADO: 'Estudiantes en Condición Observada',
  } as const;

  const win = await db
    .prepare(
      `SELECT inicio_iso, cierre_iso, habilitada_oti
       FROM ventanas_matricula
       WHERE periodo_id = ? AND condicion_academica = ? AND cohorte = ?
       LIMIT 1`,
    )
    .bind(period.id, profile.condicionAcademica, cohorte)
    .first<{ inicio_iso: string; cierre_iso: string; habilitada_oti: number }>();

  const defaultInicio = `${period.fecha_inicio}T08:00:00-05:00`;
  const defaultCierre = `${period.fecha_fin}T23:59:59-05:00`;
  const inicioLima = win?.inicio_iso ?? defaultInicio;
  const cierreLima = win?.cierre_iso ?? defaultCierre;

  if (period.estado !== 'ACTIVO') {
    return {
      periodId: period.id,
      periodoCodigo: period.codigo,
      periodoNombre: period.nombre,
      periodoEstado: period.estado,
      zonaHoraria: 'America/Lima',
      condicionAcademica: profile.condicionAcademica,
      cohorte,
      grupo: groupLabels[profile.condicionAcademica],
      inicioLima,
      cierreLima,
      estadoTurno: period.estado === 'CERRADO' ? 'CERRADO' : 'PREVIO',
      puedeConfirmar: false,
      reasonCode: 'PERIODO_INACTIVO',
      reasonMessage: `El periodo ${period.codigo} no está activo para nuevas matrículas (estado: ${period.estado}).`,
    };
  }

  if (win) {
    if (win.habilitada_oti !== 1) {
      return {
        periodId: period.id,
        periodoCodigo: period.codigo,
        periodoNombre: period.nombre,
        periodoEstado: period.estado,
        zonaHoraria: 'America/Lima',
        condicionAcademica: profile.condicionAcademica,
        cohorte,
        grupo: groupLabels[profile.condicionAcademica],
        inicioLima,
        cierreLima,
        estadoTurno: 'CERRADO',
        puedeConfirmar: false,
        reasonCode: 'VENTANA_CERRADA',
        reasonMessage: 'La ventana de matrícula para tu grupo aún no ha sido habilitada por OTI.',
      };
    }

    const nowMs = referenceNowIso ? Date.parse(referenceNowIso) : Date.now();
    const startMs = Date.parse(win.inicio_iso);
    const endMs = Date.parse(win.cierre_iso);

    // Inicio inclusivo (>=), cierre exclusivo (<) en America/Lima (RF-16 / CA-09)
    if (Number.isFinite(startMs) && nowMs < startMs) {
      return {
        periodId: period.id,
        periodoCodigo: period.codigo,
        periodoNombre: period.nombre,
        periodoEstado: period.estado,
        zonaHoraria: 'America/Lima',
        condicionAcademica: profile.condicionAcademica,
        cohorte,
        grupo: groupLabels[profile.condicionAcademica],
        inicioLima,
        cierreLima,
        estadoTurno: 'PREVIO',
        puedeConfirmar: false,
        reasonCode: 'VENTANA_CERRADA',
        reasonMessage: `Tu turno de matrícula inicia el ${inicioLima} (America/Lima).`,
      };
    }

    if (Number.isFinite(endMs) && nowMs >= endMs) {
      return {
        periodId: period.id,
        periodoCodigo: period.codigo,
        periodoNombre: period.nombre,
        periodoEstado: period.estado,
        zonaHoraria: 'America/Lima',
        condicionAcademica: profile.condicionAcademica,
        cohorte,
        grupo: groupLabels[profile.condicionAcademica],
        inicioLima,
        cierreLima,
        estadoTurno: 'CERRADO',
        puedeConfirmar: false,
        reasonCode: 'VENTANA_CERRADA',
        reasonMessage: `Tu ventana de matrícula cerró el ${cierreLima} (America/Lima).`,
      };
    }
  }

  return {
    periodId: period.id,
    periodoCodigo: period.codigo,
    periodoNombre: period.nombre,
    periodoEstado: period.estado,
    zonaHoraria: 'America/Lima',
    condicionAcademica: profile.condicionAcademica,
    cohorte,
    grupo: groupLabels[profile.condicionAcademica],
    inicioLima,
    cierreLima,
    estadoTurno: 'ABIERTO',
    puedeConfirmar: true,
    reasonCode: null,
    reasonMessage: null,
  };
}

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
    requestId?: string;
    referenceNowIso?: string;
  },
): Promise<
  | { ok: true; status: number; idempotentReplay: boolean; receipt: EnrollmentReceipt }
  | { ok: false; status: number; code: string; message: string; details?: unknown }
> {
  const period = await getCurrentOrLatestPeriod(db);
  if (!period) {
    return {
      ok: false,
      status: 409,
      code: 'PERIODO_INACTIVO',
      message: 'No existe un periodo académico configurado.',
    };
  }

  const normalizedSeccionIds = Array.from(new Set(params.seccionIds)).sort((a, b) => a - b);
  const selectionFingerprint = normalizedSeccionIds.join(',');

  // 1. Verificar idempotencia ANTES de validar periodo/ventana/cupos (RF-10 & CA-09: recuperable incluso tras cierre)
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
          requestId: params.requestId,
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

  // 1b. Para intentos nuevos, exigir periodo ACTIVO y ventana abierta en America/Lima (RF-03, RF-16, CA-09)
  const windowEval = await evaluateEnrollmentWindow(db, params.estudianteId, params.referenceNowIso);
  if (!windowEval || !windowEval.puedeConfirmar) {
    const code = windowEval?.reasonCode ?? 'VENTANA_CERRADA';
    const message =
      windowEval?.reasonMessage ?? 'El periodo o ventana de confirmación se encuentra cerrado.';
    await recordAudit(db, {
      usuarioId: params.usuarioId,
      accion: 'CONFIRMAR_MATRICULA',
      entidad: 'ventanas_matricula',
      entidadId: `${params.estudianteId}:${period.codigo}`,
      resultado: 'RECHAZO',
      detalle: {
        code,
        requestId: params.requestId,
        estadoTurno: windowEval?.estadoTurno ?? 'CERRADO',
        inicioLima: windowEval?.inicioLima,
        cierreLima: windowEval?.cierreLima,
      },
      ipOrigen: params.clientIp,
    });
    return { ok: false, status: 409, code, message };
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
      detalle: {
        code: 'MATRICULA_DUPLICADA',
        requestId: params.requestId,
        codigoVerificacion: existingPeriodEnrollment.codigo_verificacion,
      },
      ipOrigen: params.clientIp,
    });
    return {
      ok: false,
      status: 409,
      code: 'MATRICULA_DUPLICADA',
      message: `Ya cuentas con matrícula confirmada (${existingPeriodEnrollment.codigo_verificacion}) en el periodo ${period.codigo}.`,
    };
  }

  // 3. Revalidar reglas academicas, politica versionada (RF-20), pago y cupos contra datos frescos de BD
  const profile = await getStudentProfileById(db, params.estudianteId);
  if (!profile) {
    return { ok: false, status: 404, code: 'ESTUDIANTE_NO_ENCONTRADO', message: 'Perfil no encontrado.' };
  }

  const planId = await getStudentPlanId(db, params.estudianteId);
  const policy = await getEffectiveCreditPolicy(db, {
    periodoId: period.id,
    planId,
    condicionAcademica: profile.condicionAcademica,
    fallbackMax: profile.creditosMaximos,
  });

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
      regular: profile.condicionAcademica === 'REGULAR' ? policy.maxCredits : undefined,
      excelencia: profile.condicionAcademica === 'TERCIO_SUPERIOR' ? policy.maxCredits : undefined,
      observado: profile.condicionAcademica === 'OBSERVADO' ? policy.maxCredits : undefined,
      minimos: 1,
    },
  });

  if (!validation.eligible) {
    const primaryIssue = validation.issues[0];
    const rawCode = primaryIssue?.code ?? 'VALIDACION_FALLIDA';
    let code: string = rawCode;
    let status = 422;

    if (rawCode === 'SECCION_SIN_VACANTES') {
      code = 'VACANTES_AGOTADAS';
      status = 409;
    } else if (rawCode === 'CRUCE_HORARIO' || rawCode === 'CURSO_DUPLICADO') {
      // RF-06 / CA-02: cruce horario y curso duplicado se rechazan con 422
      status = 422;
    } else if (rawCode === 'PAGO_NO_APROBADO' && payment.estado === 'PENDIENTE') {
      code = 'PAGO_PENDIENTE';
      status = 422;
    } else if (rawCode === 'LIMITE_CREDITOS' && validation.totalCredits > validation.maxCredits) {
      code = 'EXCESO_CREDITOS';
      status = 422;
    } else if (rawCode === 'PRERREQUISITO_PENDIENTE' || rawCode === 'PAGO_NO_APROBADO' || rawCode === 'LIMITE_CREDITOS') {
      status = 422;
    } else {
      status = 400;
    }

    await recordAudit(db, {
      usuarioId: params.usuarioId,
      accion: 'CONFIRMAR_MATRICULA',
      entidad: 'matriculas',
      entidadId: profile.codigoEstudiante,
      resultado: 'RECHAZO',
      detalle: { code, rawCode, requestId: params.requestId, politicaVersion: policy.policyVersion, issues: validation.issues },
      ipOrigen: params.clientIp,
    });

    return {
      ok: false,
      status,
      code,
      message: primaryIssue?.message ?? 'La selección no cumple los requisitos de matrícula.',
      details: { ...validation, legacyCode: rawCode, politicaVersion: policy.policyVersion },
    };
  }

  // 4. Construir lote transaccional atomico para D1 / SQLite
  const shortSuffix = crypto.randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
  const codigoVerificacion = `MAT-${period.codigo}-${profile.codigoEstudiante}-${shortSuffix}`;

  const statements = [
    db
      .prepare(
        `INSERT INTO matriculas (codigo_verificacion, estudiante_id, periodo_id, estado, total_creditos, idempotency_key, selection_fingerprint, politica_version)
         VALUES (?, ?, ?, 'CONFIRMADA', ?, ?, ?, ?)`,
      )
      .bind(
        codigoVerificacion,
        params.estudianteId,
        period.id,
        validation.totalCredits,
        params.idempotencyKey,
        selectionFingerprint,
        policy.policyVersion,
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
    const isVacancyConstraint =
      rawMsg.includes('CHECK') ||
      rawMsg.includes('NOT NULL') ||
      rawMsg.includes('vacantes_ocupadas');

    if (isVacancyConstraint) {
      await recordAudit(db, {
        usuarioId: params.usuarioId,
        accion: 'CONFIRMAR_MATRICULA',
        entidad: 'secciones',
        entidadId: normalizedSeccionIds.join(','),
        resultado: 'RECHAZO',
        detalle: {
          code: 'VACANTES_AGOTADAS',
          legacyCode: 'SECCION_SIN_VACANTES',
          motivo: 'Concurrencia en última vacante o sección inactiva',
          rawMsg,
        },
        ipOrigen: params.clientIp,
      });

      return {
        ok: false,
        status: 409,
        code: 'VACANTES_AGOTADAS',
        message:
          'Una o más secciones se quedaron sin vacantes durante la confirmación. Ningún cupo fue descontado.',
        details: { legacyCode: 'SECCION_SIN_VACANTES' },
      };
    }

    const correlationId = crypto.randomUUID();
    await recordAudit(db, {
      usuarioId: params.usuarioId,
      accion: 'CONFIRMAR_MATRICULA',
      entidad: 'matriculas',
      entidadId: correlationId,
      resultado: 'ERROR',
      detalle: { correlationId, rawMsg },
      ipOrigen: params.clientIp,
    });

    return {
      ok: false,
      status: 500,
      code: 'ERROR_TECNICO',
      message: `Error técnico al confirmar matrícula (correlación: ${correlationId}).`,
      details: { correlationId },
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
  const period = await getCurrentOrLatestPeriod(db);
  if (!period) return null;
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

/**
 * CU-10: Consultar turno de matricula (hora peruana America/Lima)
 */
export async function getStudentTurnInfo(
  db: D1Database,
  estudianteId: number,
  referenceNowIso?: string,
) {
  return evaluateEnrollmentWindow(db, estudianteId, referenceNowIso);
}

/**
 * CU-11: Consultar estado persistido de matricula (consulta transaccional directa, incluso tras cierre)
 */
export async function getEnrollmentStatusByStudent(db: D1Database, estudianteId: number) {
  const period = await getCurrentOrLatestPeriod(db);
  const receipt = await getEnrollmentReceiptByStudent(db, estudianteId);
  return {
    periodoCodigo: period?.codigo ?? 'SIN_PERIODO',
    periodoNombre: period?.nombre ?? 'Sin periodo configurado',
    periodoEstado: period?.estado ?? 'CERRADO',
    estado: receipt ? ('CONFIRMADA' as const) : ('SIN_MATRICULA' as const),
    codigoVerificacion: receipt?.codigoVerificacion ?? null,
    totalCreditos: receipt?.totalCreditos ?? 0,
    createdAt: receipt?.createdAt ?? null,
    constanciaDisponible: receipt !== null,
  };
}

/**
 * CU-12: Guardar y recuperar borrador con version optimista (sin consumir cupos)
 */
export async function getEnrollmentDraft(db: D1Database, estudianteId: number) {
  const period = await getActivePeriod(db);
  const row = await db
    .prepare(
      `SELECT id, seccion_ids_json, version, updated_at
       FROM borradores_matricula
       WHERE estudiante_id = ? AND periodo_id = ?
       LIMIT 1`,
    )
    .bind(estudianteId, period.id)
    .first<{ id: number; seccion_ids_json: string; version: number; updated_at: string }>();

  if (!row) {
    return {
      exists: false,
      periodoCodigo: period.codigo,
      seccionIds: [] as number[],
      validSeccionIds: [] as number[],
      unavailableSeccionIds: [] as number[],
      version: 0,
      updatedAt: null as string | null,
    };
  }

  let parsedIds: number[] = [];
  try {
    const raw = JSON.parse(row.seccion_ids_json);
    if (Array.isArray(raw)) {
      parsedIds = raw.filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0);
    }
  } catch {
    parsedIds = [];
  }

  const planId = await getStudentPlanId(db, estudianteId);
  const profile = await getStudentProfileById(db, estudianteId);
  const sections =
    parsedIds.length > 0
      ? await getSectionsByIds(db, {
          planId,
          approvedCourseIds: new Set(profile?.aprobadosCursoIds ?? []),
          seccionIds: parsedIds,
        })
      : [];

  const validSeccionIds = sections
    .filter((s) => s.activa && s.vacantesDisponibles > 0)
    .map((s) => s.id);
  const validSet = new Set(validSeccionIds);
  const unavailableSeccionIds = parsedIds.filter((id) => !validSet.has(id));

  return {
    exists: true,
    periodoCodigo: period.codigo,
    seccionIds: parsedIds,
    validSeccionIds,
    unavailableSeccionIds,
    version: row.version,
    updatedAt: row.updated_at,
  };
}

export async function saveEnrollmentDraft(
  db: D1Database,
  params: { estudianteId: number; seccionIds: number[]; expectedVersion?: number },
): Promise<
  | { ok: true; seccionIds: number[]; version: number; updatedAt: string }
  | { ok: false; status: number; code: string; message: string; currentVersion?: number }
> {
  const period = await getActivePeriod(db);
  if (period.estado === 'CERRADO') {
    return {
      ok: false,
      status: 409,
      code: 'PERIODO_CERRADO',
      message: 'El periodo académico está cerrado y no admite guardar borradores.',
    };
  }

  const normalizedIds = Array.from(
    new Set(params.seccionIds.filter((n) => Number.isInteger(n) && n > 0)),
  ).sort((a, b) => a - b);

  const existing = await db
    .prepare(
      `SELECT id, version FROM borradores_matricula
       WHERE estudiante_id = ? AND periodo_id = ?
       LIMIT 1`,
    )
    .bind(params.estudianteId, period.id)
    .first<{ id: number; version: number }>();

  if (!existing) {
    if (params.expectedVersion !== undefined && params.expectedVersion !== 0) {
      return {
        ok: false,
        status: 409,
        code: 'VERSION_OBSOLETA',
        message: 'La versión del borrador no coincide con el estado actual.',
        currentVersion: 0,
      };
    }
    await db
      .prepare(
        `INSERT INTO borradores_matricula (estudiante_id, periodo_id, seccion_ids_json, version, updated_at)
         VALUES (?, ?, ?, 1, datetime('now'))`,
      )
      .bind(params.estudianteId, period.id, JSON.stringify(normalizedIds))
      .run();
  } else {
    if (params.expectedVersion !== undefined && params.expectedVersion !== existing.version) {
      return {
        ok: false,
        status: 409,
        code: 'VERSION_OBSOLETA',
        message: 'Otra sesión actualizó el borrador. Recarga la versión más reciente.',
        currentVersion: existing.version,
      };
    }
    const nextVersion = existing.version + 1;
    await db
      .prepare(
        `UPDATE borradores_matricula
         SET seccion_ids_json = ?, version = ?, updated_at = datetime('now')
         WHERE id = ?`,
      )
      .bind(JSON.stringify(normalizedIds), nextVersion, existing.id)
      .run();
  }

  const updated = await db
    .prepare(
      `SELECT version, updated_at FROM borradores_matricula
       WHERE estudiante_id = ? AND periodo_id = ?
       LIMIT 1`,
    )
    .bind(params.estudianteId, period.id)
    .first<{ version: number; updated_at: string }>();

  return {
    ok: true,
    seccionIds: normalizedIds,
    version: updated?.version ?? 1,
    updatedAt: updated?.updated_at ?? new Date().toISOString(),
  };
}

/**
 * CU-13: Revisar secciones alternativas compatibles del mismo curso cuando una seccion se agota
 */
export async function getCompatibleAlternativeSections(
  db: D1Database,
  params: { estudianteId: number; cursoId: number; selectedSeccionIds: number[] },
): Promise<{ cursoId: number; alternatives: OfferingSection[] }> {
  const planId = await getStudentPlanId(db, params.estudianteId);
  const profile = await getStudentProfileById(db, params.estudianteId);
  const catalog = await getOfferingsCatalog(db, {
    planId,
    approvedCourseIds: new Set(profile?.aprobadosCursoIds ?? []),
  });

  // Secciones ya elegidas de OTROS cursos (para filtrar cruces horarios)
  const selectedSet = new Set(params.selectedSeccionIds);
  const otherSelected = catalog.sections.filter(
    (s) => selectedSet.has(s.id) && s.cursoId !== params.cursoId,
  );

  const candidates = catalog.sections.filter(
    (s) =>
      s.cursoId === params.cursoId &&
      s.activa &&
      s.vacantesDisponibles > 0 &&
      !selectedSet.has(s.id),
  );

  const alternatives = candidates.filter((cand) => {
    const conflicts = detectScheduleConflicts([...otherSelected, cand]);
    return conflicts.length === 0;
  });

  return { cursoId: params.cursoId, alternatives };
}
