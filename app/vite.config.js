import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// base "./" — the app deploys as a subdirectory of jinxefg.github.io
// (…/mutoscope/), same ritual as Read Later on Vercel subpaths.
export default defineConfig({
  base: "./",
  plugins: [react()],
});
