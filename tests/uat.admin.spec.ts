import { test, expect } from '@playwright/test';
import { seedMultiSupplierOrders, coreOrdersFixture, pagnottellaOrderFixture } from './helpers/e2e-fixtures';
import { legacyRussoAppUrl } from './helpers/routes';

test('Scheduled orders appear at 09:00 Rome without a new Firestore snapshot',async({page})=>{
  const time='2026-12-03T07:59:50Z';
  await page.clock.install({time:new Date(time)});
  await page.route('**/*?clock=*',route=>route.fulfill({status:200,headers:{Date:new Date(time).toUTCString()}}));
  await page.addInitScript(()=>localStorage.setItem('dose_e2e_orders_today',JSON.stringify([{
    id:'scheduled-at-nine',supplierId:'russo',user:'Prenotazione nove',email:'collega@dos.design',
    isScheduled:true,scheduledDate:'2026-12-03',createdAt:'2026-12-02T15:00:00Z',
    status:'scheduled',orderStatus:'scheduled',paymentStatus:'deferred',total:7,
    items:[{name:'Panino prenotato',price:7}]
  }])));
  await page.goto(legacyRussoAppUrl, {waitUntil:'domcontentloaded'});
  await page.click('#btn-history');
  await expect(page.locator('#all-orders-list')).not.toContainText('Prenotazione nove');
  await page.clock.runFor(20000);
  await expect(page.locator('#all-orders-list')).toContainText('Prenotazione nove');
});

test('UAT Admin: analytics + export', async ({ page }) => {
  await seedMultiSupplierOrders(page);
  // Stub only the new data provider; render the real badge and calculate its real supplier-scoped total.
  await page.route('**/russo/threshold-status.js*', async route => {
    const response = await route.fetch();
    await route.fulfill({response, body:`${await response.text()}
      { const feature = window.DoseRussoThreshold;
        window.DoseRussoThreshold = Object.freeze({...feature, mount(element, options) {
          return feature.mount(element, {...options, getSummary:async () => {
            const now = new Date(), analytics = window.DoseOrderAnalytics;
            const rows = ${JSON.stringify([...coreOrdersFixture, pagnottellaOrderFixture])}.map(order => ({...order, createdAt:analytics.rangeFor('today', now).startDate}));
            return {...analytics.russoThreshold(rows, {now}), asOf:now.toISOString()};
          }});
        }});
      }`});
  });
  await page.goto(legacyRussoAppUrl, {waitUntil:'domcontentloaded'});

  await page.click('#btn-cart');
  const threshold = page.locator('#russo-threshold-user');
  await expect(threshold).toBeVisible();
  await expect(threshold).toContainText(/13,00\s*€\s*\/\s*20,00\s*€/);
  await expect(threshold.locator('progress')).toHaveAttribute('max', '2000');
  await expect(threshold.locator('progress')).toHaveJSProperty('value', 1300);
  await page.click('#btn-history');
  await expect(page.locator('#orders-summary-count')).toHaveText('2 ordini · 6 pezzi');
  await expect(page.locator('#grand-total-display')).toHaveText('€13.00');
  await expect(page.locator('#all-orders-list')).not.toContainText('La Pagnottella Gourmet');
  await expect(page.locator('#all-orders-list')).not.toContainText('Saporito');

  await page.click('#btn-analytics');
  await expect(page.locator('#analytics-view')).toBeVisible();

  await page.click('[data-action="analytics-range"][data-range="7d"]');
  await page.click('[data-action="analytics-export-csv"]');

  await page.click('[data-action="analytics-export-pdf"]');
});
