import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Data local (AAAA-MM-DD) em que o painel foi compilado. No MSI é o dia em que a versão foi gerada; o cabeçalho a mostra.
const now = new Date();
const buildDate = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, "0")).join("-");

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: { __BUILD_DATE__: JSON.stringify(buildDate) },
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  server: {
    host: true,
    // `npm run msi` copies node.exe into installer/out while it is locked; watching it crashed `npm run dev` (EBUSY).
    watch: { ignored: ["**/installer/out/**"] },
    // Keep the browser's Host header: the server only trusts requests that reach it as localhost,
    // so a phone opening the dev server over the LAN still has to pair.
    // PORT is shared with server/index.mjs, so `PORT=5051 npm run dev` works next to an installed copy on 5050.
    proxy: { "/api": { target: `http://localhost:${process.env.PORT || 5050}`, changeOrigin: false } },
  },
});
