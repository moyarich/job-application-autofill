import { expect, test } from "@playwright/test";

test("detected job details can be reviewed and edited without expanding the entire form", async ({ page }) => {
  await page.route((url) => url.pathname.startsWith("/api/"), async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.includes("job-metadata")) {
      await route.fulfill({ json: {
        company: "Example Corp",
        role: "Software Engineer",
        details: {
          location: "Chicago, IL",
          employmentType: "FULL_TIME",
          requisitionId: "JR123",
          salary: "$100,000",
          description: "Build useful tools.",
        },
      } });
      return;
    }
    if (path === "/api/profiles") {
      await route.fulfill({ json: { profiles: [{ id: "default", name: "Default" }], defaultProfileId: "default" } });
      return;
    }
    await route.fulfill({ json: { revision: 1, profile: {}, jobs: [], resumes: [], contacts: [] } });
  });
  await page.goto("/applications?profile=default");
  await page.getByRole("button", { name: "Add application" }).first().click();
  await page.getByLabel("Job posting URL").fill("https://example.com/jobs/software-engineer");
  const details = page.locator(".detected-job-summary");
  await expect(details).toBeVisible();
  await expect(details).not.toHaveAttribute("open", "");
  await details.locator("summary").first().click();
  await expect(details).toHaveAttribute("open", "");
  await expect(details.getByLabel("Location")).toHaveValue("Chicago, IL");
  const description = page.locator(".detected-description");
  await expect(description).not.toHaveAttribute("open", "");
  await description.locator("summary").click();
  await description.getByRole("button", { name: "Markdown" }).click();
  await description.getByRole("textbox", { name: "Job description Markdown" }).fill("Updated **description**.");
  await expect(description.getByRole("textbox", { name: "Job description Markdown" })).toHaveValue("Updated **description**.");
});
