/**
 * The card editor against Home Assistant's own components. The editor is mounted directly
 * rather than through the dashboard's edit dialog: it is the same element the dashboard
 * creates, and it keeps the test off the dialog's chrome, which changes between releases.
 */
import { test, expect } from './fixtures/hass';
import { useDashboard } from './helpers/homeassistant';

const ALEX = ['sensor.e2e_alex_1', 'sensor.e2e_alex_2', 'sensor.e2e_alex_3'];

let urlPath: string;

test.beforeAll(async () => {
  urlPath = await useDashboard('editor', {
    views: [{ cards: [{ type: 'custom:chargespot-card', entities: ALEX }] }],
  });
});

async function mountEditor(page: import('@playwright/test').Page, entities: string[]): Promise<void> {
  await page.evaluate(async (picked) => {
    const ctor = customElements.get('chargespot-card') as unknown as { getConfigElement(): Promise<HTMLElement> };
    const editor = await ctor.getConfigElement();
    (editor as unknown as { hass: unknown }).hass = (
      document.querySelector('home-assistant') as unknown as { hass: unknown }
    ).hass;
    (editor as unknown as { setConfig(config: unknown): void }).setConfig({
      type: 'custom:chargespot-card',
      entities: picked,
    });
    editor.id = 'e2e-editor';
    editor.style.cssText = 'position:fixed;inset:0;z-index:99999;overflow:auto;background:var(--card-background-color)';
    editor.addEventListener('config-changed', (event) => {
      (window as unknown as { lastConfig: unknown }).lastConfig = (event as CustomEvent).detail.config;
    });
    document.body.appendChild(editor);
    await (editor as unknown as { updateComplete: Promise<unknown> }).updateComplete;
  }, entities);
}

test('picks a whole site with one tick', async ({ page }) => {
  await page.goto(`/${urlPath}/0`);
  await expect(page.locator('chargespot-card').locator('ha-card')).toBeVisible({ timeout: 60_000 });
  await mountEditor(page, ALEX);

  const europa = page.locator('#e2e-editor').getByRole('checkbox', { name: 'E2E Europaplatz (2 charging points)' });
  const alex = page.locator('#e2e-editor').getByRole('checkbox', { name: 'E2E Alexanderplatz (3 charging points)' });
  await expect(alex).toBeChecked({ timeout: 30_000 });
  await expect(europa).not.toBeChecked();

  // ha-checkbox's own control sits on top of the input, so click the label as a person would.
  await page.locator('#e2e-editor').getByText('E2E Europaplatz (2 charging points)').click();
  await expect(europa).toBeChecked();
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as { lastConfig?: { entities: string[] } }).lastConfig?.entities),
    )
    .toEqual([...ALEX, 'sensor.e2e_europa_1', 'sensor.e2e_europa_2']);
});
