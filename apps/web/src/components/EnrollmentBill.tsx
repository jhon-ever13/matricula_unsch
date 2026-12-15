import type { OfferingSection, PaymentRecord } from '../shared.ts';

export function billItems(payment: PaymentRecord, sections?: OfferingSection[]) {
  return (payment.tarifas ?? []).filter(fee => !fee.cursoId || (sections
    ? sections.some(section => section.cursoId === fee.cursoId) : fee.enBorrador));
}

export function billTotal(payment: PaymentRecord, sections?: OfferingSection[]) {
  return payment.tarifas ? billItems(payment, sections).reduce((sum, f) => sum + f.centimos, 0) / 100 : payment.monto;
}

export function EnrollmentBill({ payment, sections }: { payment: PaymentRecord; sections?: OfferingSection[] }) {
  const items = billItems(payment, sections);
  const total = billTotal(payment, sections);
  const approved = payment.estado === 'APROBADO';
  const mismatch = approved && payment.monto !== total;
  return (
    <section aria-label="Esquela de pago" className="p-4 rounded-xl border border-surface-border bg-surface-container-lowest text-sm">
      <div className="flex flex-wrap justify-between items-center gap-2">
        <h2 className="font-bold">Esquela de pago · {payment.periodoCodigo}</h2>
        <strong className="text-primary text-lg tabular-nums" aria-live="polite">
          {approved ? 'Pagado' : 'Total a pagar'} S/ {(approved ? payment.monto : total).toFixed(2)}
        </strong>
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-1 my-2">
        {items.map(fee => <span key={fee.concepto}>{fee.concepto} <b>S/ {(fee.centimos / 100).toFixed(2)}</b></span>)}
      </div>
      {mismatch && <p role="alert">La selección suma S/ {total.toFixed(2)}. Revisa los cursos o consulta a OTI antes de confirmar. No vuelvas a pagar.</p>}
      <p className="text-xs text-text-muted">
        TUPA UNSCH 2026 · Primera profesión. Carné S/ 17.70 solo con autorización. Sin cargo por índice bajo hasta verificar la tarifa.
      </p>
    </section>
  );
}
