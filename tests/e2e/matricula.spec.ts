import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { PDFDocument } from 'pdf-lib';

test.describe('Flujos E2E del Sistema de Matrícula UNSCH', () => {
  test('Acceso, oferta por paridad, cupo y confirmación con horarios superpuestos', async ({
    page,
  }, testInfo) => {
    async function checkPdf(kind: 'Proforma' | 'Ficha') {
      const pending = page.waitForEvent('download');
      await page.getByRole('button', { name: new RegExp('Descargar ' + kind, 'i') }).click();
      const file = await pending;
      expect(file.suggestedFilename()).toBe(`${kind}-de-matricula-2025-I.pdf`);
      const path = testInfo.outputPath(file.suggestedFilename());
      await file.saveAs(path);
      const pdf = await PDFDocument.load(await readFile(path));
      expect(pdf.getTitle()).toBe(`${kind} de matrícula`);
      expect(pdf.getPageCount()).toBe(1);
    }
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/');
    await expect(page.getByText('Portal de Matrícula y Servicios Académicos')).toBeVisible();
    await expect(page.locator('#unsch-user')).toHaveValue('');
    await expect(page.locator('#unsch-pass')).toHaveValue('');
    await expect(page.locator('#cronograma').getByRole('heading', { name: /Turnos de matrícula/ })).toBeVisible();
    await expect(page.locator('#cronograma time[datetime="2025-03-17T08:00:00-05:00"]').first()).toContainText('08:00');

    // Escenario 1: Login estudiante regular (27220452 - EPIS 27 ingreso 2022)
    await page.locator('#unsch-user').fill('27220452');
    await page.locator('#unsch-pass').fill('Unsch2025!');
    await page.getByRole('button', { name: /Ingresar al Sistema/i }).click();

    await expect(page).toHaveURL(/\/estudiante/);
    await expect(page.getByRole('heading', { name: 'Jhon Quispe Huamán' })).toBeVisible();
    await expect(page.getByText('3 cursos · 12 créditos aprobados')).toBeVisible();

    await page.getByText('Ir a Matricularme', { exact: true }).click();
    await expect(page).toHaveURL(/\/matricula/);

    // IS-486 corresponde a un ciclo par y queda fuera de la oferta de 2025-I.
    await expect(page.getByTestId('select-section-IS-486-A')).toHaveCount(0);
    await expect(page.getByTestId('course-card-IS-487')).toContainText('Requiere 85 créditos aprobados. Tienes 12.');
    await expect(page.getByTestId('select-section-IS-487-A')).toBeDisabled();

    // Escenario 5: Seccion IS-489 B agotada (0/20) bloqueada
    await expect(page.getByTestId('select-section-IS-489-B')).toBeDisabled();
    await expect(page.getByRole('button', { name: /Descargar proforma/ })).toBeDisabled();
    await expect(page.getByRole('button', { name: /Descargar ficha/ })).toHaveCount(0);

    // IS-483 A e IS-481 A se superponen el lunes.
    await page.getByTestId('select-section-IS-483-A').click();
    await page.getByTestId('select-section-IS-481-A').click();
    await page.getByTestId('select-section-DE-481-U').click();
    await expect(page.getByRole('button', { name: /Confirmar Matrícula/i })).toBeEnabled();
    await checkPdf('Proforma');

    // Escenario 2 y 8: Confirmar matricula y visualizar constancia oficial
    await page.getByRole('button', { name: /Confirmar Matrícula/i }).click();
    const autoDownload = page.waitForEvent('download');
    await page.getByTestId('confirm-enrollment-final').click();
    expect((await autoDownload).suggestedFilename()).toBe('Ficha-de-matricula-2025-I.pdf');

    await expect(page).toHaveURL(/\/constancia/);
    await expect(page.getByTestId('receipt-verification-code')).toContainText('MAT-2025-I-27220452');
    await expect(page.getByRole('row').filter({ hasText: 'IS-481' }).getByRole('cell', { name: 'A', exact: true })).toBeVisible();
    await checkPdf('Ficha');
  });

  test('Escenario 7: Pago pendiente bloquea matricula; simular pago aprobado habilita el flujo', async ({
    page,
  }) => {
    await page.goto('/');
    await page.locator('#unsch-user').fill('27220890');
    await page.locator('#unsch-pass').fill('Unsch2025!');
    await page.getByRole('button', { name: /Ingresar al Sistema/i }).click();

    await expect(page).toHaveURL(/\/estudiante/);
    await page.getByText('Ir a Matricularme', { exact: true }).click();
    await expect(page.getByLabel('Esquela de pago')).toContainText('Total a pagar S/ 47.00');
    await page.getByTestId('select-section-IS-385-A').click();
    await page.getByRole('button', { name: 'Ir a pagar S/ 47.00' }).click();
    await expect(page.getByLabel('Esquela de pago')).toContainText('Autoseguro');
    await expect(page.getByTestId('payment-status-badge')).toHaveText('PENDIENTE');

    await page.getByRole('button', { name: 'Tarjeta', exact: true }).click();
    await page.getByRole('button', { name: 'Continuar con tarjeta' }).click();
    await page.getByLabel('Número de tarjeta de prueba').fill('4000 0000 0000 0002');
    await page.getByLabel('Titular de prueba').fill('ALUMNO PRUEBA');
    await page.getByLabel('Vencimiento', { exact: true }).fill('12/30');
    await page.getByLabel('CVV de prueba').fill('123');
    await page.getByTestId('pay-demo-confirm').click();
    await expect(page.getByText('Pago rechazado', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Volver a intentar' }).click();
    await page.getByRole('button', { name: 'Yape', exact: true }).click();
    await page.getByRole('button', { name: 'Continuar con Yape' }).click();
    await page.getByLabel('Celular de prueba').fill('900000001');
    await page.getByRole('button', { name: 'Mostrar código de prueba' }).click();
    const code = await page.getByTestId('demo-yape-code').textContent();
    await page.getByLabel('Código de aprobación de prueba').fill(code!.trim());
    await page.getByTestId('pay-demo-confirm').click();
    await expect(page.getByTestId('payment-status-badge')).toHaveText('APROBADO');
    await page.getByText(/Revisar y confirmar matrícula/).click();
    await expect(page.getByRole('button', { name: /Confirmar Matrícula .*1/ })).toBeEnabled();
    await page.getByRole('button', { name: /Confirmar Matrícula .*1/ }).click();
    const file = page.waitForEvent('download');
    await page.getByTestId('confirm-enrollment-final').click();
    expect((await file).suggestedFilename()).toContain('Ficha-de-matricula');
  });

  test('Escenario 6: Administrador OTI amplia vacantes de seccion agotada', async ({ page }) => {
    await page.goto('/');
    await page.locator('#unsch-user').fill('admin.oti');
    await page.locator('#unsch-pass').fill('Unsch2025!');
    await page.getByRole('button', { name: /Ingresar al Sistema/i }).click();

    await expect(page).toHaveURL(/\/admin/);
    const expand = page.getByTestId('add-vacancies-IS-489-B');
    await expect(expand).toBeVisible();
    const reason = page.getByRole('textbox', { name: 'Motivo de ampliación' });
    if (await reason.isVisible()) {
      await reason.fill('Ampliación por lista de espera');
    } else {
      page.once('dialog', (dialog) => dialog.accept('Ampliación por lista de espera'));
    }
    await expand.click();
    await expect(page.getByText(/20 \/ 25/)).toBeVisible();

    await page.getByRole('button', { name: /Plan de Estudios/i }).click();
    const parity = page.getByRole('combobox', { name: 'Semestre del plan' });
    await parity.selectOption('PAR');
    const network = page.getByRole('row').filter({ hasText: 'IS-486' });
    await expect(network).toContainText('S-400 · PAR · C8');
    await parity.selectOption('IMPAR');
    await expect(network).toHaveCount(0);
    await page.getByTestId('admin-school-select').selectOption('3');
    await parity.selectOption('PENDIENTE');
    const pending = page.getByRole('row').filter({ hasText: 'IN-181' });
    await pending.getByRole('combobox').selectOption('4');
    page.once('dialog', dialog => dialog.accept());
    await pending.getByRole('button', { name: 'Confirmar ciclo' }).click();
    await expect(pending).toHaveCount(0);
    await parity.selectOption('PAR');
    await expect(pending).toContainText('S-200 · PAR · C4');
  });

  test('Abre el Checkout Sandbox y actualiza Pagos tras el resultado validado', async ({ page }) => {
    let started = false;
    let verified = false;
    await page.route('**/api/auth/me', async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      body.receipt = null;
      if (body.payment) {
        body.payment = {
          ...body.payment,
          estado: verified ? 'APROBADO' : 'PENDIENTE',
          simulacionDisponible: false,
          izipayDisponible: true,
          checkoutEnProceso: started && !verified,
        };
      }
      await route.fulfill({ response, json: body });
    });
    await page.route('**/api/payments/izipay/checkout', async (route) => {
      expect(route.request().method()).toBe('POST');
      started = true;
      await route.fulfill({ status: 201, json: {
        checkout: { authorization: 'token-prueba', keyRSA: 'rsa-prueba', config: { order: { amount: '47.00' } } },
      } });
    });
    await page.route('**/api/payments/izipay/result', async (route) => {
      expect(route.request().postDataJSON()).toEqual({ payloadHttp: 'resultado-prueba', signature: 'firma-prueba' });
      verified = true;
      await route.fulfill({ json: { ok: true } });
    });
    await page.route('https://sandbox-checkout.izipay.pe/payments/v1/js/index.js', async (route) => {
      await route.fulfill({ contentType: 'application/javascript', body: `
        window.Izipay = class {
          constructor({ config }) { this.config = config; }
          LoadForm({ authorization, keyRSA, callbackResponse }) {
            if (authorization !== 'token-prueba' || keyRSA !== 'rsa-prueba') throw new Error('Credenciales de prueba inválidas');
            const button = document.createElement('button');
            button.textContent = 'Finalizar pago de prueba';
            button.dataset.amount = this.config.order.amount;
            button.onclick = () => {
              button.remove();
              callbackResponse({ payloadHttp: 'resultado-prueba', signature: 'firma-prueba' });
            };
            document.body.append(button);
          }
        };`
      });
    });
    await page.goto('/');
    await page.locator('#unsch-user').fill('27220890');
    await page.locator('#unsch-pass').fill('Unsch2025!');
    await page.getByRole('button', { name: /Ingresar al Sistema/i }).click();
    await expect(page).toHaveURL(/\/estudiante/);
    await page.goto('/pagos');
    const payButton = page.getByRole('button', { name: 'Pagar con Izipay' });
    await expect(page.getByTestId('payment-status-badge')).toHaveText('PENDIENTE');
    await payButton.click();
    const provider = page.getByRole('button', { name: 'Finalizar pago de prueba' });
    await expect(provider).toHaveAttribute('data-amount', '47.00');
    await expect(payButton).toBeDisabled();
    await provider.click();
    await expect(page.getByTestId('payment-status-badge')).toHaveText('APROBADO');
    await expect(page.getByText('Revisar y confirmar matrícula', { exact: false })).toBeVisible();
  });

  test('OTI programa y edita un turno con fecha y hora de Lima', async ({ browser, baseURL }) => {
    test.setTimeout(60_000);
    const context = await browser.newContext({ baseURL, timezoneId: 'Asia/Tokyo' });
    try {
      const page = await context.newPage();
      await page.goto('/');
      await page.locator('#unsch-user').fill('admin.oti');
      await page.locator('#unsch-pass').fill('Unsch2025!');
      await page.getByRole('button', { name: /Ingresar al Sistema/i }).click();

      await expect(page).toHaveURL(/\/admin/);
      await page.getByRole('button', { name: 'Turnos de matrícula' }).click();
      const day = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
      await page.getByLabel('Inicio en Lima').fill(`${day}T08:00`);
      await page.getByLabel('Cierre en Lima').fill(`${day}T07:00`);
      await page.getByRole('button', { name: 'Guardar turno' }).click();
      await expect(page.getByRole('alert')).toContainText('El inicio debe ser anterior al cierre.');

      const saved = page.waitForResponse((response) =>
        response.request().method() === 'PUT' && response.url().endsWith('/api/admin/windows'));
      await page.getByLabel('Cierre en Lima').fill(`${day}T10:00`);
      await page.getByRole('button', { name: 'Guardar turno' }).click();
      const response = await saved;
      expect(response.ok()).toBe(true);
      expect(response.request().postDataJSON()).toMatchObject({
        inicioIso: `${day}T08:00:00-05:00`,
        cierreIso: `${day}T10:00:00-05:00`,
      });
      await expect(page.getByRole('status').filter({ hasText: 'Turno guardado.' })).toBeVisible();
      await expect(page.getByRole('cell', { name: 'Programado' })).toBeVisible();

      await page.goto('/');
      await expect(page.locator(`#cronograma time[datetime="${day}T08:00:00-05:00"]`)).toContainText('08:00');
      await page.goto('/admin');
      await page.getByRole('button', { name: 'Turnos de matrícula' }).click();
      await expect(page.getByLabel('Inicio en Lima')).toHaveValue(`${day}T08:00`);
      await page.getByLabel('Habilitar turno').uncheck();
      await page.getByRole('button', { name: 'Guardar turno' }).click();
      await expect(page.getByRole('cell', { name: 'Deshabilitado' })).toBeVisible();
      const regularRow = page.getByRole('row').filter({ has: page.getByRole('cell', { name: 'Regular', exact: true }) });
      await regularRow.getByRole('button', { name: /^Activar turno/ }).click();
      await expect(regularRow).toContainText('Programado');
      await regularRow.getByRole('button', { name: /^Desactivar turno/ }).click();
      await expect(regularRow).toContainText('Deshabilitado');
      await page.getByRole('combobox', { name: /^Condición académica/ }).selectOption('TERCIO_SUPERIOR');
      await regularRow.getByRole('button', { name: /^Editar horario/ }).click();
      await expect(page.getByRole('combobox', { name: /^Condición académica/ })).toHaveValue('REGULAR');
      await expect(page.getByLabel('Inicio en Lima')).toHaveValue(`${day}T08:00`);
    } finally {
      await context.close();
    }
  });
});
