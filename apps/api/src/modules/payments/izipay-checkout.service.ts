import type { Env } from '../../db/d1-types.ts';
import type { IzipayCheckoutSession } from '../../shared.ts';
import { getCurrentOrLatestPeriod } from '../catalog/offerings.service.ts';
import { createPaymentOrder, newIzipayOrderNumber } from './payments.service.ts';

const sandboxTokenUrl = 'https://sandbox-api-pw.izipay.pe/security/v1/Token/Generate';
const reservationMs = 30_000;
const sandboxAddress = {
  firstName: 'Alumno', lastName: 'Pruebas', email: 'alumno@example.com',
  phoneNumber: '987654321', street: 'Av. Principal 123', city: 'Lima',
  state: 'Lima', country: 'PE', postalCode: '15000', documentType: 'DNI', document: '12345678',
};

export function getIzipayCheckoutConfig(env: Env) {
  const merchantCode = env.IZIPAY_MERCHANT_CODE?.trim();
  const apiKey = env.IZIPAY_API_KEY?.trim();
  const keyRSA = env.IZIPAY_PUBLIC_KEY?.trim();
  if (env.IZIPAY_MODE?.toUpperCase() !== 'IZIPAY_SANDBOX' ||
    !merchantCode || !apiKey || !keyRSA || !env.IZIPAY_HASH_KEY?.trim()) return null;
  return { merchantCode, apiKey, keyRSA };
}

export async function hasPendingIzipayCheckout(env: Env, estudianteId: number, periodoId: number): Promise<boolean> {
  return Boolean(await env.DB.prepare(
    `SELECT 1 FROM ordenes_pago
     WHERE estudiante_id = ? AND periodo_id = ? AND ambiente = 'IZIPAY_SANDBOX'
       AND estado = 'PENDIENTE' AND transaccion_id IS NOT NULL
       AND (checkout_reservado_hasta IS NULL OR checkout_reservado_hasta > ? OR firma_verificada = 1)
     LIMIT 1`,
  ).bind(estudianteId, periodoId, Date.now()).first());
}

export async function startIzipayCheckout(
  env: Env,
  params: { estudianteId: number; usuarioId: number; clientIp: string; requestUrl: string; montoEsperado?: number },
): Promise<
  | { ok: true; checkout: IzipayCheckoutSession }
  | { ok: false; status: number; code: string; message: string }
> {
  const credentials = getIzipayCheckoutConfig(env);
  if (!credentials) {
    return { ok: false, status: 503, code: 'IZIPAY_NO_CONFIGURADO', message: 'Izipay Sandbox aún no está configurado.' };
  }
  const period = await getCurrentOrLatestPeriod(env.DB);
  if (period?.estado !== 'ACTIVO') {
    return { ok: false, status: 409, code: 'PERIODO_INACTIVO', message: 'El periodo todavía no admite pagos.' };
  }
  const { order } = await createPaymentOrder(env.DB, {
    ...params,
    mode: 'IZIPAY_SANDBOX',
    merchantCode: credentials.merchantCode,
  });
  if (order.estado === 'APROBADO') {
    return { ok: false, status: 409, code: 'PAGO_YA_APROBADO', message: 'Tu matrícula ya cuenta con un pago aprobado.' };
  }

  if (params.montoEsperado !== undefined && params.montoEsperado !== order.monto) {
    return { ok: false, status: 409, code: 'ESQUELA_ACTUALIZADA', message: 'El importe cambió. Consulta el estado del pago y revisa la esquela.' };
  }
  const now = Date.now();
  const transactionId = crypto.randomUUID().replace(/-/g, '');
  const orderNumber = /^[A-Z0-9]{5,15}$/i.test(order.orderNumber) ? order.orderNumber : newIzipayOrderNumber();
  const claim = await env.DB.prepare(
    `UPDATE ordenes_pago
     SET transaccion_id = ?, checkout_reservado_hasta = ?, comercio_id = ?, order_number = ?, updated_at = datetime('now')
     WHERE id = ? AND monto = ? AND estado = 'PENDIENTE' AND firma_verificada = 0
       AND (transaccion_id IS NULL OR checkout_reservado_hasta <= ?)
       AND EXISTS (SELECT 1 FROM periodos_academicos WHERE id = ordenes_pago.periodo_id AND estado = 'ACTIVO')`,
  ).bind(transactionId, now + reservationMs, credentials.merchantCode, orderNumber, order.id, order.monto, now).run();
  if (!claim.meta.changes) {
    return { ok: false, status: 409, code: 'PAGO_EN_PROCESO', message: 'Consulta el estado de la orden antes de iniciar otro pago.' };
  }
  const amount = order.monto.toFixed(2);
  let authorization: string;
  try {
    const response = await fetch(sandboxTokenUrl, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', transactionId },
      body: JSON.stringify({
        requestSource: 'ECOMMERCE',
        merchantCode: credentials.merchantCode,
        orderNumber,
        publicKey: credentials.apiKey,
        amount,
      }),
    });
    if (!response.ok) throw new Error('No se pudo solicitar el token.');
    const data = await response.json() as { code?: string; response?: { token?: unknown } } | null;
    const token = data?.response?.token;
    if (data?.code !== '00' || typeof token !== 'string' || !token.trim()) {
      throw new Error('Respuesta de token inválida.');
    }
    authorization = token;
  } catch {
    await env.DB.prepare(
      `UPDATE ordenes_pago SET transaccion_id = NULL, checkout_reservado_hasta = NULL
       WHERE id = ? AND transaccion_id = ? AND estado = 'PENDIENTE'
         AND firma_verificada = 0 AND checkout_reservado_hasta IS NOT NULL`,
    ).bind(order.id, transactionId).run();
    return { ok: false, status: 502, code: 'IZIPAY_TOKEN_NO_DISPONIBLE', message: 'Izipay no pudo iniciar el pago. Vuelve a intentarlo.' };
  }

  const ready = await env.DB.prepare(
    `UPDATE ordenes_pago SET checkout_reservado_hasta = NULL
     WHERE id = ? AND transaccion_id = ? AND checkout_reservado_hasta > ?
       AND estado = 'PENDIENTE' AND firma_verificada = 0
       AND EXISTS (SELECT 1 FROM periodos_academicos WHERE id = ordenes_pago.periodo_id AND estado = 'ACTIVO')`,
  ).bind(order.id, transactionId, Date.now()).run();
  if (!ready.meta.changes) {
    return { ok: false, status: 409, code: 'PAGO_EN_PROCESO', message: 'Consulta el estado de tu orden de pago.' };
  }

  const callback = new URL('/api/payments/izipay/result', params.requestUrl);
  return {
    ok: true,
    checkout: {
      authorization,
      keyRSA: credentials.keyRSA,
      config: {
        transactionId,
        action: 'pay',
        merchantCode: credentials.merchantCode,
        order: {
          orderNumber,
          currency: order.moneda,
          amount,
          processType: 'AT',
          merchantBuyerId: `Alumno${order.estudianteId}`,
          dateTimeTransaction: `${now}000`,
        },
        billing: sandboxAddress,
        shipping: sandboxAddress,
        ...(callback.protocol === 'https:' && { urlIPN: callback.href }),
        render: { typeForm: 'pop-up' },
      },
    },
  };
}
