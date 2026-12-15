import { enrollmentFees, totalFees } from './modules/payments/enrollment-fees.ts';
import { simulatorCheckout } from './modules/payments/simulator-checkout.ts';
import type { Env } from './db/d1-types.ts';
import { errorResponse, jsonResponse, readJsonBody, WebRouter } from './lib/router.ts';
import {
  createCourseAdmin,
  confirmCourseCycle,
  createPeriodAdmin,
  createPolicyAdmin,
  createSectionAdmin,
  expandSectionCapacityAdmin,
  getAdminOverview,
  getAuditLogsPaginated,
  listOfferBlocksAdmin,
  listPeriodsAdmin,
  listPoliciesAdmin,
  listWindowsAdmin,
  setWindowEnabledAdmin,
  prepareOfferBlockAdmin,
  publishOfferBlocksAdmin,
  updatePaymentAdmin,
  updatePeriodStatusAdmin,
  updateSectionCapacityAdmin,
  upsertWindowAdmin,
} from './modules/admin/admin.service.ts';
import {
  getSchoolPrefixCatalog,
  getStudentProfileById,
  getUserSessionById,
  isTokenRevoked,
  loginWithCredentials,
  revokeSessionToken,
  validateStudentCodeAgainstCatalog,
} from './modules/auth/auth.service.ts';
import type { JwtPayload } from './modules/auth/crypto.ts';
import { verifyJwt } from './modules/auth/crypto.ts';
import {
  publicCacheControl,
  publicCacheUrl,
  publicOfferingPlan,
  PUBLIC_CACHE_TTL_MS,
  SelectiveCacheService,
} from './modules/cache/cache.service.ts';
import {
  getActivePeriod,
  getCurrentOrLatestPeriod,
  getInstitutionalStructure,
  getOfferingsCatalog,
  getPortalPublicInfo,
} from './modules/catalog/offerings.service.ts';
import {
  confirmStudentEnrollment,
  getCompatibleAlternativeSections,
  getStudentOffer,
  getStudentCreditPolicy,
  getEnrollmentDraft,
  getEnrollmentReceiptByStudent,
  getEnrollmentStatusByStudent,
  getStudentTurnInfo,
  saveEnrollmentDraft,
  validateStudentSelection,
} from './modules/enrollment/enrollment.service.ts';
import { dispatchReceiptArchive } from './modules/receipts/receipt-archive.service.ts';
import { enrollmentPdf } from './modules/receipts/enrollment-pdf.ts';
import {
  getIzipayCheckoutConfig,
  hasPendingIzipayCheckout,
  startIzipayCheckout,
} from './modules/payments/izipay-checkout.service.ts';
import {
  createPaymentOrder,
  getEnrollmentPaymentStatus,
  getPaymentForStudent,
  getPaymentOrderByIdOrNumber,
  processIzipayResult,
  reconcilePaymentOrderAdmin,
  SimulatorPaymentAdapter,
} from './modules/payments/payments.service.ts';
import {
  hasPendingCreditRequirement,
  validateConfirmEnrollmentInput,
  validateCreateCourseInput,
  validateCreateSectionInput,
  validateLoginInput,
  validateSelectionInput,
  validateSimulatePaymentInput,
  validateUpdateCapacityInput,
} from './shared.ts';

export function createApiApp(sharedCache = new SelectiveCacheService()) {

  function extractTokenFromRequest(request: Request): string | null {
    const authHeader = request.headers.get('Authorization');
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const t = authHeader.slice(7).trim();
      if (t) return t;
    }
    const cookieHeader = request.headers.get('Cookie');
    if (cookieHeader) {
      for (const part of cookieHeader.split(';')) {
        const [k, ...rest] = part.trim().split('=');
        if (k === 'unsch_session') {
          const val = rest.join('=').trim();
          if (val) return decodeURIComponent(val);
        }
      }
    }
    return null;
  }

  async function authenticate(request: Request, env: Env): Promise<JwtPayload | null> {
    const token = extractTokenFromRequest(request);
    if (!token) return null;
    const secret = env.JWT_SECRET;
    if (!secret) return null;
    const claims = await verifyJwt(token, secret);
    if (!claims) return null;
    const revoked = await isTokenRevoked(env.DB, claims.jti);
    if (revoked) return null;
    const user = await getUserSessionById(env.DB, claims.sub);
    if (!user) return null;
    return { ...claims, rol: user.rol, estudianteId: user.estudianteId };
  }

  function buildSessionCookie(request: Request, token: string, maxAgeSeconds: number): string {
    const isHttps =
      new URL(request.url).protocol === 'https:' ||
      request.headers.get('X-Forwarded-Proto') === 'https';
    const secureFlag = isHttps ? '; Secure' : '';
    return `unsch_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secureFlag}`;
  }

  function createAppForEnv(env: Env, defer?: (work: Promise<unknown>) => void) {
    const appRouter = new WebRouter();
    const paymentForDisplay = async (estudianteId: number, periodoId?: number) => {
      const payment = await getPaymentForStudent(env.DB, estudianteId, periodoId);
      payment.simulacionDisponible = env.IZIPAY_MODE?.toUpperCase() === 'SIMULATOR';
      if (!payment.simulacionDisponible) {
        payment.estado = await getEnrollmentPaymentStatus(env.DB, estudianteId, payment.periodoId, env.IZIPAY_MODE);
        if (payment.estado === 'APROBADO') {
          const paid = await env.DB.prepare(`SELECT monto FROM ordenes_pago WHERE estudiante_id = ? AND periodo_id = ?
            AND ambiente = 'IZIPAY_SANDBOX' AND estado = 'APROBADO' AND firma_verificada = 1 ORDER BY id DESC LIMIT 1`)
            .bind(estudianteId, payment.periodoId).first<number>('monto');
          if (paid !== null) payment.monto = paid;
        } else if (payment.tarifas) payment.monto = totalFees(payment.tarifas);
        payment.pasarela = 'IZIPAY_SANDBOX';
        payment.izipayDisponible = Boolean(getIzipayCheckoutConfig(env));
        if (payment.izipayDisponible && payment.estado !== 'APROBADO') {
          payment.checkoutEnProceso = await hasPendingIzipayCheckout(env, estudianteId, payment.periodoId);
        }
      }
      return payment;
    };

    appRouter.get('/api/health', async () => {
      const period = await getCurrentOrLatestPeriod(env.DB);
      return jsonResponse({
        ok: true,
        service: 'matricula-unsch-api',
        periodoActivo: period?.codigo ?? null,
        estado: period?.estado ?? 'SIN_PERIODO',
        timestamp: new Date().toISOString(),
      });
    });

    const publicData = async (request: Request, load: () => Promise<unknown>) => {
      const url = publicCacheUrl(request);
      if (!url) return jsonResponse({ ok: true, data: await load() }, 200, { 'X-Cache-Status': 'BYPASS' });

      const key = url.pathname + url.search;
      const cached = sharedCache.get(key);
      const revision = sharedCache.revision;
      const createdAt = cached.hit ? cached.createdAt : Date.now();
      const expiresAt = cached.hit ? cached.expiresAt : createdAt + PUBLIC_CACHE_TTL_MS;
      const data = cached.hit ? cached.data : await load();
      if (revision !== sharedCache.revision || Date.now() >= expiresAt) {
        return jsonResponse({ ok: true, data }, 200, { 'X-Cache-Status': 'BYPASS' });
      }
      if (!cached.hit) sharedCache.set(key, data, createdAt);
      return jsonResponse({ ok: true, data }, 200, {
        'Cache-Control': publicCacheControl(expiresAt),
        'X-Cache-Status': cached.hit ? 'HIT' : 'MISS',
        'X-Cache-Layer': cached.hit ? 'MEMORY' : 'ORIGIN',
        'X-Unsch-Cache-At': String(createdAt),
      });
    };

    appRouter.get('/api/public/portal', ({ request }) =>
      publicData(request, () => getPortalPublicInfo(env.DB)));

    const handlePublicStructure = ({ request }: { request: Request }) =>
      publicData(request, () => getInstitutionalStructure(env.DB));
    appRouter.get('/api/catalog/estructura', handlePublicStructure);
    appRouter.get('/api/public/structure', handlePublicStructure);

    appRouter.get('/api/public/school-codes', ({ request }) =>
      publicData(request, () => getSchoolPrefixCatalog(env.DB)));

    appRouter.get('/api/academic/student-code/validate', async ({ request }) => {
      const claims = await authenticate(request, env);
      if (!claims) {
        return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida.');
      }
      const url = new URL(request.url);
      const code = url.searchParams.get('code') ?? '';
      const programaIdParam = url.searchParams.get('programaId');
      const confirmedProgramId =
        programaIdParam && Number.isInteger(Number(programaIdParam)) && Number(programaIdParam) > 0
          ? Number(programaIdParam)
          : null;
      const result = await validateStudentCodeAgainstCatalog(env.DB, {
        code,
        confirmedProgramId,
      });
      if (!result.ok) {
        const status = result.code === 'CODIGO_DUPLICADO' ? 409 : 422;
        return jsonResponse(
          {
            ok: false,
            error: { code: result.code, message: result.message },
            parsed: 'parsed' in result ? result.parsed : undefined,
            duplicado: 'duplicado' in result ? result.duplicado : undefined,
          },
          status,
        );
      }
      return jsonResponse({ ok: true, data: result });
    });

    const handlePublicOfferings = ({ request }: { request: Request }) =>
      publicData(request, async () => {
        const period = await getCurrentOrLatestPeriod(env.DB);
        if (period?.estado !== 'ACTIVO') return { periodo: period, courses: [], sections: [] };
        const catalog = await getOfferingsCatalog(env.DB, {
          periodoId: period.id,
          planId: publicOfferingPlan(new URL(request.url)),
        });
        return {
          ...catalog,
          courses: catalog.courses.map((course) => ({
            ...course,
            secciones: course.secciones.filter((section) => section.activa),
          })),
          sections: catalog.sections.filter((section) => section.activa),
        };
      });

    appRouter.get('/api/catalog/public-offerings', handlePublicOfferings);
    appRouter.get('/api/public/schedules', handlePublicOfferings);

    appRouter.post('/api/auth/login', async ({ request, clientIp }) => {
      const raw = await readJsonBody(request);
      const parsed = validateLoginInput(raw);
      if (!parsed.ok) {
        return errorResponse(400, 'VALIDACION_LOGIN', parsed.error);
      }

      const secret = env.JWT_SECRET;
      if (!secret) return errorResponse(503, 'SESION_NO_CONFIGURADA', 'El servicio de identidad requiere configuración.');
      const result = await loginWithCredentials(env.DB, secret, {
        identifier: parsed.data.identifier,
        password: parsed.data.password,
        clientIp,
      });

      if (!result.ok) {
        return errorResponse(result.status, result.code, result.message);
      }

      if (result.profile) {
        const period = await getCurrentOrLatestPeriod(env.DB);
        if (period) {
          result.profile.creditosMaximos = (await getStudentCreditPolicy(env.DB, period.id, result.profile)).maxCredits;
        }
      }
      return jsonResponse(
        {
          ok: true,
          token: result.token,
          user: result.user,
          profile: result.profile,
        },
        200,
        {
          'Set-Cookie': buildSessionCookie(request, result.token, 28800),
        },
      );
    });

    appRouter.get('/api/auth/me', async ({ request }) => {
      const claims = await authenticate(request, env);
      if (!claims) {
        return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida o expirada.');
      }
      const user = await getUserSessionById(env.DB, claims.sub);
      if (!user) {
        return errorResponse(401, 'NO_AUTORIZADO', 'Usuario no válido.');
      }

      const profile =
        user.estudianteId !== null ? await getStudentProfileById(env.DB, user.estudianteId) : null;
      const period = profile ? await getCurrentOrLatestPeriod(env.DB) : null;
      if (profile && period) {
        profile.creditosMaximos = (await getStudentCreditPolicy(env.DB, period.id, profile)).maxCredits;
      }
      const payment =
        user.estudianteId !== null && period
          ? await paymentForDisplay(user.estudianteId, period.id)
          : null;
      const receipt =
        user.estudianteId !== null
          ? await getEnrollmentReceiptByStudent(env.DB, user.estudianteId)
          : null;
      const turn =
        user.estudianteId !== null ? await getStudentTurnInfo(env.DB, user.estudianteId) : null;

      return jsonResponse({ ok: true, user, profile, payment, receipt, turn });
    });

    appRouter.post('/api/auth/logout', async ({ request, clientIp }) => {
      const claims = await authenticate(request, env);
      if (!claims) {
        return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida o expirada.');
      }
      await revokeSessionToken(env.DB, {
        jti: claims.jti,
        usuarioId: claims.sub,
        expiresAt: claims.exp,
        clientIp,
      });
      return jsonResponse(
        { ok: true, revoked: true },
        200,
        {
          'Set-Cookie': buildSessionCookie(request, '', 0),
        },
      );
    });

    appRouter.get('/api/academic/my-turn', async ({ request }) => {
      const claims = await authenticate(request, env);
      if (!claims) return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida.');
      if (claims.rol !== 'ESTUDIANTE' || claims.estudianteId === null) {
        return errorResponse(403, 'PROHIBIDO', 'Acceso reservado a estudiantes.');
      }
      const turn = await getStudentTurnInfo(env.DB, claims.estudianteId);
      if (!turn) {
        return errorResponse(404, 'ESTUDIANTE_NO_ENCONTRADO', 'Perfil no encontrado.');
      }
      return jsonResponse({ ok: true, turn });
    });

    appRouter.get('/api/offerings/alternatives', async ({ request }) => {
      const claims = await authenticate(request, env);
      if (!claims) return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida.');
      if (claims.rol !== 'ESTUDIANTE' || claims.estudianteId === null) {
        return errorResponse(403, 'PROHIBIDO', 'Acceso reservado a estudiantes.');
      }
      const url = new URL(request.url);
      const cursoId = Number(url.searchParams.get('cursoId'));
      if (!Number.isInteger(cursoId) || cursoId <= 0) {
        return errorResponse(400, 'CURSO_INVALIDO', 'Parámetro cursoId válido es requerido.');
      }
      const rawSelected = url.searchParams.get('selectedSeccionIds') ?? '';
      const selectedSeccionIds = rawSelected
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n > 0);

      const data = await getCompatibleAlternativeSections(env.DB, {
        estudianteId: claims.estudianteId,
        cursoId,
        selectedSeccionIds,
      });
      return jsonResponse({ ok: true, data });
    });

    const handleStudentOffer = async (request: Request, eligibleOnly: boolean) => {
      const claims = await authenticate(request, env);
      if (!claims) return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida.');
      if (claims.estudianteId === null) {
        if (eligibleOnly) return errorResponse(403, 'PROHIBIDO', 'Acceso reservado a estudiantes.');
        return jsonResponse({ ok: true, data: await getOfferingsCatalog(env.DB) });
      }

      const offer = await getStudentOffer(env.DB, claims.estudianteId);
      if (!offer) return errorResponse(404, 'ESTUDIANTE_NO_ENCONTRADO', 'Perfil no encontrado.');
      const { profile, sections, courses, reasonCode, ...data } = offer;
      const approved = new Set(profile.aprobadosCursoIds);
      return jsonResponse({
        ok: true,
        data: {
          ...data,
          condicionAcademica: profile.condicionAcademica,
          creditosMinimos: profile.creditosMinimos,
          creditosAprobados: profile.creditosAprobados,
          maxElectivosPorPeriodo: profile.maxElectivosPorPeriodo,
          profileIncomplete: !profile.perfilCompleto,
          perfilIncidencias: profile.perfilIncidencias,
          turnBlocked: reasonCode !== null,
          ...(eligibleOnly
            ? {
                sections: sections.filter((section) => !approved.has(section.cursoId) && section.cumplePrerrequisitos),
                ineligibleSections: sections
                  .filter((section) => approved.has(section.cursoId) || !section.cumplePrerrequisitos)
                  .map((section) => {
                    if (approved.has(section.cursoId)) {
                      return { ...section, motivoBloqueo: 'Curso ya aprobado en Kardex.' };
                    }
                    const reasons: string[] = [];
                    const pending = section.requisitos.filter((req) => req.cumplido === false).map((req) => req.codigo);
                    if (pending.length) reasons.push(`Prerrequisito(s) pendiente(s): ${pending.join(', ')}.`);
                    const credits = section.requisitoCreditos;
                    if (credits && hasPendingCreditRequirement(credits)) {
                      reasons.push(`Requiere ${credits.minimo} créditos aprobados. Tienes ${credits.aprobados}.`);
                    }
                    return { ...section, motivoBloqueo: reasons.join(' ') };
                  }),
              }
            : { sections, courses }),
        },
      });
    };

    appRouter.get('/api/academic/eligible-courses', ({ request }) => handleStudentOffer(request, true));
    appRouter.get('/api/offerings', ({ request }) => handleStudentOffer(request, false));

    appRouter.get('/api/payments/my-status', async ({ request }) => {
      const claims = await authenticate(request, env);
      if (!claims) return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida.');
      if (claims.rol !== 'ESTUDIANTE' || claims.estudianteId === null) {
        return errorResponse(403, 'PROHIBIDO', 'Acceso reservado a estudiantes.');
      }
      const payment = await paymentForDisplay(claims.estudianteId);
      return jsonResponse({ ok: true, payment });
    });

    appRouter.post('/api/payments/simulator/checkout', async ({ request }) => {
      const claims = await authenticate(request, env);
      if (!claims) return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida.');
      if (claims.rol !== 'ESTUDIANTE' || claims.estudianteId === null) return errorResponse(403, 'PROHIBIDO', 'Acceso de estudiantes.');
      if (env.IZIPAY_MODE !== 'SIMULATOR') return errorResponse(403, 'SIMULADOR_DESHABILITADO', 'El simulador está deshabilitado.');
      const body = await readJsonBody(request);
      if (!body || typeof body !== 'object' || Array.isArray(body)) return errorResponse(400, 'DATOS_INVALIDOS', 'Datos inválidos.');
      const result = await simulatorCheckout(env.DB, claims.estudianteId, claims.sub, body as Record<string, unknown>);
      if (!result.ok) return errorResponse(result.status, 'CHECKOUT_SIMULADO', result.message);
      return jsonResponse(result);
    });

    appRouter.post('/api/payments/simulate', async ({ request, clientIp }) => {
      const claims = await authenticate(request, env);
      if (!claims) return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida.');
      if (claims.rol !== 'ESTUDIANTE' || claims.estudianteId === null) {
        return errorResponse(403, 'PROHIBIDO', 'Acceso reservado a estudiantes.');
      }

      if (env.IZIPAY_MODE?.toUpperCase() !== 'SIMULATOR') {
        return errorResponse(403, 'SIMULADOR_DESHABILITADO', 'El simulador de pagos no está habilitado.');
      }
      const raw = await readJsonBody(request);
      const parsed = validateSimulatePaymentInput(raw);
      if (!parsed.ok) {
        return errorResponse(400, 'VALIDACION_PAGO', parsed.error);
      }

      const period = await getActivePeriod(env.DB);
      const adapter = new SimulatorPaymentAdapter();
      const payment = await adapter.setPaymentStatus(env.DB, {
        estudianteId: claims.estudianteId,
        usuarioId: claims.sub,
        periodoId: period.id,
        estado: parsed.data.estado,
        pasarela: parsed.data.pasarela,
        clientIp,
      });

      return jsonResponse({ ok: true, payment });
    });

    appRouter.post('/api/payments/orders', async ({ request, clientIp }) => {
      const claims = await authenticate(request, env);
      if (!claims) return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida.');
      if (claims.rol !== 'ESTUDIANTE' || claims.estudianteId === null) {
        return errorResponse(403, 'PROHIBIDO', 'Acceso reservado a estudiantes.');
      }
      const created = await createPaymentOrder(env.DB, {
        estudianteId: claims.estudianteId,
        usuarioId: claims.sub,
        mode: env.IZIPAY_MODE,
        merchantCode: env.IZIPAY_MERCHANT_CODE,
        publicKey: env.IZIPAY_PUBLIC_KEY,
        clientIp,
      });
      return jsonResponse({ ok: true, order: created.order, checkout: created.checkout }, 201);
    });

    appRouter.post('/api/payments/izipay/checkout', async ({ request, clientIp }) => {
      const claims = await authenticate(request, env);
      if (!claims) return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida.');
      if (claims.rol !== 'ESTUDIANTE' || claims.estudianteId === null) {
        return errorResponse(403, 'PROHIBIDO', 'Acceso reservado a estudiantes.');
      }
      const body = await readJsonBody(request) as { montoEsperado?: number } | null;
      const result = await startIzipayCheckout(env, {
        montoEsperado: body?.montoEsperado,
        estudianteId: claims.estudianteId,
        usuarioId: claims.sub,
        clientIp,
        requestUrl: request.url,
      });
      if (!result.ok) return errorResponse(result.status, result.code, result.message);
      return jsonResponse({ ok: true, checkout: result.checkout }, 201);
    });

    appRouter.post('/api/payments/izipay/result', async ({ request, clientIp }) => {
      const simulator = env.IZIPAY_MODE?.toUpperCase() === 'SIMULATOR';
      const hashKey = env.IZIPAY_HASH_KEY?.trim();
      if (!hashKey) {
        return errorResponse(503, 'PAGO_NO_CONFIGURADO', 'Falta configurar la verificación de pagos.');
      }
      const raw = (await readJsonBody(request)) as Record<string, unknown> | null;
      if (!raw || typeof raw !== 'object') {
        return errorResponse(400, 'VALIDACION_PAGO', 'Cuerpo JSON inválido.');
      }
      const envelope = raw.body && typeof raw.body === 'object' ? raw.body as Record<string, unknown> : raw;
      const signedPayload = typeof envelope.payloadHttp === 'string' ? envelope.payloadHttp : undefined;
      const signature = typeof envelope.signature === 'string' ? envelope.signature.trim() : '';
      let fields = raw;
      if (signedPayload) {
        try {
          const payload = JSON.parse(signedPayload);
          const result = payload?.response;
          const entry = Array.isArray(result?.order) && result.order.length === 1 ? result.order[0] : result;
          fields = {
            transactionId: payload?.transactionId,
            orderNumber: entry?.orderNumber,
            merchantCode: result?.merchant?.merchantCode ?? result?.merchantCode,
            amount: entry?.amount,
            currency: entry?.currency ?? result?.currency,
            status: payload?.code,
          };
        } catch {
          return errorResponse(400, 'VALIDACION_IZIPAY', 'El contenido firmado debe ser JSON válido.');
        }
      } else if (!simulator) {
        return errorResponse(400, 'VALIDACION_IZIPAY', 'Se requiere la notificación firmada de Izipay.');
      }
      const orderNumber = typeof fields.orderNumber === 'string' ? fields.orderNumber.trim() : '';
      const transactionId = typeof fields.transactionId === 'string' ? fields.transactionId.trim() : '';
      const merchantCode = typeof fields.merchantCode === 'string' ? fields.merchantCode.trim() : '';
      const amount = Number(fields.amount);
      const currency = typeof fields.currency === 'string' ? fields.currency.trim() : '';
      const status = typeof fields.status === 'string' ? fields.status.trim() : '';

      if (!orderNumber || !transactionId || !merchantCode || !Number.isFinite(amount) || !currency || !status || !signature) {
        return errorResponse(
          400,
          'VALIDACION_IZIPAY',
          'Faltan campos obligatorios (orderNumber, transactionId, merchantCode, amount, currency, status, signature).',
        );
      }

      const result = await processIzipayResult(env.DB, {
        orderNumber,
        transactionId,
        merchantCode,
        amount,
        currency,
        status,
        signature,
        signedPayload,
        hashKey,
        mode: env.IZIPAY_MODE,
        expectedMerchantCode: env.IZIPAY_MERCHANT_CODE?.trim(),
        requireIssuedCheckout: Boolean(getIzipayCheckoutConfig(env)),
        clientIp,
      });
      if (!result.ok) {
        return errorResponse(result.status, result.code, result.message);
      }
      return jsonResponse({
        ok: true,
        duplicate: result.duplicate,
        indeterminate: result.indeterminate,
        order: result.order,
        payment: result.payment,
      });
    });

    appRouter.get('/api/payments/orders/:id', async ({ request, params }) => {
      const claims = await authenticate(request, env);
      if (!claims) {
        return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida.');
      }
      const order = await getPaymentOrderByIdOrNumber(env.DB, params.id ?? '');
      if (!order) {
        return errorResponse(404, 'ORDEN_NO_ENCONTRADA', 'Orden de pago no encontrada.');
      }
      if (claims.rol !== 'ADMIN' && order.estudianteId !== claims.estudianteId) {
        return errorResponse(403, 'PROHIBIDO', 'No tienes permiso para consultar esta orden de pago.');
      }
      return jsonResponse({ ok: true, order });
    });

    appRouter.post('/api/enrollments/validate', async ({ request }) => {
      const claims = await authenticate(request, env);
      if (!claims) return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida.');
      if (claims.rol !== 'ESTUDIANTE' || claims.estudianteId === null) {
        return errorResponse(403, 'PROHIBIDO', 'Acceso reservado a estudiantes.');
      }

      const raw = await readJsonBody(request);
      const parsed = validateSelectionInput(raw);
      if (!parsed.ok) {
        return errorResponse(400, 'VALIDACION_SELECCION', parsed.error);
      }

      const result = await validateStudentSelection(env.DB, {
        estudianteId: claims.estudianteId,
        seccionIds: parsed.data.seccionIds,
        paymentMode: env.IZIPAY_MODE,
      });
      if (!result.ok) {
        return errorResponse(result.status, result.code, result.message, result.details);
      }

      return jsonResponse({ ok: true, validation: result.validation });
    });

    appRouter.post('/api/enrollments/confirm', async ({ request, clientIp, requestId }) => {
      const claims = await authenticate(request, env);
      if (!claims) return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida.');
      if (claims.rol !== 'ESTUDIANTE' || claims.estudianteId === null) {
        return errorResponse(403, 'PROHIBIDO', 'Acceso reservado a estudiantes.');
      }

      const raw = await readJsonBody(request);
      const parsed = validateConfirmEnrollmentInput(raw, request.headers.get('Idempotency-Key'));
      if (!parsed.ok) {
        return errorResponse(400, 'VALIDACION_MATRICULA', parsed.error);
      }

      const result = await confirmStudentEnrollment(env.DB, sharedCache, {
        usuarioId: claims.sub,
        estudianteId: claims.estudianteId,
        seccionIds: parsed.data.seccionIds,
        paymentMode: env.IZIPAY_MODE,
        idempotencyKey: parsed.data.idempotencyKey,
        clientIp,
        requestId,
        archiveReceipt: Boolean(env.RECEIPT_QUEUE && env.RECEIPT_ARCHIVE),
      });

      if (!result.ok) {
        return errorResponse(result.status, result.code, result.message, result.details);
      }

      if (!result.idempotentReplay && defer && env.RECEIPT_QUEUE && env.RECEIPT_ARCHIVE) {
        defer(dispatchReceiptArchive(env, result.receipt.matriculaId));
      }

      return jsonResponse(
        {
          ok: true,
          idempotentReplay: result.idempotentReplay,
          receipt: result.receipt,
        },
        result.status,
      );
    });

    appRouter.post('/api/enrollments/proforma.pdf', async ({ request }) => {
      const claims = await authenticate(request, env);
      if (!claims) return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida.');
      if (claims.rol !== 'ESTUDIANTE' || claims.estudianteId === null) {
        return errorResponse(403, 'PROHIBIDO', 'Acceso reservado a estudiantes.');
      }
      const parsed = validateSelectionInput(await readJsonBody(request));
      if (!parsed.ok) return errorResponse(400, 'VALIDACION_SELECCION', parsed.error);
      const offer = await getStudentOffer(env.DB, claims.estudianteId);
      if (!offer?.periodo || offer.reasonCode) {
        return errorResponse(409, 'SIN_OFERTA', offer?.turnReason || 'No hay oferta disponible.');
      }
      const items = offer.sections.filter(s => parsed.data.seccionIds.includes(s.id));
      if (items.length !== parsed.data.seccionIds.length || new Set(items.map(s => s.cursoId)).size !== items.length) {
        return errorResponse(409, 'SELECCION_INVALIDA', 'Revisa las secciones de tu oferta y elige una por curso.');
      }
      if (await getEnrollmentReceiptByStudent(env.DB, claims.estudianteId, offer.periodo.id)) {
        return errorResponse(409, 'YA_MATRICULADO', 'Ya puedes descargar tu ficha de matrícula.');
      }
      const fees = await enrollmentFees(env.DB, claims.estudianteId, offer.periodo.id);
      const cargos = fees.filter(f => !f.cursoId || items.some(s => s.cursoId === f.cursoId));
      return enrollmentPdf({ estudiante: offer.profile, periodoCodigo: offer.periodo.codigo, items,
        cargos, total: totalFees(fees, items) });
    });

    appRouter.get('/api/enrollments/ficha.pdf', async ({ request }) => {
      const claims = await authenticate(request, env);
      if (!claims) return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida.');
      if (claims.rol !== 'ESTUDIANTE' || claims.estudianteId === null) {
        return errorResponse(403, 'PROHIBIDO', 'Acceso reservado a estudiantes.');
      }
      const receipt = await getEnrollmentReceiptByStudent(env.DB, claims.estudianteId);
      if (receipt?.estado !== 'CONFIRMADA') {
        return errorResponse(404, 'SIN_MATRICULA', 'Confirma tu matrícula para descargar la ficha.');
      }
      return enrollmentPdf(receipt);
    });

    appRouter.get('/api/enrollments/my-receipt', async ({ request }) => {
      const claims = await authenticate(request, env);
      if (!claims) return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida.');
      if (claims.rol !== 'ESTUDIANTE' || claims.estudianteId === null) {
        return errorResponse(403, 'PROHIBIDO', 'Acceso reservado a estudiantes.');
      }
      const receipt = await getEnrollmentReceiptByStudent(env.DB, claims.estudianteId);
      if (!receipt) {
        return errorResponse(
          404,
          'SIN_MATRICULA',
          'Aún no tienes una matrícula confirmada en el periodo vigente.',
        );
      }
      return jsonResponse({ ok: true, receipt });
    });

    appRouter.get('/api/enrollments/status', async ({ request }) => {
      const claims = await authenticate(request, env);
      if (!claims) return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida.');
      if (claims.rol !== 'ESTUDIANTE' || claims.estudianteId === null) {
        return errorResponse(403, 'PROHIBIDO', 'Acceso reservado a estudiantes.');
      }
      const status = await getEnrollmentStatusByStudent(env.DB, claims.estudianteId);
      return jsonResponse({ ok: true, status });
    });

    appRouter.get('/api/enrollments/draft', async ({ request }) => {
      const claims = await authenticate(request, env);
      if (!claims) return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida.');
      if (claims.rol !== 'ESTUDIANTE' || claims.estudianteId === null) {
        return errorResponse(403, 'PROHIBIDO', 'Acceso reservado a estudiantes.');
      }
      const draft = await getEnrollmentDraft(env.DB, claims.estudianteId);
      return jsonResponse({ ok: true, draft });
    });

    appRouter.put('/api/enrollments/draft', async ({ request }) => {
      const claims = await authenticate(request, env);
      if (!claims) return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida.');
      if (claims.rol !== 'ESTUDIANTE' || claims.estudianteId === null) {
        return errorResponse(403, 'PROHIBIDO', 'Acceso reservado a estudiantes.');
      }
      const raw = (await readJsonBody(request)) as Record<string, unknown> | null;
      if (!raw || typeof raw !== 'object' || !Array.isArray(raw.seccionIds)) {
        return errorResponse(400, 'VALIDACION_BORRADOR', 'Se requiere el arreglo seccionIds.');
      }
      const seccionIds = raw.seccionIds;
      const expectedVersion = raw.expectedVersion;
      if (seccionIds.length > 50 || seccionIds.some((id) => !Number.isSafeInteger(id) || id <= 0) ||
        (expectedVersion !== undefined && (typeof expectedVersion !== 'number' || !Number.isSafeInteger(expectedVersion) || expectedVersion < 0))) {
        return errorResponse(400, 'VALIDACION_BORRADOR', 'Las secciones y la versión del borrador deben ser números enteros válidos.');
      }
      const res = await saveEnrollmentDraft(env.DB, {
        estudianteId: claims.estudianteId,
        seccionIds,
        expectedVersion,
      });
      if (!res.ok) {
        return errorResponse(res.status, res.code, res.message, {
          currentVersion: res.currentVersion,
        });
      }
      return jsonResponse({ ok: true, draft: res });
    });

    appRouter.get('/api/admin/overview', async ({ request }) => {
      const claims = await authenticate(request, env);
      if (!claims) return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida.');
      if (claims.rol !== 'ADMIN') {
        return errorResponse(403, 'PROHIBIDO', 'Acceso exclusivo para personal Administrador OTI.');
      }
      const url = new URL(request.url);
      const parseIntParam = (name: string): number | null => {
        const raw = url.searchParams.get(name);
        if (raw === null || raw === '') return null;
        const n = Number(raw);
        return Number.isInteger(n) && n >= 0 ? n : null;
      };

      const overview = await getAdminOverview(env.DB, {
        facultadId: parseIntParam('facultadId'),
        escuelaId: parseIntParam('escuelaId'),
        planId: parseIntParam('planId'),
        serie: parseIntParam('serie'),
      });
      return jsonResponse({ ok: true, data: overview });
    });

    appRouter.post('/api/admin/courses/confirm-cycle', async ({ request, clientIp }) => {
      const claims = await authenticate(request, env);
      if (!claims) return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida.');
      if (claims.rol !== 'ADMIN') return errorResponse(403, 'PROHIBIDO', 'Acceso exclusivo para OTI.');
      const raw = (await readJsonBody(request)) as Record<string, unknown> | null;
      const { planId, cursoId, ciclo } = raw ?? {};
      const positive = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0;
      if (!positive(planId) || !positive(cursoId) || !positive(ciclo)) {
        return errorResponse(400, 'DATOS_INVALIDOS', 'Selecciona un plan, una asignatura y un ciclo válidos.');
      }
      const result = await confirmCourseCycle(env.DB, sharedCache, {
        planId, cursoId, ciclo, usuarioId: claims.sub, clientIp,
      });
      if (!result.ok) return errorResponse(result.status, result.code, result.message);
      return jsonResponse(result);
    });

    appRouter.post('/api/admin/courses', async ({ request, clientIp }) => {
      const claims = await authenticate(request, env);
      if (!claims) return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida.');
      if (claims.rol !== 'ADMIN') {
        return errorResponse(403, 'PROHIBIDO', 'Acceso exclusivo para personal Administrador OTI.');
      }

      const raw = await readJsonBody(request);
      const parsed = validateCreateCourseInput(raw);
      if (!parsed.ok) {
        return errorResponse(400, 'VALIDACION_CURSO', parsed.error);
      }

      const result = await createCourseAdmin(env.DB, sharedCache, {
        usuarioId: claims.sub,
        input: parsed.data,
        clientIp,
      });
      if (!result.ok) {
        return errorResponse(result.status, result.code, result.message);
      }

      return jsonResponse({ ok: true, cursoId: result.cursoId }, 201);
    });

    appRouter.post('/api/admin/sections', async ({ request, clientIp }) => {
      const claims = await authenticate(request, env);
      if (!claims) return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida.');
      if (claims.rol !== 'ADMIN') {
        return errorResponse(403, 'PROHIBIDO', 'Acceso exclusivo para personal Administrador OTI.');
      }

      const raw = await readJsonBody(request);
      const parsed = validateCreateSectionInput(raw);
      if (!parsed.ok) {
        return errorResponse(400, 'VALIDACION_SECCION', parsed.error);
      }

      const result = await createSectionAdmin(env.DB, sharedCache, {
        usuarioId: claims.sub,
        input: parsed.data,
        clientIp,
      });
      if (!result.ok) {
        return errorResponse(result.status, result.code, result.message);
      }

      return jsonResponse({ ok: true, seccionId: result.seccionId }, 201);
    });

    appRouter.patch('/api/admin/sections/:id/capacity', async ({ request, params, clientIp, requestId }) => {
      const claims = await authenticate(request, env);
      if (!claims) return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida.');
      if (claims.rol !== 'ADMIN') {
        return errorResponse(403, 'PROHIBIDO', 'Acceso exclusivo para personal Administrador OTI.');
      }

      const seccionId = Number(params.id);
      if (!Number.isInteger(seccionId) || seccionId <= 0) {
        return errorResponse(400, 'ID_INVALIDO', 'ID de sección inválido.');
      }

      const raw = (await readJsonBody(request)) as Record<string, unknown> | null;
      if (raw && typeof raw === 'object' && raw.incremento !== undefined) {
        const expRes = await expandSectionCapacityAdmin(env.DB, sharedCache, {
          usuarioId: claims.sub,
          seccionId,
          incremento: Number(raw.incremento),
          motivo: String(raw.motivo ?? ''),
          expectedCapacidad:
            raw.expectedCapacidad !== undefined ? Number(raw.expectedCapacidad) : undefined,
          idempotencyKey:
            typeof raw.idempotencyKey === 'string' && raw.idempotencyKey.trim()
              ? raw.idempotencyKey.trim()
              : request.headers.get('Idempotency-Key')?.trim() || undefined,
          clientIp,
          requestId,
        });
        if (!expRes.ok) {
          return errorResponse(expRes.status, expRes.code, expRes.message, expRes.details);
        }
        return jsonResponse({ ok: true, data: expRes }, expRes.status);
      }

      const parsed = validateUpdateCapacityInput(raw);
      if (!parsed.ok) {
        return errorResponse(400, 'VALIDACION_CAPACIDAD', parsed.error);
      }

      const result = await updateSectionCapacityAdmin(env.DB, sharedCache, {
        usuarioId: claims.sub,
        seccionId,
        capacidadMaxima: parsed.data.capacidadMaxima,
        clientIp,
      });
      if (!result.ok) {
        return errorResponse(result.status, result.code, result.message);
      }

      return jsonResponse({ ok: true, data: result });
    });

    appRouter.post('/api/admin/sections/:id/expand', async ({ request, params, clientIp, requestId }) => {
      const claims = await authenticate(request, env);
      if (!claims) return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida.');
      if (claims.rol !== 'ADMIN') {
        return errorResponse(403, 'PROHIBIDO', 'Acceso exclusivo para personal Administrador OTI.');
      }

      const seccionId = Number(params.id);
      if (!Number.isInteger(seccionId) || seccionId <= 0) {
        return errorResponse(400, 'ID_INVALIDO', 'ID de sección inválido.');
      }

      const raw = (await readJsonBody(request)) as Record<string, unknown> | null;
      if (!raw || typeof raw !== 'object') {
        return errorResponse(400, 'VALIDACION_CAPACIDAD', 'Cuerpo JSON inválido.');
      }

      const expRes = await expandSectionCapacityAdmin(env.DB, sharedCache, {
        usuarioId: claims.sub,
        seccionId,
        incremento: Number(raw.incremento),
        motivo: String(raw.motivo ?? ''),
        expectedCapacidad:
          raw.expectedCapacidad !== undefined ? Number(raw.expectedCapacidad) : undefined,
        idempotencyKey:
          typeof raw.idempotencyKey === 'string' && raw.idempotencyKey.trim()
            ? raw.idempotencyKey.trim()
            : request.headers.get('Idempotency-Key')?.trim() || undefined,
        clientIp,
        requestId,
      });
      if (!expRes.ok) {
        return errorResponse(expRes.status, expRes.code, expRes.message, expRes.details);
      }
      return jsonResponse({ ok: true, data: expRes }, expRes.status);
    });

    appRouter.get('/api/admin/offer-blocks', async ({ request }) => {
      const claims = await authenticate(request, env);
      if (!claims) return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida.');
      if (claims.rol !== 'ADMIN') {
        return errorResponse(403, 'PROHIBIDO', 'Acceso exclusivo para personal Administrador OTI.');
      }
      const url = new URL(request.url);
      const escuelaId = Number(url.searchParams.get('escuelaId') ?? 1);
      const planId = Number(url.searchParams.get('planId') ?? 1);
      const periodoId = url.searchParams.get('periodoId');
      const data = await listOfferBlocksAdmin(env.DB, {
        periodoId: periodoId ? Number(periodoId) : null,
        escuelaId: Number.isInteger(escuelaId) && escuelaId > 0 ? escuelaId : 1,
        planId: Number.isInteger(planId) && planId > 0 ? planId : 1,
      });
      return jsonResponse({ ok: true, data });
    });

    appRouter.post('/api/admin/offer-blocks/prepare', async ({ request, clientIp, requestId }) => {
      const claims = await authenticate(request, env);
      if (!claims) return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida.');
      if (claims.rol !== 'ADMIN') {
        return errorResponse(403, 'PROHIBIDO', 'Acceso exclusivo para personal Administrador OTI.');
      }
      const raw = (await readJsonBody(request)) as Record<string, unknown> | null;
      if (!raw || typeof raw !== 'object') {
        return errorResponse(400, 'VALIDACION_BLOQUE', 'Cuerpo JSON inválido.');
      }
      const series = Array.isArray(raw.series) ? raw.series.map(Number) : [];
      const res = await prepareOfferBlockAdmin(env.DB, {
        usuarioId: claims.sub,
        periodoId: raw.periodoId ? Number(raw.periodoId) : undefined,
        escuelaId: Number(raw.escuelaId),
        planId: Number(raw.planId),
        series,
        paridadSemestre:
          raw.paridadSemestre === 'PAR' || raw.paridadSemestre === 'IMPAR'
            ? raw.paridadSemestre
            : undefined,
        cohorte: raw.cohorte === 'INGRESANTE' ? 'INGRESANTE' : 'REGULAR',
        capacidadInicialA:
          raw.capacidadInicialA !== undefined ? Number(raw.capacidadInicialA) : undefined,
        capacidadInicialB:
          raw.capacidadInicialB !== undefined ? Number(raw.capacidadInicialB) : undefined,
        electivosPorSerie:
          raw.electivosPorSerie && typeof raw.electivosPorSerie === 'object'
            ? (raw.electivosPorSerie as Record<number, number[]>)
            : undefined,
        publicacionExpresaIngresante: Boolean(raw.publicacionExpresaIngresante),
        clientIp,
        requestId,
      });
      if (!res.ok) {
        return errorResponse(res.status, res.code, res.message);
      }
      return jsonResponse({ ok: true, data: res }, 201);
    });

    appRouter.post('/api/admin/offer-blocks/publish', async ({ request, clientIp, requestId }) => {
      const claims = await authenticate(request, env);
      if (!claims) return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida.');
      if (claims.rol !== 'ADMIN') {
        return errorResponse(403, 'PROHIBIDO', 'Acceso exclusivo para personal Administrador OTI.');
      }
      const raw = (await readJsonBody(request)) as Record<string, unknown> | null;
      if (!raw || typeof raw !== 'object') {
        return errorResponse(400, 'VALIDACION_BLOQUE', 'Cuerpo JSON inválido.');
      }
      const series = Array.isArray(raw.series) ? raw.series.map(Number) : [];
      const res = await publishOfferBlocksAdmin(env.DB, sharedCache, {
        usuarioId: claims.sub,
        periodoId: raw.periodoId ? Number(raw.periodoId) : undefined,
        escuelaId: Number(raw.escuelaId),
        planId: Number(raw.planId),
        series,
        cohorte: raw.cohorte === 'INGRESANTE' ? 'INGRESANTE' : 'REGULAR',
        clientIp,
        requestId,
      });
      if (!res.ok) {
        return errorResponse(res.status, res.code, res.message);
      }
      return jsonResponse({ ok: true, data: res });
    });

    appRouter.patch('/api/admin/payments/:id', async ({ request, params, clientIp }) => {
      const claims = await authenticate(request, env);
      if (!claims) return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida.');
      if (claims.rol !== 'ADMIN') {
        return errorResponse(403, 'PROHIBIDO', 'Acceso exclusivo para personal Administrador OTI.');
      }

      const paymentId = Number(params.id);
      if (!Number.isInteger(paymentId) || paymentId <= 0) {
        return errorResponse(400, 'ID_INVALIDO', 'ID de pago inválido.');
      }

      const raw = await readJsonBody(request);
      const parsed = validateSimulatePaymentInput(raw);
      if (!parsed.ok) {
        return errorResponse(400, 'VALIDACION_PAGO', parsed.error);
      }

      const result = await updatePaymentAdmin(env.DB, {
        usuarioId: claims.sub,
        paymentId,
        estado: parsed.data.estado,
        clientIp,
      });
      if (!result.ok) {
        return errorResponse(result.status, result.code, result.message);
      }

      return jsonResponse({ ok: true });
    });

    appRouter.post('/api/admin/payments/orders/:id/reconcile', async ({ request, params, clientIp }) => {
      const claims = await authenticate(request, env);
      if (!claims) return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida.');
      if (claims.rol !== 'ADMIN') {
        return errorResponse(403, 'PROHIBIDO', 'Acceso exclusivo para personal Administrador OTI.');
      }
      const result = await reconcilePaymentOrderAdmin(env.DB, {
        usuarioId: claims.sub,
        idOrNumber: params.id ?? '',
        clientIp,
      });
      if (!result.ok) {
        return errorResponse(result.status, result.code, result.message);
      }
      return jsonResponse({ ok: true, order: result.order, message: result.message });
    });

    appRouter.get('/api/admin/periods', async ({ request }) => {
      const claims = await authenticate(request, env);
      if (!claims) return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida.');
      if (claims.rol !== 'ADMIN') {
        return errorResponse(403, 'PROHIBIDO', 'Acceso exclusivo para personal Administrador OTI.');
      }
      const periods = await listPeriodsAdmin(env.DB);
      return jsonResponse({ ok: true, periods });
    });

    appRouter.post('/api/admin/periods', async ({ request, clientIp }) => {
      const claims = await authenticate(request, env);
      if (!claims) return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida.');
      if (claims.rol !== 'ADMIN') {
        return errorResponse(403, 'PROHIBIDO', 'Acceso exclusivo para personal Administrador OTI.');
      }
      const raw = (await readJsonBody(request)) as Record<string, unknown> | null;
      if (!raw || typeof raw !== 'object') {
        return errorResponse(400, 'VALIDACION_PERIODO', 'Cuerpo JSON inválido.');
      }
      const res = await createPeriodAdmin(env.DB, {
        usuarioId: claims.sub,
        codigo: String(raw.codigo ?? ''),
        nombre: String(raw.nombre ?? ''),
        fechaInicio: String(raw.fechaInicio ?? ''),
        fechaFin: String(raw.fechaFin ?? ''),
        fase: typeof raw.fase === 'string' ? raw.fase : undefined,
        clientIp,
      });
      if (!res.ok) {
        return errorResponse(res.status, res.code, res.message);
      }
      return jsonResponse({ ok: true, data: res }, 201);
    });

    appRouter.patch('/api/admin/periods/:id/status', async ({ request, params, clientIp }) => {
      const claims = await authenticate(request, env);
      if (!claims) return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida.');
      if (claims.rol !== 'ADMIN') {
        return errorResponse(403, 'PROHIBIDO', 'Acceso exclusivo para personal Administrador OTI.');
      }
      const periodId = Number(params.id);
      if (!Number.isInteger(periodId) || periodId <= 0) {
        return errorResponse(400, 'ID_INVALIDO', 'ID de periodo inválido.');
      }
      const raw = (await readJsonBody(request)) as Record<string, unknown> | null;
      const estado = String(raw?.estado ?? '').toUpperCase();
      if (!['CONFIGURACION', 'ACTIVO', 'CERRADO'].includes(estado)) {
        return errorResponse(400, 'ESTADO_INVALIDO', 'Estado permitido: CONFIGURACION, ACTIVO o CERRADO.');
      }
      const res = await updatePeriodStatusAdmin(env.DB, sharedCache, {
        usuarioId: claims.sub,
        periodId,
        estado: estado as 'CONFIGURACION' | 'ACTIVO' | 'CERRADO',
        clientIp,
      });
      if (!res.ok) {
        return errorResponse(res.status, res.code, res.message);
      }
      return jsonResponse({ ok: true, data: res });
    });

    appRouter.get('/api/admin/windows', async ({ request }) => {
      const claims = await authenticate(request, env);
      if (!claims) return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida.');
      if (claims.rol !== 'ADMIN') {
        return errorResponse(403, 'PROHIBIDO', 'Acceso exclusivo para personal Administrador OTI.');
      }
      const url = new URL(request.url);
      const pId = url.searchParams.get('periodoId');
      const periodId = pId === null ? undefined : Number(pId);
      if (periodId !== undefined && (!Number.isSafeInteger(periodId) || periodId <= 0)) {
        return errorResponse(400, 'ID_INVALIDO', 'ID de periodo inválido.');
      }
      const windows = await listWindowsAdmin(env.DB, periodId);
      if (!windows) {
        return errorResponse(404, 'PERIODO_NO_ENCONTRADO', 'Periodo académico no encontrado.');
      }
      return jsonResponse({ ok: true, windows });
    });

    appRouter.put('/api/admin/windows/:id/enabled', async ({ request, params, clientIp }) => {
      const claims = await authenticate(request, env);
      if (!claims) return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida.');
      if (claims.rol !== 'ADMIN') return errorResponse(403, 'PROHIBIDO', 'Acceso exclusivo para OTI.');
      const id = Number(params.id);
      const body = await readJsonBody(request) as { habilitadaOti?: unknown } | null;
      if (!Number.isSafeInteger(id) || id <= 0 || typeof body?.habilitadaOti !== 'boolean') {
        return errorResponse(400, 'DATOS_INVALIDOS', 'Indica el turno y si debe quedar habilitado.');
      }
      const result = await setWindowEnabledAdmin(env.DB, {
        id, habilitadaOti: body.habilitadaOti, usuarioId: claims.sub, clientIp,
      });
      if (!result.ok) return errorResponse(result.status, result.code, result.message);
      sharedCache.clearAll();
      return jsonResponse(result);
    });

    appRouter.put('/api/admin/windows', async ({ request, clientIp }) => {
      const claims = await authenticate(request, env);
      if (!claims) return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida.');
      if (claims.rol !== 'ADMIN') {
        return errorResponse(403, 'PROHIBIDO', 'Acceso exclusivo para personal Administrador OTI.');
      }
      const raw = (await readJsonBody(request)) as Record<string, unknown> | null;
      const cond = String(raw?.condicionAcademica ?? '').toUpperCase();
      if (!['REGULAR', 'TERCIO_SUPERIOR', 'OBSERVADO'].includes(cond)) {
        return errorResponse(400, 'CONDICION_INVALIDA', 'Condición permitida: REGULAR, TERCIO_SUPERIOR u OBSERVADO.');
      }
      const cohorte = String(raw?.cohorte ?? 'REGULAR').toUpperCase();
      if (!['REGULAR', 'INGRESANTE'].includes(cohorte)) {
        return errorResponse(400, 'COHORTE_INVALIDA', 'Cohorte permitida: REGULAR o INGRESANTE.');
      }
      const rawPeriod = raw?.periodoId;
      const periodId = rawPeriod === undefined ? undefined
        : typeof rawPeriod === 'number' || typeof rawPeriod === 'string' ? Number(rawPeriod) : NaN;
      if (periodId !== undefined && (!Number.isSafeInteger(periodId) || periodId <= 0)) {
        return errorResponse(400, 'ID_INVALIDO', 'ID de periodo inválido.');
      }
      const enabled = raw?.habilitadaOti;
      if (enabled !== undefined && typeof enabled !== 'boolean') {
        return errorResponse(400, 'VENTANA_ESTADO_INVALIDO', 'Indica si el turno queda habilitado.');
      }
      const res = await upsertWindowAdmin(env.DB, {
        usuarioId: claims.sub,
        periodoId: periodId,
        condicionAcademica: cond as 'REGULAR' | 'TERCIO_SUPERIOR' | 'OBSERVADO',
        cohorte: cohorte as 'REGULAR' | 'INGRESANTE',
        inicioIso: String(raw?.inicioIso ?? ''),
        cierreIso: String(raw?.cierreIso ?? ''),
        habilitadaOti: enabled ?? true,
        clientIp,
      });
      if (!res.ok) {
        return errorResponse(res.status, res.code, res.message);
      }
      sharedCache.clearAll();
      return jsonResponse({ ok: true, window: res });
    });

    appRouter.get('/api/admin/policies', async ({ request }) => {
      const claims = await authenticate(request, env);
      if (!claims) return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida.');
      if (claims.rol !== 'ADMIN') {
        return errorResponse(403, 'PROHIBIDO', 'Acceso exclusivo para personal Administrador OTI.');
      }
      const url = new URL(request.url);
      const pId = url.searchParams.get('periodoId');
      const policies = await listPoliciesAdmin(env.DB, pId ? Number(pId) : null);
      return jsonResponse({ ok: true, policies });
    });

    appRouter.post('/api/admin/policies', async ({ request, clientIp }) => {
      const claims = await authenticate(request, env);
      if (!claims) return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida.');
      if (claims.rol !== 'ADMIN') {
        return errorResponse(403, 'PROHIBIDO', 'Acceso exclusivo para personal Administrador OTI.');
      }
      const raw = (await readJsonBody(request)) as Record<string, unknown> | null;
      const cond = String(raw?.condicionAcademica ?? '').toUpperCase();
      if (!['REGULAR', 'TERCIO_SUPERIOR', 'OBSERVADO'].includes(cond)) {
        return errorResponse(400, 'CONDICION_INVALIDA', 'Condición permitida: REGULAR, TERCIO_SUPERIOR u OBSERVADO.');
      }
      const res = await createPolicyAdmin(env.DB, {
        usuarioId: claims.sub,
        periodoId: raw?.periodoId ? Number(raw.periodoId) : undefined,
        planId: raw?.planId ? Number(raw.planId) : null,
        condicionAcademica: cond as 'REGULAR' | 'TERCIO_SUPERIOR' | 'OBSERVADO',
        maxCreditos: Number(raw?.maxCreditos),
        clientIp,
      });
      if (!res.ok) {
        return errorResponse(res.status, res.code, res.message);
      }
      return jsonResponse({ ok: true, policy: res }, 201);
    });

    const handleAdminAudit = async ({ request }: { request: Request }) => {
      const claims = await authenticate(request, env);
      if (!claims) return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida.');
      if (claims.rol !== 'ADMIN') {
        return errorResponse(403, 'PROHIBIDO', 'Acceso exclusivo para personal Administrador OTI.');
      }
      const url = new URL(request.url);
      const rawCursor = url.searchParams.get('cursor');
      let cursor: number | null = null;
      if (rawCursor !== null && rawCursor !== '') {
        const parsedCursor = Number(rawCursor);
        if (!Number.isInteger(parsedCursor) || parsedCursor <= 0) {
          return errorResponse(400, 'CURSOR_INVALIDO', 'El cursor de paginación debe ser un entero positivo.');
        }
        cursor = parsedCursor;
      }
      const rawLimit = url.searchParams.get('limit');
      const limit = rawLimit ? Number(rawLimit) : 50;
      const page = await getAuditLogsPaginated(env.DB, {
        limit: Number.isInteger(limit) && limit > 0 ? limit : 50,
        cursor,
        accion: url.searchParams.get('accion'),
        entidad: url.searchParams.get('entidad'),
        resultado: url.searchParams.get('resultado'),
      });
      return jsonResponse({ ok: true, logs: page.logs, nextCursor: page.nextCursor });
    };

    appRouter.get('/api/admin/audit', handleAdminAudit);
    appRouter.get('/api/admin/audit-logs', handleAdminAudit);

    return appRouter;
  }

  return {
    cache: sharedCache,
    async handleRequest(request: Request, env: Env, clientIp = '127.0.0.1', defer?: (work: Promise<unknown>) => void): Promise<Response> {
      const appRouter = createAppForEnv(env, defer);
      return appRouter.dispatch(request, clientIp);
    },
  };
}
