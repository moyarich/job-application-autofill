import { expect, test } from "@playwright/test";

test("contact address fields use searchable cascading selectors with manual entry", async ({ page }) => {
  await page.route((url) => url.pathname.startsWith("/api/"), async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/profiles") {
      await route.fulfill({
        json: {
          profiles: [{ id: "default", name: "Default" }],
          defaultProfileId: "default",
        },
      });
      return;
    }
    await route.fulfill({
      json: { revision: 1, profile: {}, jobs: [], resumes: [], contacts: [] },
    });
  });

  await page.goto("/contacts?profile=default");
  await page.getByRole("button", { name: "New contact" }).click();
  const country = page.getByRole("combobox", { name: "Country" });
  await country.fill("United States");
  await page.getByRole("option", { name: "United States" }).click();

  const state = page.getByRole("combobox", { name: "State or region" });
  await state.fill("Illinois");
  await page.getByRole("option", { name: "Illinois" }).click();

  const city = page.getByRole("combobox", { name: "City" });
  await city.fill("Chicago");
  await page.getByRole("option", { name: "Chicago", exact: true }).click();

  await expect(country).toHaveValue("");
  await expect(page.locator("#contact-country").locator("..").locator("..")).toContainText("United States");
  await expect(page.locator("#contact-state").locator("..").locator("..")).toContainText("Illinois");
  await expect(page.locator("#contact-city").locator("..").locator("..")).toContainText("Chicago");

  await page.getByLabel("Street address").fill("123 Main St");
  await page.getByLabel("Postal code").fill("60601");

  // Changing country clears a stale state/city selection without changing street details.
  await country.fill("Canada");
  await page.getByRole("option", { name: "Canada" }).click();
  await expect(page.locator("#contact-state").locator("..")).not.toContainText("Illinois");
  await expect(page.locator("#contact-city").locator("..")).not.toContainText("Chicago");
  await expect(page.getByLabel("Street address")).toHaveValue("123 Main St");
  await expect(page.getByLabel("Postal code")).toHaveValue("60601");
});
