import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const vapidKey = env.VITE_FIREBASE_VAPID_KEY || process.env.VITE_FIREBASE_VAPID_KEY || '';
  return {
    plugins: [react()],
    define: {
      __VITE_FIREBASE_VAPID_KEY__: JSON.stringify(vapidKey),
    },
    server: {
      port: 3000,
      host: '0.0.0.0',
    },
  };
});
