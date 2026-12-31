import { test, expect } from "@playwright/test";
import { openStore, DEFAULT_PROFILE_ID } from "../../packages/resume-api/src/database/store.ts";
import { createApiHandler } from "../../packages/resume-api/src/server/app.ts";

test("Workday editor shows Accenture questions only for its exact employer host", async ({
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
    const host = dialog.getByLabel("Workday employer hostname");
    const questions = dialog.getByRole("heading", {
      name: "Accenture — screening questions",
    });
    await expect(questions).toHaveCount(0);
    await host.fill("kcura.wd1.myworkdayjobs.com");
    await expect(questions).toHaveCount(0);
    await host.fill("accenture.wd103.myworkdayjobs.com");
    await expect(questions).toBeVisible();
    await expect(dialog.getByLabel("Are you at least 18 years of age?")).toBeVisible();
    await host.fill("kcura.wd1.myworkdayjobs.com");
    await expect(questions).toHaveCount(0);
    await dialog.getByRole("button", { name: "Save preference" }).click();
    await expect(dialog).toHaveCount(0);
    const saved = store.listApplicationPreferences(DEFAULT_PROFILE_ID).find((p) => p.name === "Workday tenant");
    expect(saved?.data).toMatchObject({ employerHost: "kcura.wd1.myworkdayjobs.com" });
    expect(saved?.data).not.toHaveProperty("accentureFormerEmployee");
  } finally {
    store.close();
  }
});
