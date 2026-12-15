// Formulario compartido por React y la versión de desarrollo rápido.
export function mountPaymentSimulator(host, { request, amount, onPaid }) {
  let session = null;
  let method = 'YAPE';
  let busy = false;
  let message = '';
  let result = null;
  let disposed = false;
  const safe = value => String(value).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const field = 'class="mt-1 w-full rounded-lg border border-surface-border bg-surface-container-low px-3 py-2 text-sm"';
  const button = 'class="rounded-lg bg-primary-container text-white px-4 py-2 font-bold disabled:opacity-50"';
  const timer = setInterval(() => {
    const clock = host.querySelector('[data-clock]');
    if (clock && session) {
      const seconds = Math.max(0, Math.ceil((session.expires - Date.now()) / 1000));
      clock.textContent = seconds ? 'Vence en ' + seconds + ' s' : 'Código vencido. Inicia otra prueba.';
    }
  }, 1000);
  function render() {
    if (disposed) return;
    host.innerHTML = `<section aria-label="Pago de prueba" class="mt-5 rounded-xl border border-surface-border p-4 flex flex-col gap-4">
      <div><h2 class="font-bold text-lg">Pagar matrícula</h2>
      <p class="text-sm text-text-muted">Simulación sin cobros. Utiliza solo los datos de prueba que aparecen aquí.</p></div>
      <strong class="text-xl">S/ ${Number(session?.amount ?? amount).toFixed(2)}</strong>
      <div class="flex gap-2" role="group" aria-label="Método de pago">
        <button type="button" data-method="YAPE" aria-pressed="${method === 'YAPE'}" ${session || busy ? 'disabled' : ''} ${button}>Yape</button>
        <button type="button" data-method="TARJETA" aria-pressed="${method === 'TARJETA'}" ${session || busy ? 'disabled' : ''} ${button}>Tarjeta</button>
      </div>
      ${result ? `<div role="status"><strong>${result.estado === 'APROBADO' ? 'Pago de prueba aprobado' : result.estado === 'CANCELADO' ? 'Pago cancelado' : 'Pago rechazado'}</strong>
        <p>${result.operation ? 'Operación ' + safe(result.operation) : 'Tu matrícula aún no está confirmada.'}</p></div>
        ${result.estado !== 'APROBADO' ? '<button type="button" data-retry ' + button + '>Volver a intentar</button>' : ''}`
        : !session ? `<p class="text-sm">${method === 'YAPE'
          ? 'Ingresa un celular de prueba y un código de aprobación generado en este simulador.'
          : 'Completa los datos de la tarjeta de prueba y revisa el importe antes de pagar.'}</p>
          <button type="button" data-start ${busy ? 'disabled' : ''} ${button}>${busy ? 'Preparando…' : 'Continuar con ' + (method === 'YAPE' ? 'Yape' : 'tarjeta')}</button>`
        : `<form data-checkout class="flex flex-col gap-3" autocomplete="off">
          <fieldset class="flex flex-col gap-3" ${busy ? 'disabled' : ''}>
          ${method === 'YAPE' ? `<label class="text-sm font-semibold">Celular de prueba
            <input name="phone" inputmode="numeric" type="tel" pattern="90000000[12]" maxlength="9" required placeholder="900000001" ${field}></label>
            <div class="rounded-lg bg-surface-container-low p-3 text-sm">
              <strong>Aprobar compras · Aplicación de prueba</strong>
              <p>Genera aquí tu código. Para esta simulación no necesitas abrir Yape.</p>
              <button type="button" data-code ${button}>Mostrar código de prueba</button>
              <p data-demo-code class="text-2xl font-bold tracking-widest" data-testid="demo-yape-code"></p>
              <p data-clock>Válido por dos minutos y una sola operación.</p>
            </div>
            <label class="text-sm font-semibold">Código de aprobación de prueba
              <input name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required ${field}></label>
            <p class="text-xs text-text-muted">900000001 aprueba la prueba. 900000002 simula saldo insuficiente. No ingreses tu clave ni un código real de Yape.</p>`
          : `<p class="text-sm">Datos de prueba · 4111 1111 1111 1111 aprueba. 4000 0000 0000 0002 rechaza. Titular ALUMNO PRUEBA, vencimiento 12/30, CVV 123.</p>
            <label class="text-sm font-semibold">Número de tarjeta de prueba
              <input name="card" inputmode="numeric" required pattern="[0-9 ]{16,19}" maxlength="19" placeholder="4111 1111 1111 1111" ${field}></label>
            <label class="text-sm font-semibold">Titular de prueba<input name="holder" required pattern="ALUMNO PRUEBA" placeholder="ALUMNO PRUEBA" ${field}></label>
            <div class="grid grid-cols-2 gap-3">
              <label class="text-sm font-semibold">Vencimiento<input name="expiry" required pattern="12/30" maxlength="5" placeholder="12/30" ${field}></label>
              <label class="text-sm font-semibold">CVV de prueba<input name="cvv" type="password" inputmode="numeric" required pattern="123" maxlength="3" placeholder="123" ${field}></label>
            </div>`}
          <button type="submit" data-testid="pay-demo-confirm" ${button}>${busy ? 'Procesando pago…' : 'Pagar S/ ' + session.amount.toFixed(2)}</button>
          <button type="button" data-cancel class="rounded-lg border border-surface-border px-4 py-2">Cancelar pago</button>
          </fieldset>
        </form>`}
      <p data-error role="alert" class="text-sm text-state-danger">${safe(message)}</p>
    </section>`;
    host.querySelectorAll('[data-method]').forEach(b => b.onclick = () => { method = b.dataset.method; message = ''; result = null; render(); });
    host.querySelector('[data-retry]')?.addEventListener('click', () => { result = null; session = null; message = ''; render(); });
    host.querySelector('[data-start]')?.addEventListener('click', async () => {
      busy = true; message = ''; render();
      try {
        const response = await request({ action: 'start', method });
        session = response.session;
      } catch (err) { message = err.message; }
      finally { busy = false; render(); }
    });
    host.querySelector('[data-code]')?.addEventListener('click', () => {
      host.querySelector('[data-demo-code]').textContent = session.expires > Date.now() ? session.code : 'Vencido';
    });
    async function finish(action, fields = {}) {
      if (busy) return;
      busy = true;
      message = '';
      const form = host.querySelector('fieldset');
      if (form) form.disabled = true;
      const submit = host.querySelector('[type="submit"]');
      if (submit && action === 'confirm') submit.textContent = 'Procesando pago…';
      try {
        result = await request({ action, sessionId: session.id, ...fields });
        session = null;
        if (result.estado === 'APROBADO' || result.estado === 'RECHAZADO') await onPaid(result);
      } catch (err) { message = err.message; }
      finally { busy = false; render(); }
    }
    host.querySelector('[data-cancel]')?.addEventListener('click', () => finish('cancel'));
    host.querySelector('[data-checkout]')?.addEventListener('submit', e => {
      e.preventDefault();
      const fields = Object.fromEntries(new FormData(e.currentTarget));
      // Admitir solo los valores sintéticos. Datos reales nunca salen del formulario.
      if (method === 'YAPE' && !['900000001','900000002'].includes(fields.phone) ||
        method === 'TARJETA' && (!['4111111111111111','4000000000000002'].includes(fields.card.replace(/\s/g,'')) ||
          fields.holder !== 'ALUMNO PRUEBA' || fields.expiry !== '12/30' || fields.cvv !== '123')) {
        host.querySelector('[data-error]').textContent = 'Usa únicamente los datos de prueba indicados.';
        return;
      }
      void finish('confirm', fields);
    });
  }
  render();
  return () => { disposed = true; clearInterval(timer); host.replaceChildren(); };
}
