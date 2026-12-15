import { enrollmentFees, totalFees } from '../payments/enrollment-fees.ts';
import type { D1Database } from '../../db/d1-types.ts';
import type {
  EnrollmentReceipt,
  EnrollmentReceiptItem,
  OfferingSection,
  StudentProfile,
  ScheduleBlock,
  ValidationResult,
} from '../../shared.ts';
import {
  compareAcademicPeriods,
  detectDuplicateCourses,
  electiveLimitExceeded,
  evaluateEnrollmentEligibility,
} from '../../shared.ts';
import { recordAudit } from '../audit/audit.service.ts';
import { getStudentProfileById } from '../auth/auth.service.ts';
import type { SelectiveCacheService } from '../cache/cache.service.ts';
import {
  type ActivePeriodRow,
  getCurrentOrLatestPeriod,
  getOfferingsCatalog,
} from '../catalog/offerings.service.ts';
import { getEnrollmentPaymentStatus } from '../payments/payments.service.ts';
import { prepareReceiptArchive } from '../receipts/receipt-archive.service.ts';

export async function getEffectiveCreditPolicy(
  db: D1Database,
  params: {
    periodoId: number;
    planId: number;
    condicionAcademica: 'REGULAR' | 'TERCIO_SUPERIOR' | 'OBSERVADO';
    fallbackMax: number;
    invictoAcreditado?: boolean;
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

  const ceiling = row && params.invictoAcreditado ? 26 : 22;
  return {
    maxCredits: Math.min(ceiling, row?.max_creditos ?? params.fallbackMax),
    policyVersion: row?.version ?? 1,
  };
}

function enrollmentCohort(profile: StudentProfile, periodCode: string) {
  return profile.cicloActual === 1 &&
    profile.periodoIngreso &&
    compareAcademicPeriods(profile.periodoIngreso, periodCode) === 0
    ? 'INGRESANTE' as const
    : 'REGULAR' as const;
}

export async function evaluateEnrollmentWindow(
  db: D1Database,
  estudianteId: number,
  referenceNowIso?: string,
  context?: { period: ActivePeriodRow; profile: StudentProfile },
) {
  const period = context?.period ?? await getCurrentOrLatestPeriod(db);
  if (!period) return null;
  const profile = context?.profile ?? await getStudentProfileById(db, estudianteId, period.id);
  if (!profile) return null;

  const cohorte = enrollmentCohort(profile, period.codigo);
  const groupLabels = {
    TERCIO_SUPERIOR: 'Estudiantes del Tercio Superior',
    REGULAR: cohorte === 'INGRESANTE' ? 'Cohorte Ingresante (Ciclo I)' : 'Estudiantes Regulares',
    OBSERVADO: 'Estudiantes en Condición Observada',
  } as const;

  const win = await db
    .prepare(
      `SELECT inicio_iso, cierre_iso, habilitada_oti
       FROM ventanas_matricula
       WHERE periodo_id = ? AND condicion_academica = ? AND cohorte = ?`,
    )
    .bind(period.id, profile.condicionAcademica, cohorte)
    .first<{ inicio_iso: string; cierre_iso: string; habilitada_oti: number }>();

  const now = referenceNowIso ? Date.parse(referenceNowIso) : Date.now();
  const start = win ? Date.parse(win.inicio_iso) : NaN;
  const end = win ? Date.parse(win.cierre_iso) : NaN;
  const hasWindow = win?.habilitada_oti === 1 && start < end && Number.isFinite(now);
  const state = {
    periodId: period.id,
    periodoCodigo: period.codigo,
    periodoNombre: period.nombre,
    periodoEstado: period.estado,
    zonaHoraria: 'America/Lima' as const,
    condicionAcademica: profile.condicionAcademica,
    cohorte,
    grupo: groupLabels[profile.condicionAcademica],
    inicioLima: win?.inicio_iso ?? null,
    cierreLima: win?.cierre_iso ?? null,
  };

  if (period.estado !== 'ACTIVO') {
    return {
      ...state,
      estadoTurno: (period.estado === 'CERRADO' ? 'CERRADO' : 'PREVIO') as 'CERRADO' | 'PREVIO',
      puedeConfirmar: false,
      reasonCode: 'PERIODO_INACTIVO',
      reasonMessage: `El periodo ${period.codigo} no está activo para nuevas matrículas.`,
    };
  }

  if (!hasWindow || now < start || now >= end) {
    return {
      ...state,
      estadoTurno: (hasWindow && now < start ? 'PREVIO' : 'CERRADO') as 'PREVIO' | 'CERRADO',
      puedeConfirmar: false,
      reasonCode: 'VENTANA_CERRADA',
      reasonMessage: !hasWindow
        ? 'OTI aún no ha asignado un turno habilitado para tu grupo.'
        : now < start
          ? `Tu turno de matrícula inicia el ${state.inicioLima} (America/Lima).`
          : `Tu turno de matrícula cerró el ${state.cierreLima} (America/Lima).`,
    };
  }

  return {
    ...state,
    estadoTurno: 'ABIERTO' as const,
    puedeConfirmar: true,
    reasonCode: null,
    reasonMessage: null,
  };
}

export function getStudentCreditPolicy(db: D1Database, periodId: number, profile: StudentProfile) {
  return getEffectiveCreditPolicy(db, {
    periodoId: periodId,
    planId: profile.planId ?? 0,
    condicionAcademica: profile.condicionAcademica,
    fallbackMax: profile.creditosMaximos,
    invictoAcreditado: profile.invictoAcreditado,
  });
}

async function getPublishedSeries(
  db: D1Database,
  period: ActivePeriodRow,
  profile: StudentProfile,
) {
  const cohorte = enrollmentCohort(profile, period.codigo);
  const paridad = /-(?:2|II)$/i.test(period.codigo) ? 'PAR' : 'IMPAR';
  const blocks = await db
    .prepare(
      `SELECT b.serie, b.escuela_id, b.electivos_ids_json
       FROM bloques_oferta b
       JOIN planes_estudio pe ON pe.id = b.plan_id
       JOIN programas p ON p.id = pe.programa_id AND p.escuela_id = b.escuela_id
       WHERE b.periodo_id = ? AND b.plan_id = ? AND b.cohorte = ?
         AND b.paridad_semestre = ? AND b.estado = 'PUBLICADO' AND b.serie <= ?`,
    )
    .bind(period.id, profile.planId ?? null, cohorte, paridad, profile.serieActual)
    .all<{ serie: number; escuela_id: number; electivos_ids_json: string }>();

  return {
    cohorte,
    paridad,
    blocks: new Map(blocks.results.map((block) => [block.serie, block])),
  };
}

function describeSelectionFailure(validation: ValidationResult) {
  const issue = validation.issues[0];
  const rawCode = issue?.code ?? 'VALIDACION_FALLIDA';
  const message = issue?.message ?? 'La selección no cumple los requisitos de matrícula.';
  if (rawCode === 'SECCION_SIN_VACANTES') return { status: 409, code: 'VACANTES_AGOTADAS', message, rawCode };
  if (rawCode === 'PAGO_NO_APROBADO' && validation.paymentStatus === 'PENDIENTE') {
    return { status: 422, code: 'PAGO_PENDIENTE', message, rawCode };
  }
  if (rawCode === 'LIMITE_CREDITOS' && validation.totalCredits > validation.maxCredits) {
    return { status: 422, code: 'EXCESO_CREDITOS', message, rawCode };
  }
  return { status: rawCode === 'SELECCION_VACIA' ? 400 : 422, code: rawCode, message, rawCode };
}

export async function getStudentOffer(
  db: D1Database,
  estudianteId: number,
  context?: { period: ActivePeriodRow; referenceNowIso?: string },
) {
  const period = context?.period ?? await getCurrentOrLatestPeriod(db);
  const profile = await getStudentProfileById(db, estudianteId, period?.id);
  if (!profile) return null;

  const policy = period ? await getStudentCreditPolicy(db, period.id, profile)
    : { maxCredits: Math.min(profile.creditosMaximos, 22), policyVersion: 1 };
  const base = {
    periodo: period,
    profile,
    creditosMaximos: policy.maxCredits,
    politicaVersion: policy.policyVersion,
    courses: [] as Awaited<ReturnType<typeof getOfferingsCatalog>>['courses'],
    sections: [] as OfferingSection[],
  };
  if (!profile.perfilCompleto || profile.planId == null || profile.serieActual === null) {
    return { ...base, reasonCode: 'PERFIL_INCOMPLETO', turnReason: profile.perfilIncidencias.join(' ') };
  }
  const window = period && await evaluateEnrollmentWindow(db, estudianteId, context?.referenceNowIso, { period, profile });
  if (!period || !window?.puedeConfirmar) {
    return {
      ...base,
      reasonCode: window?.reasonCode ?? 'PERIODO_INACTIVO',
      turnReason: window?.reasonMessage ?? 'No existe un periodo académico configurado.',
    };
  }
  const published = await getPublishedSeries(db, period, profile);
  if (!published.blocks.has(profile.serieActual)) {
    return {
      ...base,
      reasonCode: 'BLOQUE_NO_PUBLICADO',
      turnReason: 'El bloque de tu serie o cohorte aún no ha sido publicado por OTI.',
    };
  }

  const grades = new Map<number, number>();
  for (const attempt of profile.aprobadosDetalle) {
    grades.set(attempt.cursoId, Math.max(grades.get(attempt.cursoId) ?? 0, attempt.nota));
  }
  const catalog = await getOfferingsCatalog(db, {
    periodoId: period.id,
    planId: profile.planId,
    approvedCourseGrades: grades,
    approvedCredits: profile.creditosAprobados,
  });
  const electives = new Map<number, Set<number>>();
  for (const [series, block] of published.blocks) {
    const ids: unknown = JSON.parse(block.electivos_ids_json);
    electives.set(series, new Set(Array.isArray(ids) ? ids.slice(0, 2) : []));
  }
  const sections = catalog.sections.filter((section) => {
    const block = published.blocks.get(section.serie);
    if (!block || !section.activa || section.escuelaId !== block.escuela_id) return false;
    if (published.cohorte === 'INGRESANTE') {
      return section.ciclo === 1 && section.tipoCurso === 'OBLIGATORIO';
    }
    return section.paridadSemestre === published.paridad &&
      (section.tipoCurso === 'OBLIGATORIO' || electives.get(section.serie)?.has(section.cursoId));
  });
  const sectionIds = new Set(sections.map((section) => section.id));
  const courses = catalog.courses
    .map((course) => ({ ...course, secciones: course.secciones.filter((section) => sectionIds.has(section.id)) }))
    .filter((course) => course.secciones.length > 0);

  return { ...base, courses, sections, reasonCode: null, turnReason: null };
}

type StudentOffer = NonNullable<Awaited<ReturnType<typeof getStudentOffer>>>;

function validateOfferedSelection(
  offer: StudentOffer,
  sections: OfferingSection[],
  paymentStatus: 'PENDIENTE' | 'APROBADO' | 'RECHAZADO',
): ValidationResult {
  return evaluateEnrollmentEligibility({
    sections,
    approvedCourseIds: new Set(offer.profile.aprobadosCursoIds),
    condicionAcademica: offer.profile.condicionAcademica,
    paymentStatus,
    maxElectives: offer.profile.maxElectivosPorPeriodo,
    planLimits: {
      regular: offer.creditosMaximos,
      excelencia: offer.creditosMaximos,
      observado: offer.creditosMaximos,
      minimos: 1,
    },
  });
}

export async function validateStudentSelection(
  db: D1Database,
  params: { estudianteId: number; seccionIds: number[]; paymentMode?: string },
): Promise<
  | { ok: true; validation: ValidationResult }
  | { ok: false; status: number; code: string; message: string; details?: unknown }
> {
  const offer = await getStudentOffer(db, params.estudianteId);
  if (!offer) {
    return { ok: false, status: 404, code: 'ESTUDIANTE_NO_ENCONTRADO', message: 'Perfil no encontrado.' };
  }
  if (offer.reasonCode) {
    return {
      ok: false,
      status: offer.reasonCode === 'PERFIL_INCOMPLETO' ? 422 : 409,
      code: offer.reasonCode,
      message: offer.turnReason,
    };
  }

  const sections = offer.sections.filter((section) => params.seccionIds.includes(section.id));
  if (sections.length !== params.seccionIds.length) {
    return {
      ok: false,
      status: 409,
      code: 'BLOQUE_NO_PUBLICADO',
      message: 'Una o más secciones seleccionadas no están disponibles en tu oferta de matrícula.',
    };
  }

  const payment = await getEnrollmentPaymentStatus(db, params.estudianteId, offer.periodo!.id, params.paymentMode);
  const validation = validateOfferedSelection(offer, sections, payment);
  if (validation.eligible) return { ok: true, validation };
  return { ok: false, ...describeSelectionFailure(validation), details: { ...validation, politicaVersion: offer.politicaVersion } };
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
    paymentMode?: string;
    archiveReceipt?: boolean;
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
      `SELECT id, periodo_id, selection_fingerprint FROM matriculas
       WHERE idempotency_key = ? AND estudiante_id = ? AND estado = 'CONFIRMADA'
         AND (periodo_id = ? OR selection_fingerprint = ?)
       ORDER BY (periodo_id = ?) DESC
       LIMIT 1`,
    )
    .bind(params.idempotencyKey, params.estudianteId, period.id, selectionFingerprint, period.id)
    .first<{ id: number; periodo_id: number; selection_fingerprint: string }>();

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

    const receipt = await getEnrollmentReceiptByStudent(db, params.estudianteId, existingByKey.periodo_id);
    if (receipt) {
      return { ok: true, status: 200, idempotentReplay: true, receipt };
    }
  }

  const offer = await getStudentOffer(db, params.estudianteId, { period, referenceNowIso: params.referenceNowIso });
  if (!offer) {
    return { ok: false, status: 404, code: 'ESTUDIANTE_NO_ENCONTRADO', message: 'Perfil no encontrado.' };
  }
  const profile = offer.profile;
  const selected = new Set(normalizedSeccionIds);
  const sections = offer.sections.filter((section) => selected.has(section.id));
  const rejectionCode = offer.reasonCode ??
    (sections.length !== normalizedSeccionIds.length ? 'BLOQUE_NO_PUBLICADO' : null);

  if (rejectionCode) {
    await recordAudit(db, {
      usuarioId: params.usuarioId,
      accion: 'CONFIRMAR_MATRICULA',
      entidad: 'matriculas',
      entidadId: profile.codigoEstudiante,
      resultado: 'RECHAZO',
      detalle: { code: rejectionCode, requestId: params.requestId, seccionIds: normalizedSeccionIds },
      ipOrigen: params.clientIp,
    });
    return {
      ok: false,
      status: rejectionCode === 'PERFIL_INCOMPLETO' ? 422 : 409,
      code: rejectionCode,
      message: offer.turnReason ?? 'Una o más secciones seleccionadas no están disponibles en tu oferta de matrícula.',
      details: rejectionCode === 'PERFIL_INCOMPLETO' ? { incidencias: profile.perfilIncidencias } : undefined,
    };
  }

  const fees = await enrollmentFees(db, params.estudianteId, period.id);
  const amount = totalFees(fees, sections);
  const attempt = (cursoId: number) => fees.some(fee => fee.cursoId === cursoId) ? 2 : 1;
  const paymentStatus = await getEnrollmentPaymentStatus(db, params.estudianteId, period.id, params.paymentMode);
  const validation = validateOfferedSelection(offer, sections, paymentStatus);

  if (!validation.eligible) {
    const { status, code, message, rawCode } = describeSelectionFailure(validation);
    if (code === 'VACANTES_AGOTADAS') {
      const stored = await db.prepare(
        `SELECT selection_fingerprint FROM matriculas
         WHERE estudiante_id = ? AND periodo_id = ? AND idempotency_key = ? AND estado = 'CONFIRMADA'`,
      ).bind(params.estudianteId, period.id, params.idempotencyKey).first<{ selection_fingerprint: string }>();
      if (stored?.selection_fingerprint === selectionFingerprint) {
        const receipt = await getEnrollmentReceiptByStudent(db, params.estudianteId, period.id);
        if (receipt) return { ok: true, status: 200, idempotentReplay: true, receipt };
      } else if (stored) {
        return { ok: false, status: 409, code: 'IDEMPOTENCY_CONFLICT', message: 'La clave pertenece a otra selección.' };
      }
    }

    await recordAudit(db, {
      usuarioId: params.usuarioId,
      accion: 'CONFIRMAR_MATRICULA',
      entidad: 'matriculas',
      entidadId: profile.codigoEstudiante,
      resultado: 'RECHAZO',
      detalle: { code, rawCode, requestId: params.requestId, politicaVersion: offer.politicaVersion, issues: validation.issues },
      ipOrigen: params.clientIp,
    });

    return {
      ok: false,
      status,
      code,
      message,
      details: { ...validation, legacyCode: rawCode, politicaVersion: offer.politicaVersion },
    };
  }

  // 4. Construir lote transaccional atomico para D1 / SQLite
  const shortSuffix = crypto.randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
  const codigoVerificacion = `MAT-${period.codigo}-${profile.codigoEstudiante}-${shortSuffix}`;
  const snapshot: Omit<EnrollmentReceipt, 'matriculaId'> = {
    codigoVerificacion,
    estado: 'CONFIRMADA',
    totalCreditos: validation.totalCredits,
    createdAt: new Date().toISOString(),
    periodoCodigo: period.codigo,
    periodoNombre: period.nombre,
    estudiante: {
      codigoEstudiante: profile.codigoEstudiante,
      nombreCompleto: profile.nombreCompleto,
      dni: profile.dni,
      facultad: profile.facultad,
      escuela: profile.escuela,
      programa: profile.programa,
      planCodigo: profile.planCodigo,
      condicionAcademica: profile.condicionAcademica,
    },
    items: sections.map((section) => ({
      seccionId: section.id,
      cursoCodigo: section.cursoCodigo,
      cursoNombre: section.cursoNombre,
      codigoSeccion: section.codigoSeccion,
      docente: section.docente,
      aula: section.aula,
      creditos: section.creditos,
      vezMatricula: attempt(section.cursoId),
      horarios: section.horarios,
    })).sort((a, b) => a.cursoCodigo.localeCompare(b.cursoCodigo)),
  };

  const statements = [
    db
      .prepare(
        `INSERT INTO matriculas (codigo_verificacion, estudiante_id, periodo_id, estado, total_creditos,
                                 idempotency_key, selection_fingerprint, politica_version, created_at, constancia_json)
         SELECT ?, ?, ?, 'CONFIRMADA', ?, ?, ?, ?, ?, ?
         WHERE EXISTS (
           SELECT 1 FROM periodos_academicos pa
           JOIN ventanas_matricula v ON v.periodo_id = pa.id
           JOIN perfil_academico_periodo pp ON pp.periodo_id = pa.id AND pp.estudiante_id = ?
           JOIN estudiantes e ON e.id = pp.estudiante_id AND e.afiliacion_confirmada = 1
           WHERE pa.id = ? AND pa.estado = 'ACTIVO' AND v.habilitada_oti = 1
             AND v.condicion_academica = ? AND v.cohorte = ?
             AND julianday(COALESCE(?, 'now')) >= julianday(v.inicio_iso)
             AND julianday(COALESCE(?, 'now')) < julianday(v.cierre_iso)
             AND pp.plan_id = ? AND pp.serie = ? AND pp.ciclo = ? AND pp.condicion_academica = v.condicion_academica
             AND pp.invicto_acreditado = ?
             AND (
               (? = 1 AND EXISTS (SELECT 1 FROM pagos p WHERE p.estudiante_id = e.id
                 AND p.periodo_id = pa.id AND p.estado = 'APROBADO' AND p.monto = ?))
               OR (? = 0 AND EXISTS (SELECT 1 FROM ordenes_pago o WHERE o.estudiante_id = e.id
                 AND o.periodo_id = pa.id AND o.monto = ? AND o.ambiente = 'IZIPAY_SANDBOX' AND o.estado = 'APROBADO' AND o.firma_verificada = 1))
             )
         )`,
      )
      .bind(
        codigoVerificacion,
        params.estudianteId,
        period.id,
        validation.totalCredits,
        params.idempotencyKey,
        selectionFingerprint,
        offer.politicaVersion,
        snapshot.createdAt,
        JSON.stringify(snapshot),
        params.estudianteId,
        period.id,
        profile.condicionAcademica,
        enrollmentCohort(profile, period.codigo),
        params.referenceNowIso ?? null,
        params.referenceNowIso ?? null,
        profile.planId ?? null,
        profile.serieActual,
        profile.cicloActual,
        profile.invictoAcreditado ? 1 : 0,
        params.paymentMode?.toUpperCase() === 'SIMULATOR' ? 1 : 0, amount,
        params.paymentMode?.toUpperCase() === 'SIMULATOR' ? 1 : 0, amount,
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
             ?
           )`,
        )
        .bind(params.estudianteId, period.id, params.idempotencyKey, sec.id, sec.creditos, attempt(sec.cursoId)),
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
          requestId: params.requestId,
          politicaVersion: offer.politicaVersion,
        }),
        params.clientIp,
      ),
  ];

  if (params.archiveReceipt) statements.push(prepareReceiptArchive(db, codigoVerificacion));

  try {
    await db.batch(statements);
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);

    if (rawMsg.includes('detalle_matricula.matricula_id')) {
      const current = await getStudentOffer(db, params.estudianteId);
      const payment = await getEnrollmentPaymentStatus(db, params.estudianteId, period.id, params.paymentMode);
      const code = current?.reasonCode ?? (payment === 'PENDIENTE' ? 'PAGO_PENDIENTE' :
        payment === 'RECHAZADO' ? 'PAGO_NO_APROBADO' : 'DATOS_ACTUALIZADOS');
      return {
        ok: false,
        status: code.startsWith('PAGO_') || code === 'PERFIL_INCOMPLETO' ? 422 : 409,
        code,
        message: current?.turnReason ?? 'Los datos de matrícula cambiaron durante la confirmación. Revisa tu selección y el estado del pago.',
      };
    }

    if (rawMsg.includes('matriculas.estudiante_id')) {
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
        const receipt = await getEnrollmentReceiptByStudent(db, params.estudianteId, period.id);
        if (receipt) {
          return { ok: true, status: 200, idempotentReplay: true, receipt };
        }
      }
    }

    if (rawMsg.includes('matriculas.estudiante_id')) {
      await recordAudit(db, {
        usuarioId: params.usuarioId,
        accion: 'CONFIRMAR_MATRICULA',
        entidad: 'matriculas',
        entidadId: profile.codigoEstudiante,
        resultado: 'RECHAZO',
        detalle: { code: 'MATRICULA_DUPLICADA', requestId: params.requestId, rawMsg },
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
      rawMsg.includes('detalle_matricula.seccion_id') ||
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
          requestId: params.requestId,
          motivo: 'Concurrencia en última vacante o sección inactiva',
          rawMsg,
        },
        ipOrigen: params.clientIp,
      });

      const depleted = await db.prepare(
        `SELECT id AS seccionId, curso_id AS cursoId FROM secciones
         WHERE id IN (SELECT value FROM json_each(?))
           AND (activa = 0 OR vacantes_ocupadas >= capacidad_maxima)`,
      ).bind(JSON.stringify(normalizedSeccionIds)).all<{ seccionId: number; cursoId: number }>();
      return {
        ok: false,
        status: 409,
        code: 'VACANTES_AGOTADAS',
        message:
          'Una o más secciones se quedaron sin vacantes durante la confirmación. Ningún cupo fue descontado.',
        details: { legacyCode: 'SECCION_SIN_VACANTES', issues: depleted.results },
      };
    }

    const correlationId = params.requestId ?? crypto.randomUUID();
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
  const receipt = await getEnrollmentReceiptByStudent(db, params.estudianteId, period.id);
  if (!receipt) {
    throw new Error('La matrícula se confirmó pero no se pudo construir la constancia.');
  }
  return { ok: true, status: 201, idempotentReplay: false, receipt };
}

export async function getEnrollmentReceiptByStudent(
  db: D1Database,
  estudianteId: number,
  periodoId?: number,
): Promise<EnrollmentReceipt | null> {
  const requestedPeriodId = periodoId ?? (await getCurrentOrLatestPeriod(db))?.id;
  if (!requestedPeriodId) return null;
  const header = await db
    .prepare(
      `SELECT m.id AS matricula_id, m.codigo_verificacion, m.estado, m.total_creditos, m.created_at,
              pa.codigo AS periodo_codigo, pa.nombre AS periodo_nombre, m.constancia_json,
              e.codigo_estudiante, u.nombre_completo, e.dni,
              COALESCE(f.nombre, 'Sin facultad registrada') AS facultad,
              COALESCE(esc.nombre, 'Sin escuela registrada') AS escuela,
              COALESCE(p.nombre, 'Sin programa registrado') AS programa,
              COALESCE(pe.codigo, 'SIN_PLAN') AS plan_codigo,
              e.condicion_academica
       FROM matriculas m
       JOIN periodos_academicos pa ON pa.id = m.periodo_id
       JOIN estudiantes e ON e.id = m.estudiante_id
       JOIN usuarios u ON u.id = e.usuario_id
       LEFT JOIN programas p ON p.id = e.programa_id
       LEFT JOIN escuelas esc ON esc.id = p.escuela_id
       LEFT JOIN facultades f ON f.id = esc.facultad_id
       LEFT JOIN planes_estudio pe ON pe.id = e.plan_id
       WHERE m.estudiante_id = ? AND m.periodo_id = ? AND m.estado = 'CONFIRMADA'
       LIMIT 1`,
    )
    .bind(estudianteId, requestedPeriodId)
    .first<{
      matricula_id: number;
      codigo_verificacion: string;
      estado: 'CONFIRMADA' | 'ANULADA';
      total_creditos: number;
      created_at: string;
      constancia_json: string | null;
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
  if (header.constancia_json) {
    return { ...JSON.parse(header.constancia_json) as Omit<EnrollmentReceipt, 'matriculaId'>, matriculaId: header.matricula_id };
  }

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
  const period = await getCurrentOrLatestPeriod(db);
  if (!period) return null;
  const profile = await getStudentProfileById(db, estudianteId, period.id);
  if (!profile) return null;
  const window = await evaluateEnrollmentWindow(db, estudianteId, referenceNowIso, { period, profile });
  if (!window?.puedeConfirmar) return window;
  if (!profile.perfilCompleto) {
    return {
      ...window,
      puedeConfirmar: false,
      reasonCode: 'PERFIL_INCOMPLETO',
      reasonMessage: profile.perfilIncidencias.join(' '),
    };
  }
  const { blocks } = await getPublishedSeries(db, period, profile);
  return profile.serieActual !== null && blocks.has(profile.serieActual) ? window : {
    ...window,
    puedeConfirmar: false,
    reasonCode: 'BLOQUE_NO_PUBLICADO',
    reasonMessage: 'El bloque de tu serie o cohorte aún no ha sido publicado por OTI.',
  };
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
  const offer = await getStudentOffer(db, estudianteId);
  const period = offer?.periodo;
  const row = period && await db.prepare(
    `SELECT seccion_ids_json, version, updated_at FROM borradores_matricula
     WHERE estudiante_id = ? AND periodo_id = ?`,
  ).bind(estudianteId, period.id)
    .first<{ seccion_ids_json: string; version: number; updated_at: string }>();
  const stored: unknown = row ? JSON.parse(row.seccion_ids_json) : [];
  const seccionIds = Array.isArray(stored)
    ? stored.filter((id): id is number => Number.isSafeInteger(id) && id > 0)
    : [];
  const available = new Set((offer?.sections ?? [])
    .filter((section) => section.vacantesDisponibles > 0 &&
      section.cumplePrerrequisitos && !offer?.profile.aprobadosCursoIds.includes(section.cursoId))
    .map((section) => section.id));

  return {
    exists: Boolean(row),
    periodoCodigo: period?.codigo ?? null,
    seccionIds,
    validSeccionIds: seccionIds.filter((id) => available.has(id)),
    unavailableSeccionIds: seccionIds.filter((id) => !available.has(id)),
    version: row?.version ?? 0,
    updatedAt: row?.updated_at ?? null,
  };
}

export async function saveEnrollmentDraft(
  db: D1Database,
  params: { estudianteId: number; seccionIds: number[]; expectedVersion?: number },
): Promise<
  | { ok: true; seccionIds: number[]; version: number; updatedAt: string }
  | { ok: false; status: number; code: string; message: string; currentVersion?: number }
> {
  const offer = await getStudentOffer(db, params.estudianteId);
  const period = offer?.periodo;
  if (!period || offer.reasonCode) {
    return {
      ok: false,
      status: offer?.reasonCode === 'PERFIL_INCOMPLETO' ? 422 : 409,
      code: offer?.reasonCode ?? 'PERIODO_INACTIVO',
      message: offer?.turnReason ?? 'No existe un periodo activo de matrícula.',
    };
  }
  const sectionIds = [...new Set(params.seccionIds)].sort((a, b) => a - b);
  const offeredIds = new Set(offer.sections.map((section) => section.id));
  if (sectionIds.some((id) => !offeredIds.has(id))) {
    return { ok: false, status: 409, code: 'SECCION_INVALIDA', message: 'El borrador incluye secciones que ya no están en tu oferta.' };
  }

  const expected = params.expectedVersion ?? null;
  const updated = await db.prepare(
    `INSERT INTO borradores_matricula (estudiante_id, periodo_id, seccion_ids_json, version)
     SELECT ?, ?, ?, 1
     WHERE ? IS NULL OR ? = 0 OR EXISTS (
       SELECT 1 FROM borradores_matricula WHERE estudiante_id = ? AND periodo_id = ?
     )
     ON CONFLICT(estudiante_id, periodo_id)
       DO UPDATE SET seccion_ids_json = excluded.seccion_ids_json,
                     version = borradores_matricula.version + 1, updated_at = datetime('now')
       WHERE ? IS NULL OR borradores_matricula.version = ?
     RETURNING version, updated_at`,
  ).bind(params.estudianteId, period.id, JSON.stringify(sectionIds), expected, expected,
    params.estudianteId, period.id, expected, expected).first<{ version: number; updated_at: string }>();
  if (!updated) {
    const version = await db.prepare('SELECT version FROM borradores_matricula WHERE estudiante_id = ? AND periodo_id = ?')
      .bind(params.estudianteId, period.id).first<number>('version');
    return {
      ok: false, status: 409, code: 'VERSION_OBSOLETA', currentVersion: version ?? 0,
      message: 'El borrador de esta sesión cambió. Recarga la versión más reciente.',
    };
  }
  return { ok: true, seccionIds: sectionIds, version: updated.version, updatedAt: updated.updated_at };
}

/**
 * CU-13: Revisar secciones alternativas compatibles del mismo curso cuando una seccion se agota
 */
export async function getCompatibleAlternativeSections(
  db: D1Database,
  params: { estudianteId: number; cursoId: number; selectedSeccionIds: number[] },
): Promise<{ cursoId: number; alternatives: OfferingSection[] }> {
  const offer = await getStudentOffer(db, params.estudianteId);
  if (!offer || offer.reasonCode) return { cursoId: params.cursoId, alternatives: [] };

  // Mantener las secciones de los otros cursos al evaluar una alternativa.
  const selectedSet = new Set(params.selectedSeccionIds);
  const otherSelected = offer.sections.filter(
    (s) => selectedSet.has(s.id) && s.cursoId !== params.cursoId,
  );

  const candidates = offer.sections.filter(
    (s) =>
      s.cursoId === params.cursoId &&
      s.cumplePrerrequisitos &&
      !offer.profile.aprobadosCursoIds.includes(s.cursoId) &&
      s.vacantesDisponibles > 0 &&
      !selectedSet.has(s.id),
  );

  const alternatives = candidates.filter((cand) => {
    const selection = [...otherSelected, cand];
    return !electiveLimitExceeded(selection, offer.profile.maxElectivosPorPeriodo) &&
      detectDuplicateCourses(selection).length === 0;
  });

  return { cursoId: params.cursoId, alternatives };
}
