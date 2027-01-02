// Existing UI specs supply their own API fixtures. Account specs route /auth/*
// to an isolated Node server instead.
import { mergeConfig, type ViteDevServer } from "vite";
import app from "../../packages/job-application-autofill/vite.app.config.ts";
export default mergeConfig(app, {
  plugins: [
    {
      name: "fixture-account",
      configureServer(server: ViteDevServer) {
        server.middlewares.use("/auth", (req, res) => {
          res.setHeader("Content-Type", "application/json");
          res.end(
            JSON.stringify({
              username: "Fixture",
              profileId: "00000000-0000-4000-8000-000000000001",
              admin: true,
              expires: Date.now() + 1800000,
            }),
          );
        });
      },
    },
  ],
});
