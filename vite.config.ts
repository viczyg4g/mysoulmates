import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig, type Plugin} from 'vite';

/**
 * Publishes the id of this build as /version.json. A running app compares it
 * with the id compiled into its own bundle to learn that a newer deployment
 * is live — the only reliable signal for an installed PWA, whose page is
 * never re-navigated.
 */
function buildVersion(buildId: string): Plugin {
  return {
    name: 'mysoulmates-build-version',
    apply: 'build',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: JSON.stringify({id: buildId}),
      });
    },
  };
}

export default defineConfig(() => {
  const buildId = (process.env.VERCEL_GIT_COMMIT_SHA || Date.now().toString(36)).slice(0, 20);

  return {
    // Compiled in; compared against /version.json at runtime.
    define: {__BUILD_ID__: JSON.stringify(buildId)},
    plugins: [react(), tailwindcss(), buildVersion(buildId)],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
