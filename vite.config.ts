import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        onlyExplicitManualChunks: true,
        manualChunks(id) {
          const normalizedId = id.replace(/\\/g, '/');
          if (normalizedId.includes('commonjsHelpers')) return 'vendor-helpers';
          // pnpm 目录名包含 peer 依赖，按最后一级 node_modules 判断包归属。
          const pkg = normalizedId.split('/node_modules/').pop()?.split('/')[0];
          if (!pkg || !normalizedId.includes('/node_modules/')) return;
          if (['react', 'react-dom', 'react-router', 'react-router-dom', 'scheduler'].includes(pkg)) return 'react-vendor';
          if (pkg === '@rc-component' || pkg === '@ant-design' || pkg.startsWith('rc-')) return 'rc-vendor';
          if (pkg === 'antd') return 'antd-vendor';
          if (pkg === 'echarts' || pkg === 'zrender') return 'echarts-vendor';
          if (pkg === 'framer-motion') return 'motion-vendor';
          if (pkg === 'lucide-react') return 'icons-vendor';
        },
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5178,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://localhost:8080',
        changeOrigin: true,
      },
    },
  },
});
