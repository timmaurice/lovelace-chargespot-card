import { test, expect } from './fixtures/hass';
import { useDashboard } from './helpers/homeassistant';

// Fixture sites: Alexanderplatz (3 × Type 2, 22 kW, 1 free) and Europaplatz (2 × CCS, 150 kW, 2 free).
const ENTITIES = [
  'sensor.e2e_alex_1',
  'sensor.e2e_alex_2',
  'sensor.e2e_alex_3',
  'sensor.e2e_europa_1',
  'sensor.e2e_europa_2',
];
const card = (config: Record<string, unknown> = {}) => ({
  cards: [{ type: 'custom:chargespot-card', entities: ENTITIES, ...config }],
});

// One view per feature, so each test addresses its card by view index.
const VIEW = { list: 0, noNavigate: 1, ccs: 2, fast: 3, tile: 4, badge: 5, compact: 6 };

let urlPath: string;

test.beforeAll(async () => {
  urlPath = await useDashboard('features', {
    views: [
      card(),
      card({ navigate: false }),
      card({ plugs: ['CCS'] }),
      card({ min_power: 100 }),
      card({ layout: 'tile' }),
      { badges: [{ type: 'custom:chargespot-badge', entity: 'sensor.e2e_alex_2' }], cards: [] },
      card({ layout: 'compact', title: 'E2E', title_summary: true }),
    ],
  });
});

async function open(page: import('@playwright/test').Page, view: number) {
  await page.goto(`/${urlPath}/${view}`);
}

test('offers route guidance by coordinates, and not when switched off', async ({ page }) => {
  await open(page, VIEW.list);
  const links = page.locator('chargespot-card a.navigate');
  await expect(links).toHaveCount(2, { timeout: 60_000 });
  await expect(links.first()).toHaveAttribute(
    'href',
    'https://www.google.com/maps/dir/?api=1&destination=52.5219,13.4132',
  );

  await open(page, VIEW.noNavigate);
  await expect(page.locator('chargespot-card .head .summary').first()).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('chargespot-card a.navigate')).toHaveCount(0);
});

test('leaves out points that do not fit the plug or power filter', async ({ page }) => {
  for (const view of [VIEW.ccs, VIEW.fast]) {
    await open(page, view);
    const card = page.locator('chargespot-card');
    await expect(card.locator('.header .name')).toHaveText(['E2E Europaplatz'], { timeout: 60_000 });
    await expect(card.locator('.point')).toHaveCount(2);
  }
});

test('opens the history of a site, switches the period and closes', async ({ page }) => {
  // Through a tile: the header bars wait for an hour of history, which a fresh CI instance lacks.
  await open(page, VIEW.tile);
  await page.locator('chargespot-card .tile').first().click({ timeout: 60_000 });

  const dialog = page.locator('chargespot-history dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.dialog-title')).toHaveText('E2E Alexanderplatz');
  // The whole site first, then its points.
  await expect(dialog.locator('.lane-name')).toHaveText(['Whole site', 'Type 2 · 1', 'Type 2 · 2', 'Type 2 · 3']);
  // The recorder has the fixture states since start-up, so every lane has a coloured span.
  await expect(dialog.locator('.lane').nth(2).locator('rect.occupied')).not.toHaveCount(0);

  await dialog.getByRole('button', { name: '7 days' }).click();
  await expect(dialog.locator('.period.active')).toHaveText('7 days');
  await expect(dialog.locator('.typical rect')).not.toHaveCount(0);

  await page.keyboard.press('Escape');
  await expect(page.locator('chargespot-history')).toHaveCount(0);
});

test('shows a tile per site at the height of the core tile card, and a tap opens its history', async ({ page }) => {
  await open(page, VIEW.tile);
  const tiles = page.locator('chargespot-card .tile');
  await expect(tiles).toHaveCount(2, { timeout: 60_000 });
  await expect(tiles.locator('.tile-state')).toHaveText(['1 of 3 free', '2 of 2 free']);
  // 56px like the core tile card, with the card's 1px border top and bottom.
  expect((await tiles.first().boundingBox())?.height).toBe(54);

  await tiles.nth(1).click();
  await expect(page.locator('chargespot-history dialog .dialog-title')).toHaveText('E2E Europaplatz');
});

test('shows the free count of a site as a badge, and a tap opens its history', async ({ page, consoleErrors }) => {
  await open(page, VIEW.badge);
  const badge = page.locator('chargespot-badge .badge');
  await expect(badge.locator('.label')).toHaveText('E2E Alexanderplatz', { timeout: 60_000 });
  await expect(badge.locator('.content')).toHaveText('1 of 3 free');
  await expect(badge).toHaveClass(/available/);

  await badge.click();
  const dialog = page.locator('chargespot-history dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.lane')).toHaveCount(4);
  await dialog.locator('.close').click();
  await expect(page.locator('chargespot-history')).toHaveCount(0);
  expect(consoleErrors.filter((text) => /chargespot/i.test(text))).toEqual([]);
});

test('shows one row per site in the compact layout, and the title chip opens all sites', async ({
  page,
  consoleErrors,
}) => {
  await open(page, VIEW.compact);
  const rows = page.locator('chargespot-card .station.compact');
  await expect(rows).toHaveCount(2, { timeout: 60_000 });
  await expect(rows.locator('.summary')).toHaveText(['1 of 3 free', '2 of 2 free']);
  // Coloured by the share of free points, like tiles and bars.
  await expect(rows.first().locator('.summary')).toHaveAttribute('style', /--cs-shade: color-mix/);

  await page.locator('chargespot-card .card-header .summary').click();
  const dialog = page.locator('chargespot-history dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.lane-name')).toHaveText(['All sites', 'E2E Alexanderplatz', 'E2E Europaplatz']);
  // The 7-day view folds the history into a typical week.
  await dialog.getByRole('button', { name: '7 days' }).click();
  await expect(dialog.locator('.typical .days span')).toHaveCount(7);
  await expect(dialog.locator('.typical rect')).not.toHaveCount(0);

  await page.keyboard.press('Escape');
  await expect(page.locator('chargespot-history')).toHaveCount(0);
  expect(consoleErrors.filter((text) => /chargespot/i.test(text))).toEqual([]);
});

test('opens a site from all sites and goes back, and counts the sites in the stats', async ({
  page,
  consoleErrors,
}) => {
  await open(page, VIEW.compact);
  await page.locator('chargespot-card .card-header .summary').click({ timeout: 60_000 });
  const dialog = page.locator('chargespot-history dialog');
  await expect(dialog.locator('.dialog-title')).toHaveText('E2E');

  // A site's name opens its points from the history already loaded; the arrow goes back to all sites.
  await dialog.locator('.lane-name.pick', { hasText: 'E2E Alexanderplatz' }).click();
  await expect(dialog.locator('.dialog-title')).toHaveText('E2E Alexanderplatz');
  await expect(dialog.locator('.lane-name')).toHaveText(['Whole site', 'Type 2 · 1', 'Type 2 · 2', 'Type 2 · 3']);
  await dialog.getByRole('button', { name: 'All sites' }).click();
  await expect(dialog.locator('.dialog-title')).toHaveText('E2E');
  await expect(dialog.locator('.lane-name.pick')).toHaveCount(2);

  // The stats of all sites: a ranking row per site with its legend, and the sessions so far (a fresh instance has
  // only those already on at start-up, too few for pages; the unit tests page through more).
  await dialog.getByRole('button', { name: 'Stats' }).click();
  await expect(dialog.locator('.ranking .rank-name')).toHaveCount(2);
  await expect(dialog.locator('.ranking + .legend span')).toHaveCount(4);
  await expect(dialog.locator('.sessions .session-name').first()).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(page.locator('chargespot-history')).toHaveCount(0);
  expect(consoleErrors.filter((text) => /chargespot/i.test(text))).toEqual([]);
});
