import type { Env } from './db/d1-types.ts';
import { errorResponse, jsonResponse, readJsonBody, WebRouter } from './lib/router.ts';
import {
  createCourseAdmin,
  createPeriodAdmin,
  createPolicyAdmin,
  createSectionAdmin,
  getAdminOverview,
  getAuditLogsPaginated,
  listPeriodsAdmin,
  listPoliciesAdmin,
  listWindowsAdmin,
  updatePaymentAdmin,
  updatePeriodStatusAdmin,
  updateSectionCapacityAdmin,
  upsertWindowAdmin,
} from './modules/admin/admin.service.ts';
import {
  getStudentPlanId,
  getStudentProfileById,
  getUserSessionById,
  isTokenRevoked,
  loginWithCredentials,
  revokeSessionToken,
} from './modules/auth/auth.service.ts';
import type { JwtPayload } from './modules/auth/crypto.ts';
import { verifyJwt } from './modules/auth/crypto.ts';
import { SelectiveCacheService } from './modules/cache/cache.service.ts';
import {
  getActivePeriod,
  getCurrentOrLatestPeriod,
  getInstitutionalStructure,
  getOfferingsCatalog,
  getPortalPublicInfo,
} from './modules/catalog/offerings.service.ts';
import {
  confirmStudentEnrollment,
  evaluateEnrollmentWindow,
  getCompatibleAlternativeSections,
  getEffectiveCreditPolicy,
  getEnrollmentDraft,
  getEnrollmentReceiptByStudent,
  getEnrollmentStatusByStudent,
  getStudentTurnInfo,
  saveEnrollmentDraft,
  validateStudentSelection,
} from './modules/enrollment/enrollment.service.ts';
import {
  createPaymentOrder,
  getPaymentForStudent,
  getPaymentOrderByIdOrNumber,
  processIzipayResult,
  reconcilePaymentOrderAdmin,
  resolvePaymentAdapter,
} from './modules/payments/payments.service.ts';
import {
  validateConfirmEnrollmentInput,
  validateCreateCourseInput,
  validateCreateSectionInput,
  validateLoginInput,
  validateSelectionInput,
  validateSimulatePaymentInput,
  validateUpdateCapacityInput,
} from './shared.ts';

const DEFAULT_DEV_JWT_SECRET = 'unsch-dev-secret-change-in-prod-2025';

export function createApiApp(sharedCache = new SelectiveCacheService(30_000)) {
  const router = new WebRouter();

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
    const secret = env.JWT_SECRET ?? DEFAULT_DEV_JWT_SECRET;
    const claims = await verifyJwt(token, secret);
    if (!claims) return null;
    const revoked = await isTokenRevoked(env.DB, claims.jti);
    if (revoked) return null;
    return claims;
  }

  function buildSessionCookie(request: Request, token: string, maxAgeSeconds: number): string {
    const isHttps =
      new URL(request.url).protocol === 'https:' ||
      request.headers.get('X-Forwarded-Proto') === 'https';
    const secureFlag = isHttps ? '; Secure' : '';
    return `unsch_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secureFlag}`;
  }

  function createAppForEnv(env: Env) {
    const appRouter = new WebRouter();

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

    appRouter.get('/api/public/portal', async () => {
      const cacheKey = 'public:portal';
      const cached = sharedCache.get(cacheKey);
      if (cached.hit) {
        return jsonResponse(
          { ok: true, data: cached.data },
          200,
          {
            'Cache-Control': 'public, max-age=30, s-maxage=30',
            'X-Cache-Status': 'HIT',
          },
        );
      }

      const portal = await getPortalPublicInfo(env.DB);
      sharedCache.set(cacheKey, portal);
      return jsonResponse(
        { ok: true, data: portal },
        200,
        {
          'Cache-Control': 'public, max-age=30, s-maxage=30',
          'X-Cache-Status': 'MISS',
        },
      );
    });

    const handlePublicStructure = async () => {
      const cacheKey = 'public:estructura';
      const cached = sharedCache.get(cacheKey);
      if (cached.hit) {
        return jsonResponse(
          { ok: true, data: cached.data },
          200,
          {
            'Cache-Control': 'public, max-age=30, s-maxage=30',
            'X-Cache-Status': 'HIT',
          },
        );
      }

      const facultades = await getInstitutionalStructure(env.DB);
      sharedCache.set(cacheKey, facultades);
      return jsonResponse(
        { ok: true, data: facultades },
        200,
        {
          'Cache-Control': 'public, max-age=30, s-maxage=30',
          'X-Cache-Status': 'MISS',
        },
      );
    };

    appRouter.get('/api/catalog/estructura', handlePublicStructure);
    appRouter.get('/api/public/structure', handlePublicStructure);

    const handlePublicOfferings = async ({ request }: { request: Request }) => {
      const url = new URL(request.url);
      const planIdParam = url.searchParams.get('planId');
      const planId = planIdParam ? Number(planIdParam) : 1;
      const cacheKey = `public:offerings:${Number.isInteger(planId) && planId > 0 ? planId : 1}`;

      const cached = sharedCache.get(cacheKey);
      if (cached.hit) {
        return jsonResponse(
          { ok: true, data: cached.data },
          200,
          {
            'Cache-Control': 'public, max-age=30, s-maxage=30',
            'X-Cache-Status': 'HIT',
          },
        );
      }

      const catalog = await getOfferingsCatalog(env.DB, {
        planId: Number.isInteger(planId) && planId > 0 ? planId : 1,
      });
      sharedCache.set(cacheKey, catalog);
      return jsonResponse(
        { ok: true, data: catalog },
        200,
        {
          'Cache-Control': 'public, max-age=30, s-maxage=30',
          'X-Cache-Status': 'MISS',
        },
      );
    };

    appRouter.get('/api/catalog/public-offerings', handlePublicOfferings);
    appRouter.get('/api/public/schedules', handlePublicOfferings);

    appRouter.post('/api/auth/login', async ({ request, clientIp }) => {
      const raw = await readJsonBody(request);
      const parsed = validateLoginInput(raw);
      if (!parsed.ok) {
        return errorResponse(400, 'VALIDACION_LOGIN', parsed.error);
      }

      const secret = env.JWT_SECRET ?? DEFAULT_DEV_JWT_SECRET;
      const result = await loginWithCredentials(env.DB, secret, {
        identifier: parsed.data.identifier,
        password: parsed.data.password,
        clientIp,
      });

      if (!result.ok) {
        return errorResponse(result.status, result.code, result.message);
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
      const payment =
        user.estudianteId !== null ? await getPaymentForStudent(env.DB, user.estudianteId) : null;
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
      if (!claims || claims.estudianteId === null) {
        return errorResponse(401, 'NO_AUTORIZADO', 'Sesión de estudiante requerida.');
      }
      const turn = await getStudentTurnInfo(env.DB, claims.estudianteId);
      if (!turn) {
        return errorResponse(404, 'ESTUDIANTE_NO_ENCONTRADO', 'Perfil no encontrado.');
      }
      return jsonResponse({ ok: true, turn });
    });

    appRouter.get('/api/offerings/alternatives', async ({ request }) => {
      const claims = await authenticate(request, env);
      if (!claims || claims.estudianteId === null) {
        return errorResponse(401, 'NO_AUTORIZADO', 'Sesión de estudiante requerida.');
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

    appRouter.get('/api/academic/eligible-courses', async ({ request }) => {
      const claims = await authenticate(request, env);
      if (!claims || claims.estudianteId === null) {
        return errorResponse(401, 'NO_AUTORIZADO', 'Sesión de estudiante requerida.');
      }
      const profile = await getStudentProfileById(env.DB, claims.estudianteId);
      if (!profile) {
        return errorResponse(404, 'ESTUDIANTE_NO_ENCONTRADO', 'Perfil no encontrado.');
      }

      const planId = await getStudentPlanId(env.DB, claims.estudianteId);
      const windowEval = await evaluateEnrollmentWindow(env.DB, claims.estudianteId);
      const policy = windowEval
        ? await getEffectiveCreditPolicy(env.DB, {
            periodoId: windowEval.periodId,
            planId,
            condicionAcademica: profile.condicionAcademica,
            fallbackMax: profile.creditosMaximos,
          })
        : { maxCredits: profile.creditosMaximos, policyVersion: 1 };

      // RF-03, RF-04, RF-16, RF-22: fuera de turno o periodo inactivo -> oferta vacia
      if (!windowEval || !windowEval.puedeConfirmar) {
        return jsonResponse({
          ok: true,
          data: {
            periodo: windowEval
              ? {
                  id: windowEval.periodId,
                  codigo: windowEval.periodoCodigo,
                  nombre: windowEval.periodoNombre,
                  estado: windowEval.periodoEstado,
                }
              : null,
            condicionAcademica: profile.condicionAcademica,
            creditosMinimos: profile.creditosMinimos,
            creditosMaximos: policy.maxCredits,
            politicaVersion: policy.policyVersion,
            turnBlocked: true,
            turnReason: windowEval?.reasonMessage ?? 'Ventana de matrícula cerrada.',
            sections: [],
            ineligibleSections: [],
          },
        });
      }

      const approvedSet = new Set(profile.aprobadosCursoIds);
      const catalog = await getOfferingsCatalog(env.DB, {
        planId,
        approvedCourseIds: approvedSet,
      });

      // RF-05: excluir ya aprobados y con prerrequisitos pendientes del listado elegible
      const eligibleSections = catalog.sections.filter(
        (s) => !approvedSet.has(s.cursoId) && s.cumplePrerrequisitos,
      );
      const ineligibleSections = catalog.sections
        .filter((s) => approvedSet.has(s.cursoId) || !s.cumplePrerrequisitos)
        .map((s) => ({
          ...s,
          motivoBloqueo: approvedSet.has(s.cursoId)
            ? 'Curso ya aprobado en Kardex.'
            : `Prerrequisito(s) pendiente(s): ${s.requisitos
                .filter((r) => !approvedSet.has(r.cursoId))
                .map((r) => r.codigo)
                .join(', ')}`,
        }));

      return jsonResponse({
        ok: true,
        data: {
          periodo: catalog.periodo,
          condicionAcademica: profile.condicionAcademica,
          creditosMinimos: profile.creditosMinimos,
          creditosMaximos: policy.maxCredits,
          politicaVersion: policy.policyVersion,
          turnBlocked: false,
          sections: eligibleSections,
          ineligibleSections,
        },
      });
    });

    appRouter.get('/api/offerings', async ({ request }) => {
      const claims = await authenticate(request, env);
      if (!claims) {
        return errorResponse(401, 'NO_AUTORIZADO', 'Debes iniciar sesión para ver tu oferta personalizada.');
      }

      if (claims.estudianteId !== null) {
        const windowEval = await evaluateEnrollmentWindow(env.DB, claims.estudianteId);
        if (!windowEval || !windowEval.puedeConfirmar) {
          return jsonResponse({
            ok: true,
            data: {
              periodo: windowEval
                ? {
                    id: windowEval.periodId,
                    codigo: windowEval.periodoCodigo,
                    nombre: windowEval.periodoNombre,
                    fase: 'Cerrada',
                  }
                : null,
              turnBlocked: true,
              turnReason: windowEval?.reasonMessage ?? 'Ventana de matrícula cerrada.',
              courses: [],
              sections: [],
            },
          });
        }
        const profile = await getStudentProfileById(env.DB, claims.estudianteId);
        const planId = await getStudentPlanId(env.DB, claims.estudianteId);
        const catalog = await getOfferingsCatalog(env.DB, {
          planId,
          approvedCourseIds: new Set(profile?.aprobadosCursoIds ?? []),
        });
        return jsonResponse({ ok: true, data: { ...catalog, turnBlocked: false } });
      }

      const catalog = await getOfferingsCatalog(env.DB);
      return jsonResponse({ ok: true, data: catalog });
    });

    appRouter.get('/api/payments/my-status', async ({ request }) => {
      const claims = await authenticate(request, env);
      if (!claims || claims.estudianteId === null) {
        return errorResponse(401, 'NO_AUTORIZADO', 'Sesión de estudiante requerida.');
      }
      const payment = await getPaymentForStudent(env.DB, claims.estudianteId);
      return jsonResponse({ ok: true, payment });
    });

    appRouter.post('/api/payments/simulate', async ({ request, clientIp }) => {
      const claims = await authenticate(request, env);
      if (!claims || claims.estudianteId === null) {
        return errorResponse(401, 'NO_AUTORIZADO', 'Sesión de estudiante requerida.');
      }

      const raw = await readJsonBody(request);
      const parsed = validateSimulatePaymentInput(raw);
      if (!parsed.ok) {
        return errorResponse(400, 'VALIDACION_PAGO', parsed.error);
      }

      const period = await getActivePeriod(env.DB);
      const adapter = resolvePaymentAdapter(env.IZIPAY_MODE);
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
      if (!claims || claims.estudianteId === null) {
        return errorResponse(401, 'NO_AUTORIZADO', 'Sesión de estudiante requerida.');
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

    appRouter.post('/api/payments/izipay/result', async ({ request, clientIp }) => {
      const raw = (await readJsonBody(request)) as Record<string, unknown> | null;
      if (!raw || typeof raw !== 'object') {
        return errorResponse(400, 'VALIDACION_PAGO', 'Cuerpo JSON inválido.');
      }
      const orderNumber = typeof raw.orderNumber === 'string' ? raw.orderNumber.trim() : '';
      const transactionId = typeof raw.transactionId === 'string' ? raw.transactionId.trim() : '';
      const merchantCode = typeof raw.merchantCode === 'string' ? raw.merchantCode.trim() : '';
      const amount = Number(raw.amount);
      const currency = typeof raw.currency === 'string' ? raw.currency.trim() : '';
      const status = typeof raw.status === 'string' ? raw.status.trim() : '';
      const signature = typeof raw.signature === 'string' ? raw.signature.trim() : '';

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
        hashKey: env.IZIPAY_HASH_KEY,
        expectedMerchantCode: env.IZIPAY_MERCHANT_CODE,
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
      if (!claims || claims.estudianteId === null) {
        return errorResponse(401, 'NO_AUTORIZADO', 'Sesión de estudiante requerida.');
      }

      const raw = await readJsonBody(request);
      const parsed = validateSelectionInput(raw);
      if (!parsed.ok) {
        return errorResponse(400, 'VALIDACION_SELECCION', parsed.error);
      }

      const result = await validateStudentSelection(env.DB, {
        estudianteId: claims.estudianteId,
        seccionIds: parsed.data.seccionIds,
      });
      if (!result.ok) {
        return errorResponse(result.status, result.code, result.message);
      }

      return jsonResponse({ ok: true, validation: result.validation });
    });

    appRouter.post('/api/enrollments/confirm', async ({ request, clientIp, requestId }) => {
      const claims = await authenticate(request, env);
      if (!claims || claims.estudianteId === null) {
        return errorResponse(401, 'NO_AUTORIZADO', 'Sesión de estudiante requerida.');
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
        idempotencyKey: parsed.data.idempotencyKey,
        clientIp,
        requestId,
      });

      if (!result.ok) {
        return errorResponse(result.status, result.code, result.message, result.details);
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

    appRouter.get('/api/enrollments/my-receipt', async ({ request }) => {
      const claims = await authenticate(request, env);
      if (!claims || claims.estudianteId === null) {
        return errorResponse(401, 'NO_AUTORIZADO', 'Sesión de estudiante requerida.');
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
      if (!claims || claims.estudianteId === null) {
        return errorResponse(401, 'NO_AUTORIZADO', 'Sesión de estudiante requerida.');
      }
      const status = await getEnrollmentStatusByStudent(env.DB, claims.estudianteId);
      return jsonResponse({ ok: true, status });
    });

    appRouter.get('/api/enrollments/draft', async ({ request }) => {
      const claims = await authenticate(request, env);
      if (!claims || claims.estudianteId === null) {
        return errorResponse(401, 'NO_AUTORIZADO', 'Sesión de estudiante requerida.');
      }
      const draft = await getEnrollmentDraft(env.DB, claims.estudianteId);
      return jsonResponse({ ok: true, draft });
    });

    appRouter.put('/api/enrollments/draft', async ({ request }) => {
      const claims = await authenticate(request, env);
      if (!claims || claims.estudianteId === null) {
        return errorResponse(401, 'NO_AUTORIZADO', 'Sesión de estudiante requerida.');
      }
      const raw = (await readJsonBody(request)) as Record<string, unknown> | null;
      if (!raw || typeof raw !== 'object' || !Array.isArray(raw.seccionIds)) {
        return errorResponse(400, 'VALIDACION_BORRADOR', 'Se requiere el arreglo seccionIds.');
      }
      const seccionIds = raw.seccionIds
        .map((n) => Number(n))
        .filter((n) => Number.isInteger(n) && n > 0);
      const expectedVersion =
        raw.expectedVersion !== undefined ? Number(raw.expectedVersion) : undefined;
      const res = await saveEnrollmentDraft(env.DB, {
        estudianteId: claims.estudianteId,
        seccionIds,
        expectedVersion: Number.isInteger(expectedVersion) ? expectedVersion : undefined,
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

    appRouter.patch('/api/admin/sections/:id/capacity', async ({ request, params, clientIp }) => {
      const claims = await authenticate(request, env);
      if (!claims) return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida.');
      if (claims.rol !== 'ADMIN') {
        return errorResponse(403, 'PROHIBIDO', 'Acceso exclusivo para personal Administrador OTI.');
      }

      const seccionId = Number(params.id);
      if (!Number.isInteger(seccionId) || seccionId <= 0) {
        return errorResponse(400, 'ID_INVALIDO', 'ID de sección inválido.');
      }

      const raw = await readJsonBody(request);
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
      const windows = await listWindowsAdmin(env.DB, pId ? Number(pId) : null);
      return jsonResponse({ ok: true, windows });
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
      const res = await upsertWindowAdmin(env.DB, {
        usuarioId: claims.sub,
        periodoId: raw?.periodoId ? Number(raw.periodoId) : undefined,
        condicionAcademica: cond as 'REGULAR' | 'TERCIO_SUPERIOR' | 'OBSERVADO',
        cohorte: cohorte as 'REGULAR' | 'INGRESANTE',
        inicioIso: String(raw?.inicioIso ?? ''),
        cierreIso: String(raw?.cierreIso ?? ''),
        habilitadaOti: Boolean(raw?.habilitadaOti ?? true),
        clientIp,
      });
      if (!res.ok) {
        return errorResponse(res.status, res.code, res.message);
      }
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
    router,
    async handleRequest(request: Request, env: Env, clientIp = '127.0.0.1'): Promise<Response> {
      const appRouter = createAppForEnv(env);
      return appRouter.dispatch(request, clientIp);
    },
  };
}
