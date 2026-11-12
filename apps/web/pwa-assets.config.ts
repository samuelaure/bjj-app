import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config';

// Regenerate the PNG icons after changing public/favicon.svg: `pnpm --filter @bjj/web icons`.
// The generated PNGs are committed so builds do not need sharp's native binary.
export default defineConfig({
  preset: minimal2023Preset,
  images: ['public/favicon.svg'],
});
