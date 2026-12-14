import { test, expect } from './fixtures/hass';
import { useDashboard } from './helpers/homeassistant';

// The stand-in chargecloud integration (ha-fixture) provides these five points.
const ENTITIES = [
  'sensor.e2e_alex_1',
  'sensor.e2e_alex_2',
  'sensor.e2e_alex_3',
  'sensor.e2e_europa_1',
  'sensor.e2e_europa_2',
];

let urlPath: string;

test.beforeAll(async () => {
  urlPath = await useDashboard('card', {
    views: [
      { title: 'Charging', cards: [{ type: 'custom:chargespot-card', title: 'E2E charging', entities: ENTITIES }] },
      { title: 'Elsewhere', cards: [{ type: 'markdown', content: 'nothing here' }] },
    ],
  });
});

test.describe('The card on a real dashboard', () => {
  test('groups the points into sites and counts the free ones', async ({ page, consoleErrors }) => {
    await page.goto(`/${urlPath}/0`);
    // Assert on what the card paints: the host has no box of its own, so Playwright calls it hidden.
    const card = page.locator('chargespot-card');
    await expect(card.locator('ha-card')).toBeVisible({ timeout: 60_000 });

    await expect(card.locator('.header .name')).toHaveText(['E2E Alexanderplatz', 'E2E Europaplatz']);
    await expect(card.locator('.header .summary')).toHaveText(['1 of 3 free', '2 of 2 free']);
    await expect(card.locator('.address').first()).toHaveText('Alexanderplatz 1, 10178 Berlin');
    await expect(card.locator('.point .status')).toHaveText([
      'Available',
      'Occupied',
      'Out of order',
      'Available',
      'Available',
    ]);
    await expect(card.locator('.evse-id').first()).toHaveText('DE*E2E*E0001*1');
    expect(consoleErrors.filter((text) => /has already been used|chargespot/i.test(text))).toEqual([]);
  });

  test('folds a site to a plug summary and unfolds it again', async ({ page }) => {
    await page.goto(`/${urlPath}/0`);
    const card = page.locator('chargespot-card');
    const header = card.locator('.header').first();
    await expect(header).toHaveAttribute('aria-expanded', 'true', { timeout: 60_000 });

    await header.click();
    await expect(header).toHaveAttribute('aria-expanded', 'false');
    await expect(card.locator('.kind').first()).toContainText('Type 2');
    await expect(card.locator('.point')).toHaveCount(2);

    await header.click();
    await expect(card.locator('.point')).toHaveCount(5);
  });

  test('comes back after leaving the view and returning', async ({ page }) => {
    // Views are torn out of the DOM on a switch; a card that misses its return comes back empty.
    await page.goto(`/${urlPath}/0`);
    const names = page.locator('chargespot-card').locator('.header .name');
    await expect(names).toHaveCount(2, { timeout: 60_000 });

    await page.getByRole('tab', { name: 'Elsewhere' }).click();
    await expect(page.locator('chargespot-card')).toHaveCount(0);

    await page.getByRole('tab', { name: 'Charging' }).click();
    await expect(names).toHaveCount(2, { timeout: 30_000 });
  });
});
