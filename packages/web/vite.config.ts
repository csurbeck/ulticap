import react from "@vitejs/plugin-react";
import { handleImport } from "@ulticap/server";
import { defineConfig, type Connect, type Plugin } from "vite";

/** Serves the API alongside the app. There's no separate server to run yet. */
function api(): Plugin {
  const serve = (middlewares: Connect.Server) =>
    void middlewares.use("/api/import", (req, res) => void handleImport(req, res));
  return {
    name: "ulticap-api",
    configureServer: ({ middlewares }) => serve(middlewares),
    configurePreviewServer: ({ middlewares }) => serve(middlewares),
  };
}

export default defineConfig({ plugins: [react(), api()], server: { port: 5180, strictPort: true } });
