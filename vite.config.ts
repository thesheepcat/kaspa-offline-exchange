import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

/** Electron sends the policy as a header. Android has no such header, so only its build adds a <meta> tag. */
function androidCsp(): Plugin {
  const main = readFileSync(new URL('./electron/main.cjs', import.meta.url), 'utf8');
  const source = /const CSP =([\s\S]*?);\n\n/.exec(main)?.[1]; // one policy, defined in one place
  const policy = source && [...source.matchAll(/"([^"]*)"/g)].map((m) => m[1]).join('');
  if (!policy?.startsWith("default-src 'self'")) throw new Error('Cannot read the CSP from electron/main.cjs');
  return {
    name: 'android-csp',
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' },
    ],
  };
}

export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [react(), tailwindcss(), mode === 'android' && androidCsp()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  define: { __APP_VERSION__: JSON.stringify(version) },
  // The SDK checks class names at run time ("object constructor `Gr` does not match expected class `Resolver`").
  esbuild: { keepNames: true },
  build: { target: 'es2022', sourcemap: false, chunkSizeWarningLimit: 1500 },
  test: { environment: 'node', testTimeout: 30_000, include: ['tests/unit/**/*.test.ts'] },
}));
