import type { D1Database } from '../../db/d1-types.ts';
import { getPaymentForStudent } from './payments.service.ts';
import { totalFees } from './enrollment-fees.ts';

export async function simulatorCheckout(
  db: D1Database, student: number, user: number, body: Record<string, unknown>,
) {
  const fail = (message: string, status = 409) => ({ ok: false, status, message }) as const;
  const payment = await getPaymentForStudent(db, student);
  if (body.action === 'start') {
    if (!['YAPE', 'TARJETA'].includes(String(body.method))) return fail('Elige tarjeta o Yape.', 400);
    if (payment.estado === 'APROBADO') return fail('El pago ya está aprobado.');
    const id = crypto.randomUUID();
    const code = String(100000 + crypto.getRandomValues(new Uint32Array(1))[0]! % 900000);
    const expires = Date.now() + 120000;
    const amount = totalFees(payment.tarifas!);
    await db.prepare(`INSERT INTO sesiones_pago_simulado
      (id,estudiante_id,periodo_id,metodo,monto,codigo,vence) VALUES (?,?,?,?,?,?,?)`)
      .bind(id, student, payment.periodoId, String(body.method), amount, code, expires).run();
    return { ok: true, session: { id, code, expires, amount, method: body.method } } as const;
  }
  const session = await db.prepare(`SELECT * FROM sesiones_pago_simulado
    WHERE id=? AND estudiante_id=? AND periodo_id=?`)
    .bind(String(body.sessionId ?? ''), student, payment.periodoId)
    .first<{ id: string; metodo: string; monto: number; codigo: string; vence: number; intentos: number; estado: string }>();
  if (!session) return fail('Sesión de prueba no encontrada.', 404);
  if (session.estado !== 'PENDIENTE') return fail('Esta sesión ya terminó. Consulta tu estado de pago.');
  if (body.action === 'cancel') {
    await db.prepare("UPDATE sesiones_pago_simulado SET estado='CANCELADO' WHERE id=? AND estado='PENDIENTE'")
      .bind(session.id).run();
    return { ok: true, estado: 'CANCELADO' } as const;
  }
  if (body.action !== 'confirm') return fail('Acción inválida.', 400);
  if (session.vence <= Date.now() || session.intentos >= 3) return fail('Código vencido o intentos agotados. Inicia otra prueba.');
  if (session.monto !== totalFees(payment.tarifas!)) return fail('La esquela cambió. Revisa el importe e inicia otra prueba.');
  let declined = false;
  if (session.metodo === 'YAPE') {
    if (!['900000001','900000002'].includes(String(body.phone))) return fail('Usa el celular de prueba 900000001 o 900000002.', 400);
    if (body.code !== session.codigo) {
      await db.prepare("UPDATE sesiones_pago_simulado SET intentos=intentos+1 WHERE id=? AND estado='PENDIENTE'")
        .bind(session.id).run();
      return fail('Código de aprobación incorrecto. Cada sesión admite tres intentos.', 422);
    }
    declined = body.phone === '900000002';
  } else {
    if (!['4111111111111111','4000000000000002'].includes(String(body.card).replace(/\s/g,'')) ||
      body.expiry !== '12/30' || body.cvv !== '123' || body.holder !== 'ALUMNO PRUEBA') {
      return fail('Usa únicamente los datos de tarjeta de prueba indicados.', 400);
    }
    declined = String(body.card).replace(/\s/g,'') === '4000000000000002';
  }
  const state = declined ? 'RECHAZADO' : 'APROBADO';
  const channel = 'SIMULADOR_' + session.metodo;
  const [updated] = await db.batch([
    db.prepare(`UPDATE sesiones_pago_simulado SET estado=? WHERE id=? AND estado='PENDIENTE'
      AND vence>? AND intentos<3 AND EXISTS (
        SELECT 1 FROM pagos WHERE estudiante_id=? AND periodo_id=? AND monto=? AND estado<>'APROBADO')`)
      .bind(state, session.id, Date.now(), student, payment.periodoId, session.monto),
    db.prepare(`UPDATE pagos SET estado=?,pasarela=?,codigo_operacion=?,updated_at=datetime('now')
      WHERE estudiante_id=? AND periodo_id=? AND changes()=1`)
      .bind(state, channel, 'DEMO-' + session.id, student, payment.periodoId),
    db.prepare(`INSERT INTO auditoria (usuario_id,accion,entidad,entidad_id,resultado,detalle_json)
      SELECT ?,'CHECKOUT_SIMULADO','pagos',?,'EXITO',? WHERE changes()=1`)
      .bind(user, String(payment.id), JSON.stringify({ metodo: session.metodo, monto: session.monto, estado: state })),
  ]);
  if (!updated?.meta.changes) return fail('La sesión o el pago cambió. Consulta tu estado antes de reintentar.');
  return { ok: true, estado: state, operation: 'DEMO-' + session.id } as const;
}
