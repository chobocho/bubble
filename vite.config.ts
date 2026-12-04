/// <reference types="vitest/config" />
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

/**
 * 파비콘(gamemaker '버블 슈터' 묶음의 버블 로고)을 data URI 로 <head> 에 넣는다.
 * 릴리스는 index.html 한 파일이어야 하므로 별도 favicon 파일을 둘 수 없다.
 */
function inlineFavicon(): Plugin {
  const file = fileURLToPath(new URL('./src/assets/favicon.png', import.meta.url));
  return {
    name: 'inline-favicon',
    transformIndexHtml() {
      const href = `data:image/png;base64,${readFileSync(file).toString('base64')}`;
      return [{ tag: 'link', attrs: { rel: 'icon', type: 'image/png', href }, injectTo: 'head' }];
    },
  };
}

export default defineConfig({
  plugins: [inlineFavicon(), viteSingleFile()],
  build: {
    outDir: 'release',
    emptyOutDir: true,
    assetsInlineLimit: 100_000_000,
    cssCodeSplit: false,
  },
  test: { environment: 'node' },
});
