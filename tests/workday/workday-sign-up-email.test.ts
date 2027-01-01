import { it, expect } from "vitest";
import { chromium } from "playwright";
import { helpWorkdaySignUp } from "../../packages/job-boards/boards/workday/workday-sign-up.ts";

it("fills a visible registration email when the labeled input is hidden or absent", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.route("**/*", (route) =>
      route.fulfill({ contentType: "text/html", body: "<h1>Create Account</h1>" }),
    );
    await page.goto("https://workday.wd5.myworkdayjobs.com/create-account");
    for (const hidden of ["", '<label hidden>Email Address<input type="email"></label>']) {
      await page.setContent(
        '<h1>Create Account</h1>' + hidden +
        '<input id="registration-email" type="email"><input type="password"><button>Create Account</button>',
      );
      const result = await helpWorkdaySignUp(page, {
        WORKDAY_USER_EMAIL: "fixture@example.com",
      });
      expect(result).toEqual({ state: "manual_required", emailFilled: true });
      expect(await page.locator("#registration-email").inputValue()).toBe("fixture@example.com");
      expect(await page.locator('input[type="password"]').inputValue()).toBe("");
    }
  } finally {
    await browser.close();
  }
}, 30000);
