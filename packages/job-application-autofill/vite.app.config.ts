import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  build: { outDir: "dist-app" },
  server: {
    host: "0.0.0.0",
    port: 5173,
    hmr: true,
    // Docker bind mounts may not propagate native filesystem events.
    watch: {
      usePolling: process.env.CHOKIDAR_USEPOLLING === "true",
      interval: 300,
    },
    proxy: {
      "/api": process.env.VITE_API_PROXY_TARGET || "http://127.0.0.1:4177",
      "/vnc": {
        target: process.env.VITE_API_PROXY_TARGET || "http://127.0.0.1:4177",
        ws: true,
      },
    },
  },
});
