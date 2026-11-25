import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function sidecarClassicScriptPlugin() {
  return {
    name: 'sidecar-classic-script',
    enforce: 'post' as const,
    transformIndexHtml(html: string) {
      // Remove `type="module"` and `crossorigin` so classic IIFE bundle loads cleanly
      // inside sandboxed Electron / Antigravity Sidecar iframes (matching swarm_board).
      return html
        .replace(/<script\s+type="module"\s+crossorigin\s+src="([^"]+)"><\/script>/g, '<script defer src="$1"></script>')
        .replace(/<script\s+type="module"\s+src="([^"]+)"><\/script>/g, '<script defer src="$1"></script>')
        .replace(/<link\s+rel="stylesheet"\s+crossorigin\s+href="([^"]+)">/g, '<link rel="stylesheet" href="$1">')
        .replace(/\s+crossorigin(?:="[^"]*")?/g, '');
    },
  };
}

export default defineConfig({
  root: path.resolve(__dirname, 'ui'),
  plugins: [tailwindcss(), react(), sidecarClassicScriptPlugin()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'ui'),
    },
  },
  build: {
    outDir: path.resolve(__dirname, 'dist-ui'),
    emptyOutDir: true,
    cssCodeSplit: false,
    rollupOptions: {
      output: {
        format: 'iife',
        inlineDynamicImports: true,
        entryFileNames: 'assets/app.js',
        assetFileNames: 'assets/app[extname]',
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:4310',
      '/events': 'http://127.0.0.1:4310',
    },
  },
});
