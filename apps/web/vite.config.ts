import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';

export default defineConfig(({ mode }) => {
  if (['preview', 'production'].includes(process.env['VERCEL_ENV'] ?? '')) {
    const settings = loadEnv(mode, process.cwd());
    for (const name of ['VITE_SUPABASE_URL', 'VITE_API_URL']) {
      let url: URL;
      try {
        url = new URL(settings[name] ?? '');
      } catch {
        throw new Error(name + ' must be an absolute HTTPS URL.');
      }
      if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
        throw new Error(name + ' must be an absolute HTTPS URL.');
      }
      if (name === 'VITE_API_URL' && url.pathname.replace(/\/$/, '') !== '/api') {
        throw new Error('VITE_API_URL must end in /api.');
      }
    }
    if (!settings['VITE_SUPABASE_ANON_KEY']?.trim())
      throw new Error('VITE_SUPABASE_ANON_KEY is required.');
  }
  return {
    plugins: [react()],
    resolve: {
      alias: {
        '@': resolve(__dirname, './src'),
        '@gyanix/shared': resolve(__dirname, '../../packages/shared/src/index.ts'),
      },
    },
    server: {
      port: 5173,
      proxy: {
        '/api': {
          target: 'http://localhost:3001',
          changeOrigin: true,
          configure: (proxy) => {
            proxy.on('error', (err, _req, res) => {
              if ((err as any).code === 'ECONNREFUSED') {
                if (res && 'writeHead' in res && !(res as any).headersSent) {
                  (res as any).writeHead(503, { 'Content-Type': 'application/json' });
                  (res as any).end(
                    JSON.stringify({
                      success: false,
                      error: 'The local Gyanix API is unavailable.',
                    }),
                  );
                }
                return;
              }
              console.error('[vite proxy error]:', err.message);
            });
          },
        },
      },
    },
    build: {
      // Code splitting by route — keep main bundle under ~200KB gzipped
      rollupOptions: {
        output: {
          manualChunks: {
            // Vendor chunks
            'vendor-react': ['react', 'react-dom', 'react-router-dom'],
            'vendor-ui': ['framer-motion', 'lucide-react', 'sonner'],
            'vendor-data': ['@tanstack/react-query', 'zustand', 'zod'],
            'vendor-supabase': ['@supabase/supabase-js'],
          },
        },
      },
      // Report chunk sizes
      reportCompressedSize: true,
    },
    // Optimise dependencies
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-router-dom'],
    },
  };
});
