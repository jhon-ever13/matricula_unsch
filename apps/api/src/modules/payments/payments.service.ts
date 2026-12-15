import { enrollmentFees, totalFees } from './enrollment-fees.ts';
import type { D1Database } from '../../db/d1-types.ts';
import type { PaymentRecord, PaymentStatus } from '../../shared.ts';
import { recordAudit } from '../audit/audit.service.ts';
import { verifyHmacSha256Hex } from '../auth/crypto.ts';
import { getActivePeriod, getCurrentOrLatestPeriod } from '../catalog/offerings.service.ts';

export interface PaymentGatewayPort {
  readonly adapterName: string;
  setPaymentStatus(
    db: D1Database,
    params: {
      estudianteId: number;
      usuarioId: number;
      periodoId: number;
      estado: PaymentStatus;
      pasarela?: string;
      clientIp: string;
    },
  ): Promise<PaymentRecord>;
}

interface PaymentRow {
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
}

function mapPaymentRow(row: PaymentRow): PaymentRecord {
  return {
    id: row.id,
    estudianteId: row.estudiante_id,
    periodoId: row.periodo_id,
    periodoCodigo: row.periodo_codigo,
    codigoOperacion: row.codigo_operacion,
    concepto: row.concepto,
    monto: row.monto,
    estado: row.estado,
    pasarela: row.pasarela,
    updatedAt: row.updated_at,
  };
}

export async function getPaymentForStudent(
  db: D1Database,
  estudianteId: number,
  periodoId?: number,
): Promise<PaymentRecord> {
  const period = periodoId === undefined
    ? await getCurrentOrLatestPeriod(db)
    : await db.prepare('SELECT id, codigo FROM periodos_academicos WHERE id = ?')
        .bind(periodoId).first<{ id: number; codigo: string }>();
  if (!period) throw new Error('No existe un periodo académico para consultar el pago.');
  const existing = await db
    .prepare(
      `SELECT p.id, p.estudiante_id, p.periodo_id, pa.codigo AS periodo_codigo,
              p.codigo_operacion, p.concepto, p.monto, p.estado, p.pasarela, p.updated_at
       FROM pagos p
       JOIN periodos_academicos pa ON pa.id = p.periodo_id
       WHERE p.estudiante_id = ? AND p.periodo_id = ?
       LIMIT 1`,
    )
    .bind(estudianteId, period.id)
    .first<PaymentRow>();

  const tarifas = await enrollmentFees(db, estudianteId, period.id);
  const amount = totalFees(tarifas);
  if (existing && (existing.monto === amount || existing.estado === 'APROBADO')) {
    return { ...mapPaymentRow(existing), tarifas };
  }

  const codigoOp = `BN-${period.codigo}-${String(estudianteId).padStart(6, '0')}`;
  await db
    .prepare(
      `INSERT INTO pagos (estudiante_id, periodo_id, codigo_operacion, concepto, monto, estado, pasarela)
       VALUES (?, ?, ?, ?, ?, 'PENDIENTE', 'SIMULADOR_BN_IZIPAY')
       ON CONFLICT(estudiante_id, periodo_id) DO UPDATE SET monto = excluded.monto, updated_at = datetime('now')
       WHERE pagos.estado <> 'APROBADO' AND NOT EXISTS (
         SELECT 1 FROM ordenes_pago o WHERE o.estudiante_id = pagos.estudiante_id AND o.periodo_id = pagos.periodo_id
           AND o.estado = 'PENDIENTE' AND o.transaccion_id IS NOT NULL
       )`,
    )
    .bind(estudianteId, period.id, codigoOp, `Derecho de Matrícula Regular Pregrado ${period.codigo}`, amount)
    .run();

  const created = await db
    .prepare(
      `SELECT p.id, p.estudiante_id, p.periodo_id, pa.codigo AS periodo_codigo,
              p.codigo_operacion, p.concepto, p.monto, p.estado, p.pasarela, p.updated_at
       FROM pagos p
       JOIN periodos_academicos pa ON pa.id = p.periodo_id
       WHERE p.estudiante_id = ? AND p.periodo_id = ?
       LIMIT 1`,
    )
    .bind(estudianteId, period.id)
    .first<PaymentRow>();

  if (!created) {
    throw new Error('No se pudo inicializar el registro de pago.');
  }
  return { ...mapPaymentRow(created), tarifas };
}

export async function getEnrollmentPaymentStatus(
  db: D1Database,
  estudianteId: number,
  periodoId: number,
  mode?: string,
): Promise<PaymentStatus> {
  if (mode?.toUpperCase() === 'SIMULATOR') {
    return (await getPaymentForStudent(db, estudianteId, periodoId)).estado;
  }

  const verifiedOrder = await db.prepare(
    `SELECT CASE WHEN firma_verificada = 1 THEN estado ELSE 'PENDIENTE' END AS estado
     FROM ordenes_pago
     WHERE estudiante_id = ? AND periodo_id = ? AND ambiente = 'IZIPAY_SANDBOX'
     ORDER BY CASE WHEN estado = 'APROBADO' AND firma_verificada = 1 THEN 0 ELSE 1 END, id DESC
     LIMIT 1`,
  ).bind(estudianteId, periodoId).first<{ estado: PaymentStatus }>();
  return verifiedOrder?.estado ?? 'PENDIENTE';
}

export class SimulatorPaymentAdapter implements PaymentGatewayPort {
  readonly adapterName = 'SIMULADOR_BN_IZIPAY';

  async setPaymentStatus(
    db: D1Database,
    params: {
      estudianteId: number;
      usuarioId: number;
      periodoId: number;
      estado: PaymentStatus;
      pasarela?: string;
      clientIp: string;
    },
  ): Promise<PaymentRecord> {
    await getPaymentForStudent(db, params.estudianteId, params.periodoId);
    const pasarela = params.pasarela ?? this.adapterName;

    await db
      .prepare(
        `UPDATE pagos
         SET estado = ?, pasarela = ?, updated_at = datetime('now')
         WHERE estudiante_id = ? AND periodo_id = ?`,
      )
      .bind(params.estado, pasarela, params.estudianteId, params.periodoId)
      .run();

    await recordAudit(db, {
      usuarioId: params.usuarioId,
      accion: 'SIMULAR_PAGO',
      entidad: 'pagos',
      entidadId: `${params.estudianteId}:${params.periodoId}`,
      resultado: 'EXITO',
      detalle: { estado: params.estado, pasarela },
      ipOrigen: params.clientIp,
    });

    return getPaymentForStudent(db, params.estudianteId, params.periodoId);
  }
}

export interface PaymentOrderRecord {
  id: number;
  orderNumber: string;
  estudianteId: number;
  periodoId: number;
  monto: number;
  moneda: string;
  ambiente: 'SIMULATOR' | 'IZIPAY_SANDBOX';
  estado: PaymentStatus;
  transaccionId: string | null;
  comercioId: string | null;
  firmaVerificada: boolean;
  rawStatus: string | null;
  createdAt: string;
  updatedAt: string;
}

interface PaymentOrderRow {
  id: number;
  order_number: string;
  estudiante_id: number;
  periodo_id: number;
  monto: number;
  moneda: string;
  ambiente: 'SIMULATOR' | 'IZIPAY_SANDBOX';
  estado: PaymentStatus;
  transaccion_id: string | null;
  comercio_id: string | null;
  firma_verificada: number;
  raw_status: string | null;
  created_at: string;
  updated_at: string;
}

function mapOrderRow(row: PaymentOrderRow): PaymentOrderRecord {
  return {
    id: row.id,
    orderNumber: row.order_number,
    estudianteId: row.estudiante_id,
    periodoId: row.periodo_id,
    monto: row.monto,
    moneda: row.moneda,
    ambiente: row.ambiente,
    estado: row.estado,
    transaccionId: row.transaccion_id,
    comercioId: row.comercio_id,
    firmaVerificada: row.firma_verificada === 1,
    rawStatus: row.raw_status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export const DEFAULT_IZIPAY_SANDBOX_MERCHANT = '4001834';

export function newIzipayOrderNumber(): string {
  return `MAT${crypto.randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()}`;
}

export function buildIzipaySignatureMessage(params: {
  orderNumber: string;
  transactionId: string;
  merchantCode: string;
  amount: number;
  currency: string;
  status: string;
}): string {
  return [
    params.orderNumber,
    params.transactionId,
    params.merchantCode,
    params.amount.toFixed(2),
    params.currency.toUpperCase(),
    params.status.toUpperCase(),
  ].join('|');
}

export async function createPaymentOrder(
  db: D1Database,
  params: {
    estudianteId: number;
    usuarioId: number;
    mode?: string;
    merchantCode?: string;
    publicKey?: string;
    clientIp: string;
  },
): Promise<{
  order: PaymentOrderRecord;
  checkout: {
    environment: 'SIMULATOR' | 'IZIPAY_SANDBOX';
    merchantCode: string;
    publicKey: string;
    orderNumber: string;
    amount: string;
    currency: string;
  };
}> {
  const period = await getActivePeriod(db);
  const payment = await getPaymentForStudent(db, params.estudianteId, period.id);
  const amount = totalFees(payment.tarifas!);
  const ambiente: 'SIMULATOR' | 'IZIPAY_SANDBOX' =
    (params.mode ?? 'SIMULATOR').toUpperCase() === 'IZIPAY_SANDBOX'
      ? 'IZIPAY_SANDBOX'
      : 'SIMULATOR';
  const merchantCode = params.merchantCode || DEFAULT_IZIPAY_SANDBOX_MERCHANT;
  const publicKey = params.publicKey ?? '';
  const orderNumber = ambiente === 'IZIPAY_SANDBOX'
    ? newIzipayOrderNumber()
    : `ORD-${period.codigo}-${params.estudianteId}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

  await db
    .prepare(
      `INSERT INTO ordenes_pago (order_number, estudiante_id, periodo_id, monto, moneda, ambiente, estado, comercio_id)
       SELECT ?, ?, ?, ?, 'PEN', ?, 'PENDIENTE', ?
       WHERE NOT EXISTS (
         SELECT 1 FROM ordenes_pago WHERE estudiante_id = ? AND periodo_id = ?
           AND ambiente = ? AND estado IN ('PENDIENTE', 'APROBADO')
       )`,
    )
    .bind(orderNumber, params.estudianteId, period.id, amount, ambiente, merchantCode,
      params.estudianteId, period.id, ambiente)
    .run();

  // Una orden aún sin token puede reflejar un nuevo borrador. Nunca cambiar una transacción iniciada.
  await db.prepare(`UPDATE ordenes_pago SET monto = ? WHERE estudiante_id = ? AND periodo_id = ?
    AND ambiente = ? AND estado = 'PENDIENTE' AND transaccion_id IS NULL AND firma_verificada = 0 AND monto <> ?`)
    .bind(amount, params.estudianteId, period.id, ambiente, amount).run();
  const row = await db
    .prepare(`SELECT * FROM ordenes_pago WHERE estudiante_id = ? AND periodo_id = ?
      AND ambiente = ? AND (order_number = ? OR estado IN ('PENDIENTE', 'APROBADO'))
      ORDER BY CASE WHEN estado = 'APROBADO' THEN 0 ELSE 1 END, id DESC LIMIT 1`)
    .bind(params.estudianteId, period.id, ambiente, orderNumber)
    .first<PaymentOrderRow>();

  if (!row) {
    throw new Error('No se pudo crear la orden de pago.');
  }

  if (row.order_number === orderNumber) {
    await recordAudit(db, {
      usuarioId: params.usuarioId,
      accion: 'CREAR_ORDEN_PAGO',
      entidad: 'ordenes_pago',
      entidadId: orderNumber,
      resultado: 'EXITO',
      detalle: { orderNumber, monto: amount, moneda: 'PEN', ambiente },
      ipOrigen: params.clientIp,
    });
  }

  const order = mapOrderRow(row);
  return {
    order,
    checkout: {
      environment: ambiente,
      merchantCode,
      publicKey,
      orderNumber: order.orderNumber,
      amount: order.monto.toFixed(2),
      currency: order.moneda,
    },
  };
}

export async function getPaymentOrderByIdOrNumber(
  db: D1Database,
  idOrNumber: string,
): Promise<PaymentOrderRecord | null> {
  const isNumeric = /^\d+$/.test(idOrNumber);
  const row = isNumeric
    ? await db
        .prepare('SELECT * FROM ordenes_pago WHERE id = ? LIMIT 1')
        .bind(Number(idOrNumber))
        .first<PaymentOrderRow>()
    : await db
        .prepare('SELECT * FROM ordenes_pago WHERE order_number = ? LIMIT 1')
        .bind(idOrNumber)
        .first<PaymentOrderRow>();

  return row ? mapOrderRow(row) : null;
}

export async function processIzipayResult(
  db: D1Database,
  params: {
    orderNumber: string;
    transactionId: string;
    merchantCode: string;
    amount: number;
    currency: string;
    status: string;
    signature: string;
    signedPayload?: string;
    hashKey?: string;
    mode?: string;
    expectedMerchantCode?: string;
    requireIssuedCheckout?: boolean;
    clientIp: string;
  },
): Promise<
  | {
      ok: true;
      duplicate: boolean;
      indeterminate: boolean;
      order: PaymentOrderRecord;
      payment: PaymentRecord;
    }
  | { ok: false; status: number; code: string; message: string }
> {
  const secret = params.hashKey;
  if (!secret) return { ok: false, status: 503, code: 'PAGO_NO_CONFIGURADO', message: 'Falta configurar la verificación de pagos.' };
  const canonicalMessage = params.signedPayload ?? buildIzipaySignatureMessage({
    orderNumber: params.orderNumber,
    transactionId: params.transactionId,
    merchantCode: params.merchantCode,
    amount: params.amount,
    currency: params.currency,
    status: params.status,
  });

  let signature = params.signature;
  if (params.signedPayload) {
    try {
      signature = Array.from(atob(signature), (char) => char.charCodeAt(0).toString(16).padStart(2, '0')).join('');
    } catch {
      signature = '';
    }
  }
  const validSig = await verifyHmacSha256Hex(canonicalMessage, signature, secret);
  if (!validSig) {
    await recordAudit(db, {
      usuarioId: null,
      accion: 'VERIFICAR_PAGO_IZIPAY',
      entidad: 'ordenes_pago',
      entidadId: params.orderNumber,
      resultado: 'RECHAZO',
      detalle: { code: 'FIRMA_INVALIDA', transactionId: params.transactionId },
      ipOrigen: params.clientIp,
    });
    return {
      ok: false,
      status: 401,
      code: 'FIRMA_INVALIDA',
      message: 'Firma criptográfica de resultado Izipay inválida.',
    };
  }

  const orderRow = await db
    .prepare('SELECT * FROM ordenes_pago WHERE order_number = ? LIMIT 1')
    .bind(params.orderNumber)
    .first<PaymentOrderRow>();

  if (!orderRow) {
    return {
      ok: false,
      status: 404,
      code: 'ORDEN_NO_ENCONTRADA',
      message: 'La orden de pago indicada no existe.',
    };
  }
  if (params.mode?.toUpperCase() !== 'SIMULATOR' && orderRow.ambiente !== 'IZIPAY_SANDBOX') {
    return { ok: false, status: 422, code: 'AMBIENTE_ORDEN_INVALIDO', message: 'La orden pertenece a otro ambiente de pago.' };
  }

  const expectedMerchant = params.expectedMerchantCode || orderRow.comercio_id || DEFAULT_IZIPAY_SANDBOX_MERCHANT;
  if (
    params.merchantCode !== expectedMerchant ||
    (orderRow.comercio_id !== null && params.merchantCode !== orderRow.comercio_id) ||
    params.currency.toUpperCase() !== orderRow.moneda.toUpperCase() ||
    Math.abs(params.amount - orderRow.monto) > 0.009
  ) {
    await recordAudit(db, {
      usuarioId: null,
      accion: 'VERIFICAR_PAGO_IZIPAY',
      entidad: 'ordenes_pago',
      entidadId: params.orderNumber,
      resultado: 'RECHAZO',
      detalle: {
        code: 'DISCREPANCIA_ORDEN',
        receivedAmount: params.amount,
        expectedAmount: orderRow.monto,
        receivedCurrency: params.currency,
      },
      ipOrigen: params.clientIp,
    });
    return {
      ok: false,
      status: 400,
      code: 'DISCREPANCIA_ORDEN',
      message: 'El comercio, moneda o importe reportado no coincide con la orden registrada.',
    };
  }

  if ((orderRow.transaccion_id !== null && orderRow.transaccion_id !== params.transactionId) ||
    (params.requireIssuedCheckout && orderRow.transaccion_id === null)) {
    return { ok: false, status: 409, code: 'TRANSACCION_INCONSISTENTE', message: 'El resultado corresponde a otra transacción.' };
  }

  // Idempotencia: un resultado duplicado conserva el estado ya consolidado.
  if (orderRow.estado !== 'PENDIENTE') {
    const payment = await getPaymentForStudent(db, orderRow.estudiante_id, orderRow.periodo_id);
    return {
      ok: true,
      duplicate: true,
      indeterminate: false,
      order: mapOrderRow(orderRow),
      payment,
    };
  }

  const normalized = params.status.trim().toUpperCase();
  let nextStatus: PaymentStatus = 'PENDIENTE';
  let indeterminate = false;
  if (['AUTHORIZED', 'PAID', 'APROBADO', '00'].includes(normalized)) {
    nextStatus = 'APROBADO';
  } else if (['DECLINED', 'REFUSED', 'RECHAZADO', 'FAILED', '05', '51', '54', 'RS', 'RP'].includes(normalized)) {
    nextStatus = 'RECHAZADO';
  } else {
    // CU-03 4.F: 021, COMMUNICATION_ERROR o desenlace indeterminado mantiene PENDIENTE
    nextStatus = 'PENDIENTE';
    indeterminate = true;
  }

  await getPaymentForStudent(db, orderRow.estudiante_id, orderRow.periodo_id);
  const matchingPendingOrder = `SELECT 1 FROM ordenes_pago
    WHERE id = ? AND estado = 'PENDIENTE'
      AND (transaccion_id IS NULL OR transaccion_id = ?)`;
  const result = await db.batch([
    db.prepare(
      `UPDATE pagos SET estado = ?, pasarela = ?, updated_at = datetime('now')
       WHERE estudiante_id = ? AND periodo_id = ? AND ? <> 'PENDIENTE'
         AND (estado <> 'APROBADO' OR ? = 'APROBADO') AND EXISTS (${matchingPendingOrder})`,
    ).bind(nextStatus, orderRow.ambiente, orderRow.estudiante_id, orderRow.periodo_id,
      nextStatus, nextStatus, orderRow.id, params.transactionId),
    db.prepare(
      `INSERT INTO auditoria (accion, entidad, entidad_id, resultado, detalle_json, ip_origen)
       SELECT 'VERIFICAR_PAGO_IZIPAY', 'ordenes_pago', ?, 'EXITO', ?, ?
       WHERE EXISTS (${matchingPendingOrder})`,
    ).bind(params.orderNumber, JSON.stringify({
      orderNumber: params.orderNumber,
      transactionId: params.transactionId,
      rawStatus: normalized,
      estadoResultante: nextStatus,
      indeterminate,
    }), params.clientIp, orderRow.id, params.transactionId),
    db.prepare(
      `UPDATE ordenes_pago
       SET estado = ?, transaccion_id = ?, firma_verificada = 1, raw_status = ?, updated_at = datetime('now')
       WHERE EXISTS (${matchingPendingOrder}) AND id = ?`,
    ).bind(nextStatus, params.transactionId, normalized, orderRow.id, params.transactionId, orderRow.id),
  ]);
  const updatedOrder = await getPaymentOrderByIdOrNumber(db, params.orderNumber);
  if (!updatedOrder) throw new Error('La orden de pago dejó de estar disponible.');
  if (updatedOrder.estado === 'PENDIENTE' && updatedOrder.transaccionId !== params.transactionId) {
    return { ok: false, status: 409, code: 'TRANSACCION_INCONSISTENTE', message: 'El resultado corresponde a otra transacción.' };
  }

  const payment = await getPaymentForStudent(db, orderRow.estudiante_id, orderRow.periodo_id);
  return {
    ok: true,
    duplicate: result[2]?.meta.changes === 0,
    indeterminate: updatedOrder.estado === 'PENDIENTE',
    order: updatedOrder,
    payment,
  };
}

export async function reconcilePaymentOrderAdmin(
  db: D1Database,
  params: {
    usuarioId: number;
    idOrNumber: string;
    clientIp: string;
  },
): Promise<
  | { ok: true; order: PaymentOrderRecord; message: string }
  | { ok: false; status: number; code: string; message: string }
> {
  const order = await getPaymentOrderByIdOrNumber(db, params.idOrNumber);
  if (!order) {
    return { ok: false, status: 404, code: 'ORDEN_NO_ENCONTRADA', message: 'Orden de pago no encontrada.' };
  }

  await recordAudit(db, {
    usuarioId: params.usuarioId,
    accion: 'CONCILIAR_ORDEN_PAGO',
    entidad: 'ordenes_pago',
    entidadId: order.orderNumber,
    resultado: 'EXITO',
    detalle: {
      orderNumber: order.orderNumber,
      estadoPersistido: order.estado,
      firmaVerificada: order.firmaVerificada,
      ambiente: order.ambiente,
    },
    ipOrigen: params.clientIp,
  });

  return {
    ok: true,
    order,
    message:
      order.estado === 'APROBADO'
        ? 'La orden ya cuenta con aprobación verificada y persistida.'
        : 'Conciliación auditada. La aprobación en Sandbox solo se aplica tras recibir resultado autenticado de Izipay.',
  };
}
