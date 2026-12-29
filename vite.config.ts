import { cpSync, mkdirSync, readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const { version } = JSON.parse(readFileSync('node_modules/pyodide/package.json', 'utf8'));

/** Each page gets a file of its own, so that Cloudflare serves it without starting the Worker. */
const pages = (): Plugin => ({
  name: 'page-files',
  apply: 'build',
  closeBundle() {
    for (const page of ['new', 'practice', 'rooms', 'docs', 'limits', 'privacy', 'status', 'account']) cpSync('dist/index.html', `dist/${page}.html`);
  },
});

/** Python is served from our own site, under its version, so it can be cached for good. */
const python = (): Plugin => ({
  name: 'python-files',
  apply: 'build',
  closeBundle() {
    mkdirSync(`dist/python/${version}`, { recursive: true });
    for (const file of ['pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json']) {
      cpSync(`node_modules/pyodide/${file}`, `dist/python/${version}/${file}`);
    }
  },
});

export default defineConfig(({ mode }) =>
  mode === 'runner'
    ? {
        // The runner is one file with no imports, because its sandbox cannot load any.
        publicDir: false,
        build: {
          outDir: 'dist/runner',
          emptyOutDir: false,
          lib: { entry: 'recorder/worker.ts', formats: ['es'], fileName: () => 'worker.js' },
          rollupOptions: { external: [/^node:/, 'ws'] },
        },
      }
    : {
        root: 'web',
        publicDir: 'public',
        plugins: [react(), pages(), python()],
        define: { PYTHON_FILES: JSON.stringify(`/python/${version}`) },
        // Small files are not put inside the CSS, because the site's security policy blocks fonts there.
        build: { outDir: '../dist', emptyOutDir: true, assetsInlineLimit: 0 },
      },
);
