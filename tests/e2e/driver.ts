import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import axe from 'axe-core';
import { _electron as electron, expect, type ElectronApplication, type Page } from '@playwright/test';

export const { KOX_ELECTRON } = process.env;
const folders: string[] = [];

export function newFolder(): string {
  const folder = mkdtempSync(path.join(tmpdir(), 'kox-e2e-'));
  folders.push(folder);
  return folder;
}
export function removeFolders(): void {
  // Windows releases files late.
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}

/** The real desktop app with its own profile. */
export class Kox {
  private constructor(
    readonly app: ElectronApplication,
    readonly page: Page,
  ) {}

  static async start(profile: string): Promise<Kox> {
    const flags = [`--user-data-dir=${profile}`];
    const app = await electron.launch(KOX_ELECTRON ? { executablePath: KOX_ELECTRON, args: flags } : { args: [...flags, '.'] });
    return new Kox(app, await app.firstWindow());
  }

  /** No chance to finish anything, as in a crash or a power cut. */
  async kill(): Promise<void> {
    const process_ = this.app.process();
    const exited = once(process_, 'exit');
    process_.kill('SIGKILL');
    await exited;
  }

  button = (name: string) => this.page.getByRole('button', { name, exact: true });
  link = (name: string) => this.page.getByRole('link', { name, exact: true });
  heading = (name: string) => this.page.getByRole('heading', { name, level: 1 });
  field = (name: string) => this.page.getByLabel(name, { exact: true });
  region = (name: string) => this.page.getByRole('region', { name, exact: true });

  /** Opens a folded part of the exchange page. */
  async unfold(name: string) {
    await this.page.locator('summary', { hasText: name }).click();
    return this.region(name);
  }

  async setPassword(password: string): Promise<void> {
    await this.field('Password').fill(password);
    await this.field('Repeat the password').fill(password);
    await this.page.getByLabel('I understand that the password cannot be recovered').check();
    // One failure of this step was never explained. If it returns, these lines say which value was wrong.
    await expect(this.field('Password')).toHaveValue(password);
    await expect(this.field('Repeat the password')).toHaveValue(password);
    await expect(this.page.getByLabel('I understand that the password cannot be recovered')).toBeChecked();
    await this.button('Set password').click();
    await expect(this.heading('Exchanges')).toBeVisible();
  }

  /** Nothing listens there, so that tests never ask a public node about their invented exchanges. */
  async useUnreachableNode(): Promise<void> {
    await this.link('Settings').click();
    await this.page.getByLabel('Your Kaspa node').check();
    await this.field('Node address').fill('127.0.0.1:1');
    await expect(this.page.getByText('Connects to ws://127.0.0.1:1')).toBeVisible();
    await this.button('Save').click();
    await expect(this.page.getByText('Saved.')).toBeVisible();
    await this.link('Back').click();
  }

  async unlock(password: string): Promise<void> {
    await this.field('Password').fill(password);
    await this.button('Unlock').click();
  }

  async restore(text: string, password: string): Promise<void> {
    await this.link('Restore backup').click();
    await this.field('Paste the backup text').fill(text);
    await this.field('Password used when the backup was made').fill(password);
    await this.button('Restore').click();
  }

  /** Automatic accessibility rules, contrast included, in both themes. Also finds pages that are too wide. */
  async checkPage(): Promise<void> {
    expect(await this.page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await this.page.evaluate(axe.source);
    const problems = await this.page.evaluate(async () => {
      const root = document.documentElement;
      const wasDark = root.classList.contains('dark');
      const found: string[] = [];
      for (const dark of [!wasDark, wasDark]) {
        root.classList.toggle('dark', dark);
        const { violations } = await (window as unknown as { axe: typeof axe }).axe.run();
        for (const { id, nodes } of violations) for (const node of nodes) found.push(`${dark ? 'dark' : 'light'} ${id}: ${node.html} ${node.failureSummary}`);
      }
      return found;
    });
    expect(problems).toEqual([]);
  }

  /** Everything the app has stored. */
  stored = (): Promise<string> =>
    this.page.evaluate(async () => {
      const request = indexedDB.open('kox');
      await new Promise((resolve) => (request.onsuccess = resolve));
      const all = request.result.transaction('records').objectStore('records').getAll();
      const keys = request.result.transaction('records').objectStore('records').getAllKeys();
      await new Promise((resolve) => (keys.onsuccess = resolve));
      request.result.close();
      return JSON.stringify([keys.result, all.result, { ...localStorage, ...sessionStorage }]);
    });
}
