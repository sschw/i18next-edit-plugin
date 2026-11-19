import { defineConfig } from 'vite';
import dts from 'vite-plugin-dts';

export default defineConfig({
  plugins: [dts({ include: ['src'], tsconfigPath: './tsconfig.build.json' })],
  build: {
    lib: {
      entry: 'src/index.ts',
      formats: ['es'],
      fileName: 'index',
    },
    minify: true,
    sourcemap: true,
    rolldownOptions: {
      external: [/^i18next(\/.*)?$/, 'jsonc-parser'],
    },
  },
});
