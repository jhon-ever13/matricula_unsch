import type { D1Database } from '../../db/d1-types.ts';

export async function recordAudit(
  db: D1Database,
  params: {
    usuarioId: number | null;
    accion: string;
    entidad: string;
    entidadId?: string | null;
    resultado: 'EXITO' | 'RECHAZO' | 'ERROR';
    detalle?: Record<string, unknown>;
    ipOrigen?: string;
  },
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO auditoria (usuario_id, accion, entidad, entidad_id, resultado, detalle_json, ip_origen)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      params.usuarioId,
      params.accion,
      params.entidad,
      params.entidadId ?? null,
      params.resultado,
      JSON.stringify(params.detalle ?? {}),
      params.ipOrigen ?? '127.0.0.1',
    )
    .run();
}
