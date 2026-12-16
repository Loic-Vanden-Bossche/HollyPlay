import { defineConfig } from 'vite';
export default defineConfig({
  build: {
    target: 'es2022',
    rollupOptions: {
      input: {
        library: 'src/library.tsx',
        moonlight: 'src/moonlight.ts',
        viewer: 'src/viewer.ts',
        quality: 'src/features/settings/quality.ts',
        locale: 'src/locale.ts',
        launch: 'src/launch.ts',
        'admin-pair': 'src/admin-pair.ts',
        dualsense: 'src/dualsense.ts',
        'catalog-locale': 'src/catalog-locale.ts',
      },
      preserveEntrySignatures: 'strict',
      output: { entryFileNames: '[name].js', chunkFileNames: 'hp-[hash].js', hashCharacters: 'hex' },
    },
  },
  esbuild: { jsx: 'automatic' },
});
