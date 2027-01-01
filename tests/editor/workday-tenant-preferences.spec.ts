import { test, expect } from "@playwright/test";
import { openStore, DEFAULT_PROFILE_ID } from "../../packages/resume-api/src/database/store.ts";
import { createApiHandler } from "../../packages/resume-api/src/server/app.ts";

test("Workday editor exposes reusable answers without an employer", async ({
  page,
  baseURL,
}) => {
  const store = openStore(":memory:");
  const handler = createApiHandler(store, { origin: baseURL! });
  await page.route((url) => url.pathname.startsWith("/api/"), async (route) => {
    const request = route.request();
    const response = await handler({
      method: request.method(),
      url: new URL(request.url()),
      headers: request.headers(),
      readJson: async () => request.postDataJSON(),
    });
    await route.fulfill({ status: response.status, json: response.body });
  });
  try {
    await page.goto("/application-preferences");
    await page.getByRole("button", { name: "New preference" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Name", { exact: true }).fill("Workday tenant");
    await dialog.getByLabel("Job board").selectOption("workday");
    await expect(dialog.getByLabel("Are you at least 18 years of age?")).toBeVisible();
    await expect(dialog.getByLabel("Workday employer hostname")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Save preference" }).click();
    await expect(dialog).toHaveCount(0);
    const saved = store.listApplicationPreferences(DEFAULT_PROFILE_ID).find((p) => p.name === "Workday tenant");
    expect(saved?.data).not.toHaveProperty("employerHost");
    expect(saved?.data).not.toHaveProperty("accentureFormerEmployee");
  } finally {
    store.close();
  }
});
