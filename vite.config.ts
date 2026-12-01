import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(({ mode }) => {
  return {
    // Native shells serve `dist` from the app origin, not from GitHub Pages'
    // `/barashka/` path. Relative assets work in Tauri and Capacitor bundles.
    base: mode === 'native' ? './' : mode === 'development' ? '/' : '/barashka/',
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    // Capacitor sync creates additional index.html files under android/ and
    // ios/. Scan only the actual web entry so their already-built bundles are
    // not treated as source modules during Tauri/Vite dev.
    optimizeDeps: {
      entries: ['index.html'],
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {
        ignored: [
          '**/node_modules/**',
          '**/.git/**',
          '**/dist/**',
          '**/src-tauri/target/**',
          '**/android/**',
          '**/ios/**',
        ],
      },
      proxy: {
        '/piped': {
          target: 'https://api.piped.private.coffee',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/piped/, ''),
        },
        '/deezer': {
          target: 'https://api.deezer.com',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/deezer/, ''),
        },
      },
    },
  };
});
