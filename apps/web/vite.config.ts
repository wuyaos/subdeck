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
          if (id.includes('node_modules')) {
            if (
              id.includes('@codemirror') ||
              id.includes('@lezer') ||
              id.includes('@uiw/react-codemirror')
            ) {
              return 'vendor-codemirror';
            }
            if (id.includes('@dnd-kit')) {
              return 'vendor-dnd';
            }
            if (id.includes('react-dom') || id.includes('/react/') || id.includes('scheduler')) {
              return 'vendor-react';
            }
            if (id.includes('@tanstack')) {
              return 'vendor-tanstack';
            }
            if (id.includes('/yaml/') || id.includes('/zod/') || id.includes('ipaddr.js')) {
              return 'vendor-parsing';
            }
            if (id.includes('lucide-react')) {
              return 'vendor-icons';
            }
          }
          if (id.includes('/packages/shared/') || id.includes('\\packages\\shared\\')) {
            return 'subdeck-shared';
          }
          if (id.includes('/packages/engine/') || id.includes('\\packages\\engine\\')) {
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
