import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // 前端单测只针对纯逻辑模块（过滤/排序/沙盒计算/契约常量），无需 DOM 环境。
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replace(/\\/g, '/');
          const nmIdx = normalized.lastIndexOf('/node_modules/');
          if (nmIdx !== -1) {
            // 只匹配最后一个 /node_modules/ 后的真实包路径，避免 .pnpm 对等依赖目录名（如 _react-dom@19）误命中其他 vendor 导致跨 chunk 循环引用
            const pkg = normalized.slice(nmIdx + '/node_modules/'.length);
            if (
              pkg.startsWith('@codemirror/') ||
              pkg.startsWith('@lezer/') ||
              pkg.startsWith('@uiw/react-codemirror/')
            ) {
              return 'vendor-codemirror';
            }
            if (pkg.startsWith('@dnd-kit/')) {
              return 'vendor-dnd';
            }
            if (
              pkg.startsWith('react-dom/') ||
              pkg.startsWith('react/') ||
              pkg.startsWith('scheduler/')
            ) {
              return 'vendor-react';
            }
            if (pkg.startsWith('@tanstack/')) {
              return 'vendor-tanstack';
            }
            if (pkg.startsWith('yaml/') || pkg.startsWith('zod/') || pkg.startsWith('ipaddr.js/')) {
              return 'vendor-parsing';
            }
            if (pkg.startsWith('lucide-react/')) {
              return 'vendor-icons';
            }
            if (pkg.startsWith('@radix-ui/')) {
              return 'vendor-radix';
            }
          }
          if (normalized.includes('/packages/shared/')) {
            return 'subdeck-shared';
          }
          if (normalized.includes('/packages/engine/')) {
            return 'subdeck-engine';
          }
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
      '/sub': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
});
