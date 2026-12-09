import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { Kox, newFolder, removeFolders } from './driver';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/backup-v1.json', import.meta.url), 'utf8')) as { password: string; text: string };
const PASSWORD = 'durable password';

test.afterAll(removeFolders);

// With localStorage, the exchange was lost even when the app was killed 15 seconds later.
for (let round = 1; round <= 3; round++) {
  test(`keeps a saved exchange when the app is killed at once (${round})`, async () => {
    const profile = newFolder();
    let kox = await Kox.start(profile);
    await kox.setPassword(PASSWORD);
    await kox.useUnreachableNode();
    await kox.restore(fixture.text, fixture.password);
    await expect(kox.heading('Sell')).toBeVisible();
    await kox.kill();

    kox = await Kox.start(profile);
    await kox.unlock(PASSWORD);
    await expect(kox.page.getByRole('link', { name: /Sell: Bicycle/ })).toBeVisible();
    await kox.app.close();
  });
}
