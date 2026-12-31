import { defineConfig } from 'vite';
// 相对路径：GitHub Pages 的子目录和自有域名都能直接用
export default defineConfig({ base: './', build: { chunkSizeWarningLimit: 1200 } });
