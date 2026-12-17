import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  server: {
    host: true,
    // Keep the browser's Host header: the server only trusts requests that reach it as localhost,
    // so a phone opening the dev server over the LAN still has to pair.
    proxy: { "/api": { target: "http://localhost:5050", changeOrigin: false } },
  },
});
