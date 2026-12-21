import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
      '/DocumentUpload': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
      '/EmployeePhoto': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
      '/StudentImageHandler.ashx': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
      '/CallBackSubscriptionWebhook.aspx': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
      '/Paymentredirect.aspx': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
      '/Paymentcallback.aspx': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
});
