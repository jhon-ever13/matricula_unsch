import type { D1Database, Env } from '../../db/d1-types.ts';

const DISPATCH_LEASE_SECONDS = 60;

export function prepareReceiptArchive(db: D1Database, verificationCode: string) {
  return db.prepare(
    `INSERT INTO cola_constancias (matricula_id)
     SELECT id FROM matriculas WHERE codigo_verificacion = ? AND estado = 'CONFIRMADA'`,
  ).bind(verificationCode);
}

export async function dispatchReceiptArchive(env: Env, enrollmentId: number): Promise<void> {
  const queue = env.RECEIPT_QUEUE;
  if (!queue || !env.RECEIPT_ARCHIVE) return;
  try {
    const claimed = await env.DB.prepare(
      `UPDATE cola_constancias
       SET siguiente_envio = unixepoch('now') + ?
       WHERE matricula_id = ? AND enviado_at IS NULL AND archivado_at IS NULL
         AND siguiente_envio <= unixepoch('now')
       RETURNING matricula_id`,
    ).bind(DISPATCH_LEASE_SECONDS, enrollmentId).first<number>('matricula_id');
    if (claimed === null) return;

    await queue.send({ version: 1, matriculaId: enrollmentId });
    await env.DB.prepare(
      'UPDATE cola_constancias SET enviado_at = datetime(\'now\') WHERE matricula_id = ?',
    ).bind(enrollmentId).run();
  } catch {
    console.warn(JSON.stringify({ event: 'receipt_archive_dispatch_failed', enrollmentId }));
  }
}

export async function retryPendingReceiptArchives(env: Env): Promise<void> {
  if (!env.RECEIPT_QUEUE || !env.RECEIPT_ARCHIVE) return;
  const pending = await env.DB.prepare(
    `SELECT matricula_id FROM cola_constancias
     WHERE enviado_at IS NULL AND archivado_at IS NULL AND siguiente_envio <= unixepoch('now')
     ORDER BY siguiente_envio, matricula_id LIMIT 20`,
  ).all<{ matricula_id: number }>();
  for (const row of pending.results) await dispatchReceiptArchive(env, row.matricula_id);
}

export async function archiveReceipt(env: Env, enrollmentId: number): Promise<void> {
  const bucket = env.RECEIPT_ARCHIVE;
  if (!bucket) throw new Error('Falta el almacén privado de constancias.');
  const pending = await env.DB.prepare(
    `SELECT m.constancia_json FROM cola_constancias q
     JOIN matriculas m ON m.id = q.matricula_id
     WHERE q.matricula_id = ? AND q.archivado_at IS NULL
       AND m.estado = 'CONFIRMADA' AND m.constancia_json IS NOT NULL`,
  ).bind(enrollmentId).first<{ constancia_json: string }>();
  if (!pending) return;

  const receipt = JSON.stringify({ ...JSON.parse(pending.constancia_json), matriculaId: enrollmentId });
  await bucket.put(`constancias/v1/${enrollmentId}.json`, receipt, {
    onlyIf: new Headers({ 'If-None-Match': '*' }),
    httpMetadata: { contentType: 'application/json', cacheControl: 'private, no-store' },
  });
  await env.DB.prepare(
    'UPDATE cola_constancias SET archivado_at = datetime(\'now\') WHERE matricula_id = ? AND archivado_at IS NULL',
  ).bind(enrollmentId).run();
}
