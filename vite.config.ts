import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

const DMP_FAVICON_DATA_URI =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 38 38'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='4' y1='2' x2='34' y2='36' gradientUnits='userSpaceOnUse'%3E%3Cstop offset='0%25' stop-color='%232563EB'/%3E%3Cstop offset='48%25' stop-color='%231D4ED8'/%3E%3Cstop offset='100%25' stop-color='%2327247A'/%3E%3C/linearGradient%3E%3C/defs%3E%3Cpath d='M15.6 3.1 Q19 1.2 22.4 3.1 L31 8.1 Q34.4 10.1 34.4 14 V24 Q34.4 27.9 31 29.9 L22.4 34.9 Q19 36.8 15.6 34.9 L7 29.9 Q3.6 27.9 3.6 24 V14 Q3.6 10.1 7 8.1 Z' fill='url(%23g)'/%3E%3Cpath d='M11.1 11 C11.1 10.1 11.8 9.4 12.7 9.4 H15.6 V28.6 H12.7 C11.8 28.6 11.1 27.9 11.1 27 Z' fill='%23fff'/%3E%3Cpath d='M15.6 9.4 H19.2 C24.3 9.4 27.8 12.3 28.3 16.9 H24.1 C23.6 14.5 21.7 13 18.9 13 H15.6 Z' fill='%23fff'/%3E%3Cpath d='M15.6 28.6 H19.2 C24.3 28.6 27.8 25.7 28.3 21.1 H24.1 C23.6 23.5 21.7 25 18.9 25 H15.6 Z' fill='%2393C5FD'/%3E%3Cpath d='M18.2 19 L21 16.2 L23.8 19 L21 21.8 Z' fill='%2338BDF8'/%3E%3C/svg%3E";

const ECP_FAVICON_DATA_URI =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 38 38'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='3' y1='3' x2='35' y2='35' gradientUnits='userSpaceOnUse'%3E%3Cstop offset='0%25' stop-color='%230EA5E9'/%3E%3Cstop offset='52%25' stop-color='%232356D8'/%3E%3Cstop offset='100%25' stop-color='%230E7490'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect x='2.5' y='2.5' width='33' height='33' rx='9.5' fill='url(%23g)'/%3E%3Cpath d='M10.4 10.8 C10.4 10 11.1 9.3 11.9 9.3 H27.5 L25.1 13.3 H14.4 V15.1 H10.4 Z' fill='%23fff'/%3E%3Crect x='10.4' y='17.1' width='3.9' height='3.9' rx='1.1' fill='%235EEAD4'/%3E%3Cpath d='M15.9 17.1 H25.6 L23.5 21 H15.9 Z' fill='%23fff'/%3E%3Cpath d='M10.4 23 H14.4 V24.7 H27.5 L25.1 28.7 H11.9 C11.1 28.7 10.4 28 10.4 27.2 Z' fill='%23BAE6FD'/%3E%3C/svg%3E";

function productLineHtmlPlugin(productLine: 'dmp' | 'ecp'): Plugin {
  const isEcp = productLine === 'ecp';
  const title = isEcp ? '智企 ECP' : '智企 DMP';
  const favicon = isEcp ? ECP_FAVICON_DATA_URI : DMP_FAVICON_DATA_URI;
  return {
    name: 'product-line-html-branding',
    transformIndexHtml(html) {
      return html
        .replace(/<title>.*?<\/title>/i, `<title>${title}</title>`)
        .replace(
          /<link\s+rel="icon"\s+type="image\/svg\+xml"\s+href="[^"]*"\s*\/>/i,
          `<link rel="icon" type="image/svg+xml" href="${favicon}" />`
        );
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const rawProductLine = (process.env.VITE_PRODUCT_LINE || env.VITE_PRODUCT_LINE || 'dmp')
    .trim()
    .toLowerCase();
  const productLine: 'dmp' | 'ecp' = rawProductLine === 'ecp' ? 'ecp' : 'dmp';

  return {
    plugins: [react(), productLineHtmlPlugin(productLine)],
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
  };
});
