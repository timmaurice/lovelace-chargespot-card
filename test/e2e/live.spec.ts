import { test, expect } from './fixtures/hass';
import { getState, setState, useDashboard, type StateObject } from './helpers/homeassistant';

const POINT = 'sensor.e2e_europa_1';

let urlPath: string;
let original: StateObject;

test.beforeAll(async () => {
  original = (await getState(POINT))!;
  urlPath = await useDashboard('live', {
    views: [{ cards: [{ type: 'custom:chargespot-card', entities: ['sensor.e2e_europa_1', 'sensor.e2e_europa_2'] }] }],
  });
});

test.afterAll(async () => {
  await setState(POINT, original.state, original.attributes);
});

test('follows a status change without a reload', async ({ page }) => {
  await page.goto(`/${urlPath}/0`);
  const card = page.locator('chargespot-card');
  await expect(card.locator('.header .summary')).toHaveText('2 of 2 free', { timeout: 60_000 });

  await setState(POINT, 'CHARGING', original.attributes);
  await expect(card.locator('.header .summary')).toHaveText('1 of 2 free');
  await expect(card.locator('.point .status').first()).toHaveText('Occupied');
  await expect(card.locator('.point .since').first()).toHaveText('for < 1 min');

  await setState(POINT, 'unavailable', original.attributes);
  await expect(card.locator('.point .status').first()).toHaveText('No data');
});
