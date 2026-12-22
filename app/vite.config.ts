import { defineConfig } from "vite";

// While developing, BRIDGE points the app at a running bridge: BRIDGE=http://192.168.1.20:4710 pnpm dev
const { BRIDGE } = process.env;

export default defineConfig({ server: { proxy: BRIDGE ? { "/api": BRIDGE } : undefined } });
