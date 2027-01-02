import { checkAccentureConsent } from "./boards/workday/automatic.ts";
import { randomBytes } from "node:crypto";
import type { Page, Locator } from "playwright";
import type { Resume } from "@moyarich/resume";
import { adapterForUrl } from "./index.ts";
import { readEmployerCredentials, vaultEnabled } from "./credential-store.ts";
import { observeRegistration } from "./registration-observer.ts";
import { employerAccountIdentity } from "./employer-account.ts";

export type AccountSetupResult = {
  state: "unavailable" | "not_required" | "prepared" | "manual_required";
  filled: string[];
  missing: string[];
  submitted?: boolean;
  credentialSource?: "generated" | "configured" | "provided" | "none";
};

/**
 * Fill employer registration from tenant-scoped credentials. Submit only when
 * the caller requests configured signup; leave consent and challenges untouched.
 * Passwords never appear in returned state or persistent application records.
 */
export async function prepareEmployerSignUp(
  page: Page,
  jobUrl: string,
  company: string,
  profile: Resume,
  {
    openRegistration = true,
    password,
    submitConfigured = false,
    communications = false,
    profileId,
    accountId,
  }: {
    openRegistration?: boolean;
    password?: string;
    submitConfigured?: boolean;
    communications?: boolean;
    profileId?: string;
    accountId?: string;
  } = {},
): Promise<AccountSetupResult> {
  const identity = employerAccountIdentity(jobUrl, company);
  const unavailable: AccountSetupResult = {
    state: "unavailable",
    filled: [],
    missing: [],
  };
  if (!identity) return unavailable;
  const safe = () => {
    try {
      const url = new URL(page.url());
      return (
        url.protocol === "https:" &&
        !url.port &&
        url.hostname.toLowerCase() === identity.host &&
        !url.username &&
        !url.password
      );
    } catch {
      return false;
    }
  };
  if (!safe()) return unavailable;
  const adapter = adapterForUrl(jobUrl);
  const override = profileId && vaultEnabled(accountId)
    ? await readEmployerCredentials(profileId, identity, accountId)
    : null;
  const useVault =
    identity.provider === "workday" && profileId && vaultEnabled(accountId);
  // Never register an existing vault login or reuse a shared environment password.
  if (useVault && override)
    return { state: "not_required", filled: [], missing: [] };
  const generated =
    useVault && submitConfigured && !password && profile.contact.email?.trim()
      ? {
          email: profile.contact.email.trim(),
          password: randomBytes(15).toString("base64url") + "aA7!",
        }
      : null;
  const configured = useVault
    ? generated
    : (accountId ? null : (override ?? adapter?.accountCredentials?.(page.url(), identity.host)));
  const signupPassword = password ?? configured?.password;
  const credentialSource = password
    ? ("provided" as const)
    : generated
      ? ("generated" as const)
      : configured
        ? ("configured" as const)
        : ("none" as const);
  const visible = async (locator: Locator) =>
    locator.isVisible({ timeout: 500 }).catch(() => false);
  const signupPage = async () => {
    if (!safe()) return false;
    const url = new URL(page.url());
    const heading = page
      .getByRole("heading", {
        name: /^(?:create (?:an? |your )?account|sign up|register(?: an account)?)$/i,
      })
      .first();
    return (
      /(?:create[ -]?account|sign[ -]?up|register|registration)/i.test(
        url.pathname,
      ) || (await visible(heading))
    );
  };
  if (
    openRegistration &&
    adapter?.openRegistrationGateway &&
    !(await signupPage())
  ) {
    await adapter.openRegistrationGateway(page);
    if (!safe()) return unavailable;
  }
  if (openRegistration && !(await signupPage())) {
    const choices = [
      page
        .getByRole("link", {
          name: /^(?:create (?:an? |your )?account|sign up|register)$/i,
        })
        .first(),
      page
        .getByRole("button", {
          name: /^(?:create (?:an? |your )?account|sign up|register)$/i,
        })
        .first(),
    ];
    for (const link of choices) {
      if (!(await visible(link))) continue;
      await link.click({ timeout: 2500 }).catch(() => {});
      await page
        .getByRole("heading", {
          name: /^(?:create (?:an? |your )?account|sign up|register(?: an account)?)$/i,
        })
        .first()
        .waitFor({ state: "visible", timeout: 5000 })
        .catch(() => {});
      break;
    }
    if (!safe()) return unavailable;
  }
  if (!(await signupPage()))
    return { state: "not_required", filled: [], missing: [] };
  if (profileId && identity.provider === "workday" && vaultEnabled(accountId)) {
    await observeRegistration(page, profileId, identity, accountId);
  }
  const fields: Array<[string, RegExp, string]> = [
    ["firstName", /first.?name/i, profile.contact.firstName],
    ["lastName", /last.?name/i, profile.contact.lastName],
    ["email", /e.?mail/i, configured?.email ?? profile.contact.email],
  ];
  const filled: string[] = [];
  const missing: string[] = [];
  for (const [key, label, value] of fields) {
    if (!value?.trim()) continue;
    const field = page.getByLabel(label).first();
    if (!safe()) return unavailable;
    if (
      (await visible(field)) &&
      (await field.isEnabled().catch(() => false))
    ) {
      await field
        .fill(value, { timeout: 2000 })
        .then(() => filled.push(key))
        .catch(() => missing.push(key));
    } else if (key === "email") missing.push(key);
  }
  if (signupPassword) {
    if (password && (password.length < 8 || password.length > 128))
      throw new Error("Account password must contain 8–128 characters.");
    for (const [key, label] of [
      ["password", /^(?:new )?password\s*\*?$/i],
      [
        "confirmPassword",
        /^(?:confirm|repeat|re.?enter|verify)\s*(?:new\s*)?password/i,
      ],
    ] as const) {
      const field = page.getByLabel(label).first();
      if (!safe()) return unavailable;
      if (
        (await visible(field)) &&
        (await field.isEnabled().catch(() => false))
      ) {
        await field
          .fill(signupPassword, { timeout: 2000 })
          .then(() => filled.push(key))
          .catch(() => missing.push(key));
      } else missing.push(key);
    }
  }
  // Automatic signup is explicit and limited to this tenant's configured account.
  // Account creation acknowledgement follows the requested signup action; unrelated consent and challenges remain manual.
  if (
    submitConfigured &&
    configured &&
    !password &&
    !override &&
    safe() &&
    filled.includes("email") &&
    filled.includes("password") &&
    filled.includes("confirmPassword") &&
    !missing.length
  ) {
    const createAccountConsent = page
      .getByRole("checkbox", {
        name: /^I agree to creating this account to allow me to apply for positions with /i,
      })
      .first();
    if (
      safe() &&
      (await visible(createAccountConsent)) &&
      (await createAccountConsent.isEnabled().catch(() => false))
    ) {
      await createAccountConsent.check({ timeout: 3000 });
    }
    if (
      identity.provider === "workday" &&
      identity.host === "accenture.wd103.myworkdayjobs.com"
    ) {
      if (!safe() || !(await checkAccentureConsent(page, communications))) {
        missing.push("Accenture communications consent");
        return { state: "manual_required", filled, missing, credentialSource };
      }
    }
    const consent = page
      .locator(
        'input[type="checkbox"][required], [role="checkbox"][aria-required="true"]',
      )
      .first();
    const blocked =
      (await visible(consent)) &&
      !(await consent.isChecked().catch(() => false));
    const challenge = page
      .locator(
        'iframe[src*="recaptcha"], iframe[src*="hcaptcha"], [data-testid="captcha"]',
      )
      .first();
    if (blocked) missing.push("required consent");
    else if (!(await visible(challenge))) {
      const submit = page
        .getByRole("button", {
          name: /^(?:create (?:an? |your )?account|sign up|register)$/i,
        })
        .last();
      if (
        safe() &&
        (await visible(submit)) &&
        (await submit.isEnabled().catch(() => false))
      ) {
        if (!safe()) return unavailable;
        await submit.click({ timeout: 5000 });
        const advanced = await page
          .getByRole("heading", {
            name: /^(?:create (?:an? |your )?account|sign up|register(?: an account)?)$/i,
          })
          .first()
          .waitFor({ state: "hidden", timeout: 10000 })
          .then(
            () => true,
            () => false,
          );
        if (!advanced) missing.push("registration validation or verification");
        return {
          state: "manual_required",
          filled,
          missing,
          credentialSource,
          submitted: advanced,
        };
      }
    }
  }
  return { state: "manual_required", filled, missing, credentialSource };
}
