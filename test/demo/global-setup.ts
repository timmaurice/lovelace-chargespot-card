import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import e2eSetup from '../e2e/global-setup';
import { COMPOSE_FILE, waitForFrontend } from '../e2e/helpers/homeassistant';

const DEMO_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(DEMO_DIR, '../..');

/**
 * The e2e setup on the demo instance (build, start, sign in, stand-in integration with the demo points), then a
 * week of invented history: Home Assistant is stopped while the script writes to its recorder database.
 */
export default async function globalSetup(): Promise<void> {
  await e2eSetup();
  // The recorder writes the demo points' first states within a few seconds of their setup.
  await new Promise((resolve) => setTimeout(resolve, 10_000));
  const compose = (...args: string[]) =>
    execFileSync('docker', ['compose', '-f', COMPOSE_FILE, ...args], { cwd: REPO_ROOT, stdio: 'inherit' });
  compose('stop');
  execFileSync(
    'python3',
    [
      '-I',
      resolve(DEMO_DIR, 'history.py'),
      resolve(DEMO_DIR, 'ha-config/home-assistant_v2.db'),
      resolve(DEMO_DIR, 'points.json'),
    ],
    { stdio: 'inherit' },
  );
  compose('start');
  await waitForFrontend();
}
