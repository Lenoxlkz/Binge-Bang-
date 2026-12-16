import { defineConfig, globalIgnores } from "eslint/config";
import next from "eslint-config-next";

export default defineConfig([
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "kino-plugin/**",
    ".vault/**",
    "scripts/**",
    "src/**",
    "vite.config.ts",
    "plugin.js",
    "kino.d.ts",
  ]),
  {
    extends: [...next],
  },
]);
