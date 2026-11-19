import type { Env } from './db/d1-types.ts';
import { errorResponse, jsonResponse, readJsonBody, WebRouter } from './lib/router.ts';
import {
  createCourseAdmin,
  createSectionAdmin,
  getAdminOverview,
  getAuditLogs,
  updatePaymentAdmin,
  updateSectionCapacityAdmin,
} from './modules/admin/admin.service.ts';
import {
  getStudentPlanId,
  getStudentProfileById,
  getUserSessionById,
  loginWithCredentials,
} from './modules/auth/auth.service.ts';
import type { JwtPayload } from './modules/auth/crypto.ts';
import { verifyJwt } from './modules/auth/crypto.ts';
import { SelectiveCacheService } from './modules/cache/cache.service.ts';
import {
  getActivePeriod,
  getInstitutionalStructure,
  getOfferingsCatalog,
  getPortalPublicInfo,
} from './modules/catalog/offerings.service.ts';
import {
  confirmStudentEnrollment,
  getEnrollmentReceiptByStudent,
  validateStudentSelection,
} from './modules/enrollment/enrollment.service.ts';
import {
  getPaymentForStudent,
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

  async function authenticate(request: Request, env: Env): Promise<JwtPayload | null> {
    const authHeader = request.headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
    const token = authHeader.slice(7).trim();
    if (!token) return null;
    const secret = env.JWT_SECRET ?? DEFAULT_DEV_JWT_SECRET;
    return verifyJwt(token, secret);
  }

  function createAppForEnv(env: Env) {
    const appRouter = new WebRouter();

    appRouter.get('/api/health', async () => {
      const period = await getActivePeriod(env.DB);
      return jsonResponse({
        ok: true,
        service: 'matricula-unsch-api',
        periodoActivo: period.codigo,
        estado: period.estado,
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
            'Cache-Control': 'public, max-age=30',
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
          'Cache-Control': 'public, max-age=30',
          'X-Cache-Status': 'MISS',
        },
      );
    });

    appRouter.get('/api/catalog/estructura', async () => {
      const cacheKey = 'public:estructura';
      const cached = sharedCache.get(cacheKey);
      if (cached.hit) {
        return jsonResponse(
          { ok: true, data: cached.data },
          200,
          {
            'Cache-Control': 'public, max-age=30',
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
          'Cache-Control': 'public, max-age=30',
          'X-Cache-Status': 'MISS',
        },
      );
    });

    appRouter.get('/api/catalog/public-offerings', async ({ request }) => {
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
            'Cache-Control': 'public, max-age=30',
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
          'Cache-Control': 'public, max-age=30',
          'X-Cache-Status': 'MISS',
        },
      );
    });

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

      return jsonResponse({
        ok: true,
        token: result.token,
        user: result.user,
        profile: result.profile,
      });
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

      return jsonResponse({ ok: true, user, profile, payment, receipt });
    });

    appRouter.get('/api/offerings', async ({ request }) => {
      const claims = await authenticate(request, env);
      if (!claims) {
        return errorResponse(401, 'NO_AUTORIZADO', 'Debes iniciar sesión para ver tu oferta personalizada.');
      }

      if (claims.estudianteId !== null) {
        const profile = await getStudentProfileById(env.DB, claims.estudianteId);
        const planId = await getStudentPlanId(env.DB, claims.estudianteId);
        const catalog = await getOfferingsCatalog(env.DB, {
          planId,
          approvedCourseIds: new Set(profile?.aprobadosCursoIds ?? []),
        });
        return jsonResponse({ ok: true, data: catalog });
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

    appRouter.post('/api/enrollments/confirm', async ({ request, clientIp }) => {
      const claims = await authenticate(request, env);
      if (!claims || claims.estudianteId === null) {
        return errorResponse(401, 'NO_AUTORIZADO', 'Sesión de estudiante requerida.');
      }

      const raw = await readJsonBody(request);
      const parsed = validateConfirmEnrollmentInput(raw);
      if (!parsed.ok) {
        return errorResponse(400, 'VALIDACION_MATRICULA', parsed.error);
      }

      const result = await confirmStudentEnrollment(env.DB, sharedCache, {
        usuarioId: claims.sub,
        estudianteId: claims.estudianteId,
        seccionIds: parsed.data.seccionIds,
        idempotencyKey: parsed.data.idempotencyKey,
        clientIp,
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

    appRouter.get('/api/admin/audit', async ({ request }) => {
      const claims = await authenticate(request, env);
      if (!claims) return errorResponse(401, 'NO_AUTORIZADO', 'Sesión requerida.');
      if (claims.rol !== 'ADMIN') {
        return errorResponse(403, 'PROHIBIDO', 'Acceso exclusivo para personal Administrador OTI.');
      }
      const logs = await getAuditLogs(env.DB, 50);
      return jsonResponse({ ok: true, logs });
    });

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
