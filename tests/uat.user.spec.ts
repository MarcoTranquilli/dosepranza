import { test, expect } from '@playwright/test';
import { seedCoreOrders, seedUserOrders } from './helpers/e2e-fixtures';
import { legacyRussoAppUrl } from './helpers/routes';

test('UAT Utente standard: ordine + frige WIP', async ({ page }) => {
  await seedCoreOrders(page);
  await seedUserOrders(page);
  await page.goto(legacyRussoAppUrl, {waitUntil:'domcontentloaded'});

  await page.click('#btn-menu');
  await page.locator('#menu-view [data-action="add-std"]:not([disabled])').first().click();

  await page.click('#btn-cart');
  const confirm = page.locator('[data-action="send-order"]');
  await confirm.click();

  await page.click('#btn-menu');
  await expect(page.locator('#btn-frige')).toHaveAttribute('aria-disabled', 'true');
  await expect(page.locator('#frige-wip')).toHaveCount(1);

  await expect(page.locator('#toast')).toBeVisible();
  await expect(page.locator('#daily-summary-inline')).toContainText('Il tuo riepilogo oggi');
});

test('Russo: future delivery at 16:00 saves reservation without opening payment', async ({page}) => {
  await page.clock.install({time:new Date('2026-12-02T15:00:00Z')});
  await page.route('**/*?clock=*',route=>route.fulfill({status:200,headers:{Date:new Date('2026-12-02T15:00:00Z').toUTCString()}}));
  await page.addInitScript(()=>{
    (window as any).__DOSE_E2E_SAVE_ORDER__=async(payload:any)=>{(window as any).__reservation=payload;return {id:'scheduled-test'};};
  });
  await page.goto(legacyRussoAppUrl, {waitUntil:'domcontentloaded'});
  await page.locator('#russo-delivery-date').fill('2026-12-03');
  await page.locator('#russo-delivery-date').dispatchEvent('change');
  await page.click('#btn-menu');
  await page.locator('#menu-view [data-action="add-std"]:not([disabled])').first().click();
  await page.click('#btn-cart');
  await expect(page.locator('#russo-schedule-info')).toContainText('Non pagare ora');
  await expect(page.locator('[data-russo-immediate-payment-info]:visible')).toHaveCount(0);
  await expect(page.locator('#russo-satispay-actions a')).toHaveCount(0);
  await page.locator('[data-action="send-order"]').click();
  await page.locator('#order-send-check').check();
  await page.locator('#order-send-submit').click();
  await expect(page.locator('#russo-payment-status')).toContainText('non pagare ora');
  expect(await page.evaluate(()=>(window as any).__reservation.scheduledDate)).toBe('2026-12-03');
  expect(await page.evaluate(()=>(window as any).__DOSE_E2E_PAYMENT_URL__)).toBeUndefined();
  await expect(page.locator('#russo-satispay-actions a')).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

for (const [time, confirmed, payable] of [
  ['2026-12-03T08:55:00Z',true,false],
  ['2026-12-03T09:35:00Z',false,false],
  ['2026-12-03T09:35:00Z',true,true]
] as const) test(`Russo scheduled receipt: ${time}, confirmed=${confirmed}`,async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.clock.install({time:new Date(time)});
  await page.route('**/*?clock=*',route=>route.fulfill({status:200,headers:{Date:new Date(time).toUTCString()}}));
  await page.addInitScript(({confirmed})=>{
    localStorage.setItem('dose_e2e_my_orders',JSON.stringify([{
      id:'scheduled-receipt',uid:'user-e2e',email:'mario.rossi@dos.design',user:'Mario Rossi',supplierId:'russo',
      createdAt:'2026-12-02T15:00:00Z',isScheduled:true,scheduledDate:'2026-12-03',
      confirmationStatus:confirmed?'CONFIRMED':undefined,confirmationBatchId:confirmed?'2026-12-03_russo':undefined,
      scheduledBatchProcessed:confirmed,status:confirmed?'confirmed':'scheduled',orderStatus:confirmed?'submitted':'scheduled',
      paymentStatus:confirmed?'pending':'deferred',total:7,items:[{name:'Panino',price:7}]
    }]));
  },{confirmed});
  await page.goto(legacyRussoAppUrl, {waitUntil:'domcontentloaded'});
  await page.click('#btn-cart');
  await expect(page.locator('#russo-scheduled-orders')).toContainText('2026-12-03');
  await expect(page.locator('#russo-scheduled-orders a[href*="satispay"]')).toHaveCount(payable?1:0);
  if(payable)await expect(page.locator('#russo-scheduled-orders a')).toHaveAttribute('href',/amount=700$/);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('Russo dietary pills filter real catalogue, toggle off and combine with search',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto(legacyRussoAppUrl, {waitUntil:'domcontentloaded'});
  await page.click('#btn-menu');
  const cards=page.locator('#menu-container [data-food-tags]');
  await expect(cards.first()).toBeVisible();
  const all=await cards.count();
  for(const tag of ['veg','lactose-free','hot','light']){
    const expected=await page.evaluate(tag=>(window as any).DoseCustomerCatalog.list().filter((p:any)=>(window as any).DosePreferences.matches(p,tag)).length,tag);
    const pill=page.locator(`.dose-food-filters [data-tag="${tag}"]`);
    await pill.click();await expect(pill).toHaveAttribute('aria-pressed','true');
    await expect(cards).toHaveCount(expected);
    await expect(page.locator('#russo-filter-status')).toContainText(`${expected} prodotti`);
    expect(await cards.evaluateAll((els,tag)=>els.every(e=>e.getAttribute('data-food-tags')?.split(' ').includes(tag)),tag)).toBe(true);
    if(!expected)await expect(page.locator('#menu-container')).toContainText('tag dichiarati');
    await pill.click();await expect(cards).toHaveCount(all);
  }
  await page.locator('.dose-food-filters [data-tag="veg"]').click();
  await page.locator('#search-input').fill('Lasagna');
  const expected=await page.evaluate(()=>(window as any).DoseCustomerCatalog.list().filter((p:any)=>p.name.toLowerCase().includes('lasagna')&&(window as any).DosePreferences.matches(p,'veg')).length);
  await expect(cards).toHaveCount(expected);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.locator('.russo-delivery').screenshot({path:'output/russo-delivery-mobile.png'});
  await page.setViewportSize({width:1280,height:900});
  await page.locator('.russo-delivery').screenshot({path:'output/russo-delivery-desktop.png'});
});

test('Russo favorites redesign preserves empty slots, rename and delete at 390px',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto(legacyRussoAppUrl, {waitUntil:'domcontentloaded'});
  await page.click('#btn-menu');
  const panel=page.locator('.dose-saved-meals');
  await expect(panel).toBeVisible();
  await expect(panel.locator('.dose-saved-spaces > div')).toHaveCount(3);
  await expect(panel.locator('.dose-saved-count')).toHaveText('0 / 3');
  await panel.screenshot({path:'output/russo-favorites-mobile-empty.png'});
  await page.evaluate(()=>{
    const w=window as any,p=w.DoseCustomerCatalog.list().find((p:any)=>p.available);
    w.DosePreferences.saveFavorite(w.DoseSupplierAccess.getStoredUser().uid,'russo',{items:[{...p,quantity:1}],notes:''},'Il classico');
    w.DoseUX.refresh();
  });
  await expect(panel.locator('.dose-favorite-slot')).toHaveCount(1);
  await panel.screenshot({path:'output/russo-favorites-mobile-saved.png'});
  await page.setViewportSize({width:1280,height:900});
  await panel.screenshot({path:'output/russo-favorites-desktop-saved.png'});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.setViewportSize({width:390,height:844});
  await expect(panel.locator('.dose-saved-spaces > div')).toHaveCount(2);
  await panel.getByRole('textbox').fill('Pranzo del venerdì');
  await panel.getByRole('button',{name:'Rinomina',exact:true}).click();
  await expect(panel.getByRole('textbox')).toHaveValue('Pranzo del venerdì');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await panel.getByRole('button',{name:'Elimina',exact:true}).click();
  await expect(panel.locator('.dose-saved-count')).toHaveText('0 / 3');
  await expect(panel.locator('.dose-saved-spaces > div')).toHaveCount(3);
});
