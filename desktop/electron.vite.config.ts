import { defineConfig, externalizeDepsPlugin } from "electron-vite";

const bundledMainDeps = ["wink-nlp", "wink-eng-lite-web-model"];

export default defineConfig({
  main: {
    build: {
      rollupOptions: {
        output: {
          entryFileNames: "[name].cjs",
          format: "cjs",
        },
      },
    },
    plugins: [externalizeDepsPlugin({ exclude: bundledMainDeps })],
  },
  preload: {
    build: {
      rollupOptions: {
        output: {
          entryFileNames: "[name].cjs",
          format: "cjs",
        },
      },
    },
    plugins: [externalizeDepsPlugin()],
  },
  renderer: {},
});
