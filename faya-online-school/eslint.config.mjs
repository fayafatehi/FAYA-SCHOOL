import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // This app loads page data from the API inside effects via `load()` callbacks
  // (setLoading/setRows fire synchronously). That is an intentional fetch-on-mount
  // pattern shared by every list page, so the cascading-render heuristic is off.
  {
    rules: {
      "react-hooks/set-state-in-effect": "off",
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // The ZCode Sites deployment staging directory: built output, never source.
    ".zcode-site/**",
  ]),
]);

export default eslintConfig;
