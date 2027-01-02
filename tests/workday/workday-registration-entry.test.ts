import { expect, it } from "vitest";
import { chromium } from "playwright";
import { formState } from "../../packages/job-boards/index.ts";
import { openWorkdayApplication } from "../../packages/job-boards/boards/workday/workday-login.ts";
import { openWorkdayRegistrationGateway } from "../../packages/job-boards/boards/workday/workday-sign-up.ts";

it("pauses on Workday's security check before account setup", () => {
  expect(formState("Security Check\n\nSupport ID: test")).toBe("manual_intervention");
});

it("opens email registration on a direct resume application", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.route("**/*", route => route.fulfill({
      contentType: "text/html",
      body: `<button onclick="this.hidden=true; emailButton.hidden=false">Sign In</button>
        <button hidden id="emailButton" onclick="this.hidden=true; createLink.hidden=false">Sign in with email</button>
        <a hidden id="createLink" href="#signup">Create Account</a>`,
    }));
    await page.goto("https://zebra.wd501.myworkdayjobs.com/en-US/Zebra_careers/job/test/apply/autofillWithResume");
    await openWorkdayApplication(page);
    await openWorkdayRegistrationGateway(page);
    expect(await page.getByRole("link", { name: "Create Account" }).isVisible()).toBe(true);
  } finally {
    await browser.close();
  }
}, 10000);
