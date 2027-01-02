import { expect, test } from "@playwright/test";
import { createApiHandler } from "../../packages/job-application-api/src/server/app.ts";
import { createNodeServer } from "../../packages/job-application-api/src/server/node.ts";
import { openStore } from "../../packages/job-application-api/src/database/store.ts";

test("register, switch accounts and sign back into the original profile", async ({
  page,
  baseURL,
}) => {
  const store = openStore(":memory:");
  const server = createNodeServer(
    createApiHandler(store, { origin: baseURL! }),
    baseURL!,
  );
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Missing port");
    await page.route(
      (url) => /^\/(api|auth)\//.test(url.pathname),
      async (route) => {
        const url = new URL(route.request().url());
        url.port = String(address.port);
        const response = await route.fetch({ url: url.href });
        await route.fulfill({ response });
      },
    );
    const password = "a long local fixture password";
    async function enter(username: string, register: boolean) {
      if (register)
        await page.getByRole("button", { name: "Create account" }).click();
      await page.getByLabel("Username").fill(username);
      await page.getByLabel("Password", { exact: true }).fill(password);
      if (register) await page.getByLabel("Confirm password").fill(password);
      await page
        .getByRole("button", {
          name: register ? "Create account" : "Sign in",
          exact: true,
        })
        .click();
      await expect(
        page.getByRole("button", { name: "Sign out" }),
      ).toBeVisible();
      await page.goto("/profile");
      await expect(
        page.locator("main strong").filter({ hasText: username }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "New profile" }),
      ).toHaveCount(0);
    }
    await page.goto("/applications");
    await expect(
      page.getByRole("button", { name: "Create account" }),
    ).toBeVisible();
    await enter("alice", true);
    await page.getByRole("button", { name: "Sign out" }).click();
    await enter("bruno", true);
    await expect(page.getByText("alice", { exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Sign out" }).click();
    await enter("alice", false);
    expect(store.listProfiles()).toHaveLength(2);
  } finally {
    server.close();
    store.close();
  }
});

test("the dashboard recovers when the API starts after the web server", async ({ page }) => {
  let ready = false;
  await page.route("**/auth/session", (route) =>
    ready ? route.fulfill({ body: "null", contentType: "application/json" }) : route.abort(),
  );
  await page.goto("/");
  await expect(page.getByText(/Reconnecting to API/)).toBeVisible();
  ready = true;
  await expect(page.getByText("Sign in", { exact: true }).first()).toBeVisible({
    timeout: 10000,
  });
});
