import { it, expect, vi } from "vitest";
import { chromium, type Browser } from "playwright";
import {
  prepareApplication,
  continueApplication,
  closeApplication,
} from "../../packages/job-boards/automation.ts";
import { emptyCandidate } from "../../packages/job-application-autofill/src/index.ts";
import * as vault from "../../packages/job-boards/credential-store.ts";

vi.mock("../../packages/job-boards/credential-store.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof vault>()),
  readEmployerCredentials: vi.fn(),
  vaultEnabled: vi.fn(),
  workdayAccountAction: vi.fn(),
}));

const accountId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const otherAccountId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const profileId = "candidate";
const storedCredentials = {
  email: "account-fixture@example.com",
  password: "account-fixture-password",
};

it.each(["disabled", "empty", "stored"] as const)(
  "uses only account-owned Workday credentials (%s) and preserves pending resume upload",
  async (vaultState) => {
    vi.stubEnv("EMPLOYER_CREDENTIAL_STORE", vaultState === "disabled" ? "" : "bitwarden");
    vi.stubEnv("WORKDAY_USERNAME", "shared-fixture@example.com");
    vi.stubEnv("WORKDAY_USER_EMAIL", "shared-fixture@example.com");
    vi.stubEnv("WORKDAY_PASSWORD", "shared-fixture-password");
    vi.mocked(vault.vaultEnabled).mockReturnValue(vaultState !== "disabled");
    vi.mocked(vault.workdayAccountAction).mockImplementation(async (_profile, _identity, requested) => requested === "login" || vaultState === "stored" ? "login" : "signup");
    vi.mocked(vault.readEmployerCredentials).mockReset();
    vi.mocked(vault.readEmployerCredentials).mockImplementation(async (profile, _identity, owner) =>
      vaultState === "stored" && profile === profileId && owner === accountId
        ? storedCredentials
        : null,
    );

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
              body: `<h1>Sign In</h1>
                <label>Email Address<input id="email"></label>
                <label>Password<input id="password" type="password"></label>
                <button data-automation-id="signInSubmitButton" onclick="window.submittedLogin = { email: document.getElementById('email').value, password: document.getElementById('password').value }; document.body.innerHTML='<h1>My Information</h1>'">Sign In</button>
                <button onclick="document.body.innerHTML='<h1>Wrong global button</h1>'">Sign In</button>`,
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
        profileId,
        accountId,
        profile: emptyCandidate,
        resume: { fileName: "resume.pdf", buffer: Buffer.from("%PDF-fixture") },
        accountSetupRequired: true,
        company: "Workday",
        launchBrowser,
      });
      const submittedLogin = await page!.evaluate(
        () => (window as unknown as { submittedLogin?: typeof storedCredentials }).submittedLogin,
      );

      if (vaultState === "stored") {
        expect(session.state).toBe("ready_for_review");
        expect(await page!.locator("h1").innerText()).toBe("My Information");
        expect(submittedLogin).toEqual(storedCredentials);
      } else {
        expect(session.state).toBe("login_required");
        expect(await page!.locator("h1").innerText()).toBe("Sign In");
        expect(await page!.locator("#email").inputValue()).toBe("");
        expect(await page!.locator("#password").inputValue()).toBe("");
        expect(submittedLogin).toBeUndefined();
      }
      if (vaultState === "disabled") {
        expect(vault.readEmployerCredentials).not.toHaveBeenCalled();
      } else {
        expect(vault.readEmployerCredentials).toHaveBeenCalledWith(
          profileId,
          expect.objectContaining({ host: new URL(url).hostname }),
          accountId,
        );
        for (const [profile, , owner] of vi.mocked(vault.readEmployerCredentials).mock.calls) {
          expect(profile).toBe(profileId);
          expect(owner).toBe(accountId);
        }
      }

      // No upload control is present yet. Simulate manual login/navigation
      // and retry on the actual upload step, including for a disabled vault.
      expect(session.missing).not.toContain("resume");
      await page!.setContent(
        '<main><h1>Upload your resume</h1><label>Resume<input type="file"></label><button onclick="window.navigationClicks = (window.navigationClicks || 0) + 1">Save and Continue</button></main>',
      );
      await expect(continueApplication(session.id, undefined, undefined, otherAccountId)).rejects.toThrow(/Unknown or expired/);
      await expect(closeApplication(session.id, otherAccountId)).rejects.toThrow(/Unknown or expired/);
      const continued = await continueApplication(session.id, undefined, undefined, accountId);
      expect(continued.filled).toContain("resume");
      expect(
        await page!.evaluate(
          () =>
            (window as unknown as { navigationClicks?: number })
              .navigationClicks ?? 0,
        ),
      ).toBe(0);
      expect(
        await page!
          .locator('input[type="file"]')
          .evaluate((input) => (input as HTMLInputElement).files?.[0]?.name),
      ).toBe("resume.pdf");
    } finally {
      vi.unstubAllEnvs();
      if (session) await closeApplication(session.id, accountId);
      else await browser.close();
    }
  },
  45000,
);
