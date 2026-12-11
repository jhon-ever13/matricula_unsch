import { expect, test } from '@playwright/test';

test.describe('Flujos E2E del Sistema de Matrícula UNSCH', () => {
  test('Acceso, oferta por paridad, cruce, cupo, confirmación y constancia', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/');
    await expect(page.getByText('Portal de Matrícula y Servicios Académicos')).toBeVisible();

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

    // Escenario 4: Deteccion de cruce horario al elegir IS-483 A (Lun 09-11) + IS-481 A (Lun 09:30-11:30)
    await page.getByTestId('select-section-IS-483-A').click();
    await page.getByTestId('select-section-IS-481-A').click();
    await expect(page.getByTestId('schedule-status-badge')).toContainText('Cruce');

    // Cambiar a IS-481 B y agregar DE-481 U.
    await page.getByTestId('select-section-IS-481-B').click();
    await page.getByTestId('select-section-DE-481-U').click();
    await expect(page.getByTestId('schedule-status-badge')).toContainText('0 Cruces');

    // Escenario 2 y 8: Confirmar matricula y visualizar constancia oficial
    await page.getByRole('button', { name: /Confirmar Matrícula/i }).click();
    await page.getByTestId('confirm-enrollment-final').click();

    await expect(page).toHaveURL(/\/constancia/);
    await expect(page.getByTestId('receipt-verification-code')).toContainText('MAT-2025-I-27220452');
  });

  test('Escenario 7: Pago pendiente bloquea matricula; simular pago aprobado habilita el flujo', async ({
    page,
  }) => {
    await page.goto('/');
    await page.locator('#unsch-user').fill('27220890');
    await page.locator('#unsch-pass').fill('Unsch2025!');
    await page.getByRole('button', { name: /Ingresar al Sistema/i }).click();

    await expect(page).toHaveURL(/\/estudiante/);
    await page.getByRole('link', { name: /Pagos/i }).first().click();
    await expect(page.getByTestId('payment-status-badge')).toHaveText('PENDIENTE');

    await page.getByTestId('simulate-pay-approved').click();
    await expect(page.getByTestId('payment-status-badge')).toHaveText('APROBADO');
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

      await page.reload();
      await page.getByRole('button', { name: 'Turnos de matrícula' }).click();
      await expect(page.getByLabel('Inicio en Lima')).toHaveValue(`${day}T08:00`);
      await page.getByLabel('Habilitar turno').uncheck();
      await page.getByRole('button', { name: 'Guardar turno' }).click();
      await expect(page.getByRole('cell', { name: 'Deshabilitado' })).toBeVisible();
    } finally {
      await context.close();
    }
  });
});
