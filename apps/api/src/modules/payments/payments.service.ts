import type { D1Database } from '../../db/d1-types.ts';
import type { PaymentRecord, PaymentStatus } from '../../shared.ts';
import { recordAudit } from '../audit/audit.service.ts';
import { getActivePeriod } from '../catalog/offerings.service.ts';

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
): Promise<PaymentRecord> {
  const period = await getActivePeriod(db);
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

  if (existing) return mapPaymentRow(existing);

  const codigoOp = `BN-${period.codigo}-${String(estudianteId).padStart(6, '0')}`;
  await db
    .prepare(
      `INSERT INTO pagos (estudiante_id, periodo_id, codigo_operacion, concepto, monto, estado, pasarela)
       VALUES (?, ?, ?, 'Derecho de Matrícula Regular Pregrado 2025-I', 120.00, 'PENDIENTE', 'SIMULADOR_BN_IZIPAY')`,
    )
    .bind(estudianteId, period.id, codigoOp)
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
  return mapPaymentRow(created);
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
    await getPaymentForStudent(db, params.estudianteId);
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

    return getPaymentForStudent(db, params.estudianteId);
  }
}

/**
 * Adaptador preparado para integracion futura con Izipay Sandbox.
 * Requiere credenciales oficiales de comercio y verificacion de firma HMAC-SHA256.
 */
export class IzipaySandboxAdapter implements PaymentGatewayPort {
  readonly adapterName = 'IZIPAY_SANDBOX';
  private fallback = new SimulatorPaymentAdapter();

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
    return this.fallback.setPaymentStatus(db, {
      ...params,
      pasarela: this.adapterName,
    });
  }
}

export function resolvePaymentAdapter(mode = 'SIMULATOR'): PaymentGatewayPort {
  return mode.toUpperCase() === 'IZIPAY_SANDBOX'
    ? new IzipaySandboxAdapter()
    : new SimulatorPaymentAdapter();
}
