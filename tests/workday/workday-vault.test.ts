import { pendingRegistrationLogin } from "../../packages/job-boards/registration-observer.ts";
import { expect, it, vi } from "vitest";
import { chromium } from "playwright";
import { prepareEmployerSignUp } from "../../packages/job-boards/account-sign-up.ts";
import { flushRegistrationCredentials } from "../../packages/job-boards/registration-observer.ts";
import { emptyCandidate } from "../../packages/job-application-autofill/src/index.ts";
import * as vault from "../../packages/job-boards/credential-store.ts";

vi.mock("../../packages/job-boards/credential-store.ts", async (importOriginal) => ({
  ...await importOriginal<typeof vault>(),
  vaultEnabled: () => true,
  readEmployerCredentials: vi.fn(async () => null),
  saveEmployerCredentials: vi.fn(),
}));

it("creates a unique Accenture login, waits for verification and retries a failed vault save", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const url =
      "https://accenture.wd103.myworkdayjobs.com/AccentureCareers/job/Chicago-Accenture-Tower-Corp/Technology-Digital-Senior-Developer---Utilities_R00363415/";
    await page.route("**/*", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<h1>Create Account</h1><label>Email Address<input></label>
       <label>Password<input type="password"></label>
       <label>Verify Password<input type="password"></label>
       <button onclick="document.querySelector('h1').innerText='Verify email'">Create Account</button>`,
      }),
    );
    await page.goto(url);
    const profile = {
      ...emptyCandidate,
      contact: { ...emptyCandidate.contact, email: "fixture@example.com" },
    };
    const accountId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const options = { accountId, profileId: "candidate", submitConfigured: true };
    const result = await prepareEmployerSignUp(
      page,
      url,
      "Accenture",
      profile,
      options,
    );
    expect(result).toMatchObject({
      submitted: true,
      credentialSource: "generated",
    });
    const password = await page
      .getByLabel("Password", { exact: true })
      .inputValue();
    expect(password.length).toBeGreaterThan(18);
    expect(await page.getByLabel("Verify Password").inputValue()).toBe(
      password,
    );
    expect(JSON.stringify(result)).not.toContain(password);
    await flushRegistrationCredentials(page);
    expect(vault.saveEmployerCredentials).not.toHaveBeenCalled();
    const host = new URL(url).hostname;
    expect(pendingRegistrationLogin(page, "candidate", host, accountId)?.password).toBe(
      password,
    );
    expect(pendingRegistrationLogin(page, "other", host, accountId)).toBeUndefined();
    expect(
      pendingRegistrationLogin(
        page,
        "candidate",
        "other.wd103.myworkdayjobs.com",
        accountId,
      ),
    ).toBeUndefined();
    expect(pendingRegistrationLogin(page, "candidate", host, "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb")).toBeUndefined();
    vi.mocked(vault.saveEmployerCredentials).mockRejectedValueOnce(
      new Error("locked"),
    );
    await page.setContent(
      "<button>Sign Out</button><label>First Name *<input></label>",
    );
    await expect(flushRegistrationCredentials(page)).rejects.toThrow(/vault/);
    await Promise.all([
      flushRegistrationCredentials(page),
      flushRegistrationCredentials(page),
    ]);
    expect(vault.saveEmployerCredentials).toHaveBeenCalledTimes(2);
    expect(pendingRegistrationLogin(page, "candidate", host, accountId)).toBeUndefined();
    expect(vault.saveEmployerCredentials).toHaveBeenCalledWith(
      "candidate",
      expect.objectContaining({ host: new URL(url).hostname }),
      { email: profile.contact.email, password },
      accountId,
    );
    vi.mocked(vault.readEmployerCredentials).mockResolvedValue({
      email: profile.contact.email,
      password,
    });
    await page.goto(url);
    expect(
      (await prepareEmployerSignUp(page, url, "Accenture", profile, options))
        .state,
    ).toBe("not_required");
    expect(
      await page.getByLabel("Password", { exact: true }).inputValue(),
    ).toBe("");
  } finally {
    await browser.close();
  }
}, 15000);
