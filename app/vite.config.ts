import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// On `vite build` we target a GitHub Pages project site served under
// https://<user>.github.io/poe2-skilltree/. Dev keeps base "/".
export default defineConfig(({ command }) => ({
  base: command === "build" ? "/poe2-skilltree/" : "/",
  // Pages caches public asset URLs independently of the hashed application bundle.
  // Pin every atlas and image request to this deployment, not just the tree revision.
  define: {
    __ASSET_VERSION__: JSON.stringify(process.env.GITHUB_SHA || Date.now().toString(36)),
  },
  plugins: [react()],
  server: {
    host: true,
    port: 5173,
  },
}));
