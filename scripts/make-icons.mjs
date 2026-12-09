// Draws every icon from build/icon.svg. Run it again only after changing that file: the results are in the repository.
// It needs Google Chrome: node scripts/make-icons.mjs
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const root = path.join(import.meta.dirname, '..');
const svg = readFileSync(path.join(root, 'build/icon.svg'), 'utf8');
const mark = svg.replace(/<rect id="tile".*?\/>/, '');
const round = svg.replace('rx="208"', 'rx="480"');
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();

/** `scale` is the part of the image that the drawing fills. */
async function draw(source, size, file, scale = 1) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<style>body{margin:0;height:100vh;display:grid;place-items:center}svg{display:block;width:${scale * 100}vw}</style>${source}`,
  );
  const target = path.join(root, file);
  mkdirSync(path.dirname(target), { recursive: true });
  await page.screenshot({ path: target, omitBackground: true });
}

await draw(svg, 1024, 'build/icon.png');
for (const size of [16, 32, 48, 64, 128, 256, 512]) await draw(svg, size, `build/icons/${size}x${size}.png`);
for (const [density, factor] of Object.entries({ mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 })) {
  const folder = `android/app/src/main/res/mipmap-${density}`;
  await draw(svg, 48 * factor, `${folder}/ic_launcher.png`);
  await draw(round, 48 * factor, `${folder}/ic_launcher_round.png`);
  await draw(mark, 108 * factor, `${folder}/ic_launcher_foreground.png`, 0.72); // launchers cut off the outer third
}
copyFileSync(path.join(root, 'build/icon.svg'), path.join(root, 'public/icon.svg'));
await browser.close();
