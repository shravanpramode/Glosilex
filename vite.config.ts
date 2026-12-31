import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';
import {localFunctions, noKeysInBundle} from './server/vitePlugin.js';

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, '.', '');
  // The local server functions read their settings the way Vercel gives them.
  for (const [name, value] of Object.entries(env)) process.env[name] ??= value;

  return {
    plugins: [react(), tailwindcss(), localFunctions(), noKeysInBundle(env)],
    // Only names starting with VITE_ may reach the page. The list used to include
    // GEMINI_API_KEY and SUPABASE_, which would have let secret keys through.
    envPrefix: 'VITE_',
    define: {
      // The database address and its public key are meant to be seen by the page.
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(env.VITE_SUPABASE_URL || env.SUPABASE_URL || ''),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(env.VITE_SUPABASE_ANON_KEY || env.SUPABASE_ANON_KEY || ''),
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      hmr: process.env.DISABLE_HMR !== 'true',
    },
  };
});
