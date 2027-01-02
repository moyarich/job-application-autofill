import type { Page } from "playwright";

export interface WorkdaySignUpResult {
  state: "unavailable" | "not_sign_up" | "manual_required";
  emailFilled: boolean;
}

/** Prepare account creation without setting passwords, accepting terms, or submitting. */
export async function helpWorkdaySignUp(
  page: Page,
  env: NodeJS.ProcessEnv = process.env,
  {
    openCreateAccount = false,
    employerHost,
  }: { openCreateAccount?: boolean; employerHost?: string } = {},
): Promise<WorkdaySignUpResult> {
  const emailAddress =
    env.WORKDAY_USERNAME || env.WORKDAY_USER_EMAIL || env.RESUME_SITE_EMAIL;
  const expectedHost = (
    employerHost || new URL(page.url()).hostname
  ).toLowerCase();
  const allowed = () => {
    const url = new URL(page.url());
    return (
      url.protocol === "https:" &&
      url.hostname === expectedHost &&
      /^[a-z0-9-]+\.wd\d+\.myworkdayjobs\.com$/i.test(expectedHost) &&
      !url.port &&
      !url.username &&
      !url.password
    );
  };
  if (!emailAddress || !allowed())
    return { state: "unavailable", emailFilled: false };
  const heading = page
    .getByRole("heading", { name: /^create (?:an? )?account$/i })
    .first();
  if (!(await heading.isVisible().catch(() => false)) && openCreateAccount) {
    const link = page.getByRole("link", { name: /^create account$/i }).first();
    const button = page
      .getByRole("button", { name: /^create account$/i })
      .first();
    if (await link.isVisible().catch(() => false)) await link.click();
    else if (await button.isVisible().catch(() => false)) await button.click();
    await heading.waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
  }
  if (!allowed()) return { state: "unavailable", emailFilled: false };
  if (!(await heading.isVisible().catch(() => false)))
    return { state: "not_sign_up", emailFilled: false };
  const labeledEmail = page.getByLabel(/email(?: address)?/i).first();
  let email = labeledEmail;
  if (!(await email.isVisible().catch(() => false))) {
    email = page.locator(
      'input[type="email"]:visible, input[autocomplete="email"]:visible, input[data-automation-id="email"]:visible, input[data-automation-id="emailAddress"]:visible',
    ).first();
  }
  let emailFilled = false;
  if ((await email.isVisible().catch(() => false)) && allowed()) {
    await email.fill(emailAddress);
    emailFilled = true;
  }
  return { state: "manual_required", emailFilled };
}

export async function openWorkdayRegistrationGateway(page: Page) {
  const origin = new URL(page.url()).origin;
  const create = /^(?:create (?:an? |your )?account|sign up|register)$/i;
  const registration = page.getByRole("link", { name: create })
    .or(page.getByRole("button", { name: create }))
    .or(page.getByRole("heading", { name: create })).first();
  const email = page.getByRole("button", { name: /^sign in with email$/i }).last();
  const signIn = page.getByRole("button", { name: /^sign in$/i })
    .or(page.getByRole("link", { name: /^sign in$/i })).first();
  const ready = registration.or(email).first();
  await ready.waitFor({ state: "visible", timeout: 3000 }).catch(() => {});
  if (!(await ready.isVisible()) && await signIn.isVisible() &&
      !(await page.locator('input[type="password"]:visible, input[type="email"]:visible').count()) &&
      new URL(page.url()).origin === origin) {
    await signIn.click({ timeout: 3000 });
    await ready.waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
  }
  if (!(await registration.isVisible()) && await email.isVisible() &&
      new URL(page.url()).origin === origin) {
    await email.click({ timeout: 5000 });
    await registration.waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
  }
}
