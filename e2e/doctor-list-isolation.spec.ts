import { test, expect, type Page } from '@playwright/test';
import { gotoReady, fillStable } from './support/dom-helpers';

/**
 * Doctor dropdown / lists must only contain the logged-in clinic's own doctors.
 * Registers a fresh clinic, then checks every server-function response it receives:
 * its own admin is present, and no real/other-clinic staff names leak in.
 *
 *   BASE_URL=http://localhost:8080 npx playwright test e2e/doctor-list-isolation.spec.ts
 * NOTE: registers one "E2E TC" clinic (remove with scripts/purge-e2e-tenants.mjs).
 */
const FOREIGN = ['Makarand', 'Alpha Admin', 'Bravo Admin', 'Aditya', 'Ayush', 'AdminAdmin'];

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const suffix = Date.now().toString().slice(-7);
const password = `Test@${suffix}`;
const clinic = {
  name: `E2E TC Clinic ${suffix}`,
  adminName: `TC Admin ${suffix}`,
  adminEmail: `tc.admin.${suffix}@vetos.test`,
  regNo: `MSVC-${suffix}T/2026`,
};
const owner = { name: `TC Owner ${suffix}`, phone: `9${suffix}1`.slice(0, 10) };
const petName = `TCPet${suffix}`;
const itemName = `TC-Item-${suffix}`;

async function registerClinic(page: Page) {
  await gotoReady(page, '/register-clinic');
  const cont = page.getByRole('button', { name: /^continue/i });
  for (let attempt = 0; attempt < 5; attempt++) { // page hydrates late and can reset the form
    await fillStable(page.getByPlaceholder('Enter your clinic name'), clinic.name);
    await fillStable(page.getByPlaceholder('Enter 10-digit mobile number').first(), '9876543210');
    await fillStable(page.getByPlaceholder('Enter clinic contact email'), clinic.adminEmail);
    await fillStable(page.getByPlaceholder('Enter street and area'), '12 Test Road');
    await fillStable(page.getByPlaceholder('Enter city'), 'Nagpur');
    await fillStable(page.getByPlaceholder('Enter 6-digit PIN code'), '440010');
    if (await cont.isEnabled().catch(() => false)) break;
    await page.waitForTimeout(2000);
  }
  await cont.click();

  await fillStable(page.getByPlaceholder('Enter name as on council card'), `Dr. ${clinic.adminName}`);
  await fillStable(page.getByPlaceholder('Enter council registration number'), clinic.regNo);
  await page.locator('input[type="date"]').fill('2031-08-02');
  await page.locator('input[type="file"]').first().setInputFiles({ name: 'id.png', mimeType: 'image/png', buffer: PNG_1X1 });
  await expect(page.getByAltText('ID card preview')).toBeVisible();
  await cont.click();
  await cont.click(); // branding: defaults

  await fillStable(page.getByPlaceholder('Enter your full name'), clinic.adminName);
  await fillStable(page.getByPlaceholder('Enter admin email'), clinic.adminEmail);
  await fillStable(page.getByPlaceholder('Create a password'), password);
  await fillStable(page.getByPlaceholder('Re-enter your password'), password);
  await page.getByRole('button', { name: /review & create clinic/i }).click();
  await page.getByRole('button', { name: /confirm & create clinic/i }).click();
  await expect(page).not.toHaveURL(/register-clinic/, { timeout: 45_000 });
}

test('doctor lists show only this clinic doctors', async ({ page }) => {
  test.setTimeout(240_000);
  const bodies: string[] = [];
  page.on('response', async (r) => {
    if (!r.url().includes('_serverFn')) return;
    try { bodies.push(await r.text()); } catch { /* redirect / aborted */ }
  });

  await registerClinic(page);
  await expect(page.getByText(new RegExp(clinic.adminName)).first()).toBeVisible({ timeout: 30_000 });
  await gotoReady(page, '/m/appointments'); // also fires listApprovedDoctorsFn
  await page.waitForTimeout(3000);

  const all = bodies.join(' ');
  expect(all, 'own admin should be listed as a doctor').toContain(clinic.adminName);
  for (const name of FOREIGN) expect(all, `leaked "${name}" from another clinic`).not.toContain(name);
});
