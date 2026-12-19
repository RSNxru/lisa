import { defineConfig } from 'tsup';

// Empaqueta la app con sus paquetes internos (@lisa/*); dependencias npm quedan externas.
export default defineConfig({
  entry: ['src/main.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node24',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  splitting: false,
  noExternal: [/^@lisa\//],
  // Dependencias CJS empaquetadas (p. ej. require('assert')) necesitan un require real en ESM.
  banner: {
    js: "import { createRequire as __lisaCreateRequire } from 'node:module'; const require = __lisaCreateRequire(import.meta.url);",
  },
});
