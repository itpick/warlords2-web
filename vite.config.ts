import { defineConfig, type Plugin } from 'vite';
import { cpSync } from 'node:fs';
import { resolve } from 'node:path';

/** The committed assets/ directory is served at /assets: the dev server serves it from the
 *  project root as is; a build copies it to dist/assets (built JS/CSS go to dist/bundle). */
function copyAssets(): Plugin {
  let outDir = 'dist';
  return {
    name: 'copy-game-assets', apply: 'build',
    configResolved(c) { outDir = resolve(c.root, c.build.outDir); },
    closeBundle() { cpSync(resolve(__dirname, 'assets'), resolve(outDir, 'assets'), { recursive: true }); },
  };
}

export default defineConfig({
  server: { port: 5173, strictPort: true },
  publicDir: false,
  build: { target: 'es2022', assetsDir: 'bundle' },
  plugins: [copyAssets()],
});
