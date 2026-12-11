import { test, expect, type Page } from '@playwright/test';
import { legacyRussoAppUrl } from './helpers/routes';

const roles = {
  user: { name: 'Mario Rossi', email: 'mario.rossi@dos.design' },
  facility: { name: 'Beatrice Binini', email: 'beatrice.binini@dos.design' },
  ristoratore: { name: 'Lorenzo Russo', email: 'russolorenzo11@gmail.com' },
  admin: { name: 'Marco Tranquilli', email: 'marco.tranquilli@dos.design' }
};

async function loginAndSave(page: Page, name: string, email: string, storagePath: string) {
  await page.goto(legacyRussoAppUrl, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => localStorage.removeItem('dose_user'));
  await page.evaluate((payload) => {
    localStorage.setItem('dose_user', JSON.stringify(payload));
    localStorage.setItem('dose_e2e', '1');
  }, { name, email });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('#role-quick')).toContainText(email);
  await expect(page.locator('#menu-container [data-food-tags]').first()).toBeVisible();
  await page.context().storageState({ path: storagePath });
}

test('setup user roles', async ({ page }) => {
  await loginAndSave(page, roles.user.name, roles.user.email, 'tests/.auth/user.json');
  await loginAndSave(page, roles.facility.name, roles.facility.email, 'tests/.auth/facility.json');
  await loginAndSave(page, roles.ristoratore.name, roles.ristoratore.email, 'tests/.auth/ristoratore.json');
  await loginAndSave(page, roles.admin.name, roles.admin.email, 'tests/.auth/admin.json');
});
