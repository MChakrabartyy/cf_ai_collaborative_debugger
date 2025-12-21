/**
 * Build script for the Cloudflare Worker
 * Uses esbuild for bundling TypeScript
 */

import * as esbuild from 'esbuild';
import { readFileSync } from 'fs';

const pkg = JSON.parse(readFileSync('./package.json', 'utf-8'));

try {
  await esbuild.build({
    entryPoints: ['src/index.ts'],
    bundle: true,
    format: 'esm',
    target: 'es2022',
    outfile: 'dist/index.js',
    platform: 'browser',
    conditions: ['worker', 'browser'],
    external: ['cloudflare:*'],
    sourcemap: true,
    minify: process.env.NODE_ENV === 'production',
    define: {
      'process.env.VERSION': JSON.stringify(pkg.version),
    },
    logLevel: 'info',
  });

  console.log('✅ Build completed successfully');
} catch (error) {
  console.error('❌ Build failed:', error);
  process.exit(1);
}
