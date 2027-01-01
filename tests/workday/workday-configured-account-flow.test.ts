import { it, expect, vi } from "vitest";
import { chromium, type Browser } from "playwright";
import {
  prepareApplication,
  continueApplication,
  closeApplication,
} from "../../packages/job-boards/automation.ts";
import { emptyCandidate } from "../../packages/job-application-autofill/src/index.ts";

it("ignores shared Workday passwords for user sessions and supports manual sign-in", async () => {
  vi.stubEnv("WORKDAY_USER_EMAIL", "shared@example.com");
  vi.stubEnv("WORKDAY_PASSWORD", "shared-password-fixture");
  const browser = await chromium.launch({ headless: true });
  const url = "https://workday.wd5.myworkdayjobs.com/en-US/Workday/job/123";
  let page: Awaited<ReturnType<typeof browser.newPage>>;
  const launchBrowser = async () =>
    ({
      newContext: async () => {
        const context = await browser.newContext();
        page = await context.newPage();
        await page.route("**/*", (route) =>
          route.fulfill({
            contentType: "text/html",
            body: `<h1>Sign In</h1><label>Email Address<input id="email"></label><label>Password<input id="password" type="password"></label><button data-automation-id="signInSubmitButton" onclick="document.body.innerHTML='<h1>My Information</h1>'">Sign In</button>`,
          }),
        );
        return { newPage: async () => page };
      },
      close: () => browser.close(),
    }) as unknown as Browser;
  let session;
  try {
    session = await prepareApplication({
      jobId: "configured-flow",
      jobUrl: url,
      profileId: "account-without-vault",
      profile: emptyCandidate,
      resume: { fileName: "resume.pdf", buffer: Buffer.from("%PDF-fixture") },
      accountSetupRequired: false,
      company: "Workday",
      launchBrowser,
    });
    expect(session.state).toBe("login_required");
    expect(await page!.locator("#password").inputValue()).toBe("");
    expect(await page!.locator("#email").inputValue()).toBe("");
    await page!.setContent("<main><h1>My Information</h1><label>First Name<input></label></main>");
    await continueApplication(session.id);
    await page!.setContent(
      '<main><h1>Upload your resume</h1><label>Resume<input type="file"></label><button onclick="window.navigationClicks = (window.navigationClicks || 0) + 1">Save and Continue</button></main>',
    );
    const continued = await continueApplication(session.id);
    expect(continued.filled).toContain("resume");
    expect(await page!.evaluate(() => (window as unknown as { navigationClicks?: number }).navigationClicks ?? 0)).toBe(0);
  } finally {
    vi.unstubAllEnvs();
    if (session) await closeApplication(session.id);
    else await browser.close();
  }
}, 30000);
