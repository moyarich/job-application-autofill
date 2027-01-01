import { checkVault, vaultMode } from "@moyarich/job-boards/automation";
import { basename, dirname, resolve } from "node:path";
import { openStore } from "./src/database/store.ts";
import { createApiHandler } from "./src/server/app.ts";
import { createNodeServer } from "./src/server/node.ts";
import { createAuthenticatedVncBridge } from "./src/server/vnc-auth.ts";

// Local development loads .env; container builds supply environment variables.
try {
  process.loadEnvFile(
    resolve(
      basename(import.meta.dirname) === "dist"
        ? dirname(import.meta.dirname)
        : import.meta.dirname,
      "../../.env",
    ),
  );
} catch (error) {
  if (!(error instanceof Error && "code" in error && error.code === "ENOENT"))
    throw error;
}
const port = Number(process.env.AUTOFILL_PORT || 4177);
const host = process.env.AUTOFILL_HOST || "127.0.0.1";
const origin = process.env.AUTOFILL_ORIGIN || "http://localhost:5173";
// Process-wide employer credentials cannot be assigned to one signed-in user.
for(const key of ["WORKDAY_USERNAME","WORKDAY_USER_EMAIL","WORKDAY_PASSWORD","RESUME_SITE_EMAIL","RESUME_SITE_PASSWORD"])delete process.env[key];
const store = openStore();
if (vaultMode() === "automatic") {
  void checkVault().catch(() => console.warn("Vaultwarden unavailable. Check Connections before applying."));
}
const handler = createApiHandler(store, { origin });
// Runs only while the local API is alive. No timers are created by openStore().
const scheduleTimer = setInterval(() => {
  void store.runDueConnectionSchedules().catch(() => {
    console.error("Connection scheduler tick failed.");
  });
}, 60000);
scheduleTimer.unref();
// Password stays in Node; only the loopback RFB adapter can reach x11vnc.
if (process.env.CONTAINER_MODE === "true")
  createAuthenticatedVncBridge(process.env.WEB_VNC_PASSWORD ?? "").listen(
    5901,
    "127.0.0.1",
  );
createNodeServer(handler, origin).listen(port, host, () =>
  console.log(
    "job-application-autofill local API listening on " + host + ":" + port,
  ),
);
