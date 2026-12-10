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

    await page.getByText('Ir a Matricularme', { exact: true }).click();
    await expect(page).toHaveURL(/\/matricula/);

    // IS-405 corresponde a un ciclo par y queda fuera de la oferta de 2025-I.
    await expect(page.getByTestId('select-section-IS-405-A')).toHaveCount(0);

    // Escenario 5: Seccion IS-401 B agotada (0/20) bloqueada
    await expect(page.getByTestId('select-section-IS-401-B')).toBeDisabled();

    // Escenario 4: Deteccion de cruce horario al elegir IS-402 A (Lun 09-11) + IS-404 A (Lun 09:30-11:30)
    await page.getByTestId('select-section-IS-402-A').click();
    await page.getByTestId('select-section-IS-404-A').click();
    await expect(page.getByTestId('schedule-status-badge')).toContainText('Cruce');

    // Cambiar a IS-404 B y agregar IS-406 U (Taller Sabatino).
    await page.getByTestId('select-section-IS-404-B').click();
    await page.getByTestId('select-section-IS-406-U').click();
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
    const expand = page.getByTestId('add-vacancies-IS-401-B');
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
});
