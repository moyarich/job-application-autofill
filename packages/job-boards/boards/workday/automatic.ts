import { writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import type { Page } from "playwright";
import { missingWorkdayRequiredFields } from "./required-fields.ts";

const dataDir = () =>
  dirname(process.env.MOYA_DB_PATH || "data/job_application_autofill.sqlite");
const accenture = "accenture.wd103.myworkdayjobs.com";

function posting(url: URL) {
  return url.pathname.match(/\/job\/[^/]+\/[^/]+_(R\d+)(?:\/|$)/i)?.[1];
}

type Preference = { jobBoard: string; data: Record<string, unknown> };

export function workdayOptions(
  preference: Preference | undefined,
  jobUrl: string,
) {
  const url = new URL(jobUrl);
  const id = posting(url);
  const settings = preference?.data;
  if (
    preference?.jobBoard !== "workday" ||
    !settings ||
    settings.employerHost !== url.host ||
    url.protocol !== "https:" ||
    url.port ||
    url.username ||
    url.password ||
    !/^[a-z0-9-]+\.wd\d+\.myworkdayjobs\.com$/.test(url.host)
  )
    return {};
  return {
    acceptCookies: settings.acceptCookies === true,
    communications:
      url.host === accenture && settings.accentureCommunications === true,
    // Other Workday requisition formats still support cookies, not automatic submission.
    apply: Boolean(id && settings.automaticRequisition === id),
  };
}

export async function fillReferralSource(page: Page, preference?: Preference) {
  const source = preference?.data.referralSource;
  if (
    preference?.jobBoard !== "workday" ||
    typeof source !== "string" ||
    !source.trim() ||
    !/^https:\/\/[a-z0-9-]+\.wd\d+\.myworkdayjobs\.com$/.test(new URL(page.url()).origin)
  )
    return;
  const origin = new URL(page.url()).origin;
  const input = page.getByLabel(/^How did you hear about us\?\s*\*?$/i);
  if (
    !(await input.isVisible()) ||
    (await input.inputValue().catch(() => "unknown"))
  )
    return;
  const selected = input
    .locator(
      'xpath=ancestor::*[starts-with(@data-automation-id,"formField-")][1]',
    )
    .locator(
      '[data-automation-id="selectedItem"],[data-automation-id="selectedItemList"] li',
    );
  if (await selected.count()) return;
  await input.fill(source.trim(), { timeout: 2000 });
  await input.press("Enter", { timeout: 2000 });
  const match = page
    .locator(
      '[data-automation-id="promptOption"]:visible,[role="option"]:visible',
    )
    .getByText(source.trim(), { exact: true });
  await match
    .first()
    .waitFor({ state: "visible", timeout: 3000 })
    .catch(() => {});
  if (
    (await match.count()) === 1 &&
    new URL(page.url()).origin === origin
  )
    await match.click({ timeout: 2500 });
  else {
    await input.press("Escape");
    await input.clear({ timeout: 2000 });
  }
}

export async function fillAccentureHistory(
  page: Page,
  preference?: Preference,
) {
  const data = preference?.data;
  if (
    preference?.jobBoard !== "workday" ||
    data?.employerHost !== accenture ||
    new URL(page.url()).origin !== "https://" + accenture
  )
    return;
  const answer = data.accentureFormerEmployee;
  if (answer !== "Yes" && answer !== "No") return;
  const question = page.getByText(
    /^Have you ever worked for Accenture or any of its affiliates\?\s*\*?$/i,
  );
  if (!(await question.isVisible())) return;
  const group = question.locator(
    "xpath=ancestor::*[count(.//input[@type='radio'])=2][1]",
  );
  if (await group.locator("input:checked").count()) return;
  const choice = group.getByRole("radio", { name: answer, exact: true });
  if (await choice.isVisible()) await choice.check({ timeout: 2500 });
}

export async function acceptWorkdayCookies(page: Page, jobUrl: string) {
  const button = page.getByRole("button", {
    name: "Accept Cookies",
    exact: true,
  });
  await button.waitFor({ state: "visible", timeout: 2500 }).catch(() => {});
  if (
    new URL(page.url()).origin === new URL(jobUrl).origin &&
    (await button.isVisible())
  )
    await button.click({ timeout: 3000 });
}

export async function checkAccentureConsent(page: Page, allowed: boolean) {
  const safe = () => new URL(page.url()).origin === "https://" + accenture;
  if (!safe()) return true;
  const checkbox = page.getByRole("checkbox", { name: "I Agree", exact: true });
  if (!(await checkbox.isVisible()) || (await checkbox.isChecked()))
    return true;
  if (!allowed) return false;
  const more = page.getByRole("button", { name: "Read More", exact: true });
  if (await more.isVisible()) await more.click({ timeout: 2500 });
  const notice = page.getByText(
    "By ticking this box, I agree to receive information (including feedback surveys) about Accenture and new job opportunities.",
    { exact: true },
  );
  if (!(await notice.isVisible()) || !safe()) return false;
  await checkbox.check({ timeout: 3000 });
  return true;
}

export function sameApplication(job: string, current: string) {
  const target = new URL(job),
    page = new URL(current);
  return (
    !!posting(target) &&
    target.protocol === "https:" &&
    target.origin === page.origin &&
    !page.username &&
    !page.password &&
    posting(target) === posting(page) &&
    /\/apply(?:\/|$)/i.test(page.pathname)
  );
}

type Run = {
  page: Page;
  url: string;
  profileId: string;
  pauseRequested?: boolean;
  missing: string[];
  pendingResume: unknown;
  applicationPreference?: Preference;
};

/** Advance only recognized, complete steps. A final click is never retried. */
export async function advanceWorkday(
  run: Run,
  fill: () => Promise<void>,
  beforeSubmit: () => Promise<void>,
) {
  const { page, url, profileId } = run;
  const safe = () =>
    workdayOptions(run.applicationPreference, url).apply &&
    !run.pauseRequested &&
    sameApplication(url, page.url());
  const seen = new Set<string>();
  while (safe()) {
    const heading = page.getByRole("heading", {
      name: /^(Autofill with Resume|My Information|My Experience|Application Questions|Voluntary Disclosures|Review)$/i,
    });
    if ((await heading.count()) !== 1 || !(await heading.isVisible())) return;
    const title = (await heading.innerText()).trim();
    const step = title.toLowerCase();
    if (
      seen.has(step) ||
      run.missing.length ||
      (await missingWorkdayRequiredFields(page)).length ||
      (await page
        .locator(
          '[aria-invalid="true"]:visible, [data-automation-id="errorMessage"]:visible, input[type=password]:visible, iframe[src*="captcha"]:visible',
        )
        .count())
    )
      return;
    seen.add(step);
    if (step === "review") {
      if (
        await page
          .locator(
            "main input:not([type=hidden]):visible, main textarea:visible, main select:visible",
          )
          .count()
      )
        return;
      const submit = page.getByRole("button", {
        name: /^submit(?: application)?$/i,
      });
      if (
        run.pendingResume ||
        !(await submit.isVisible()) ||
        !(await submit.isEnabled())
      )
        return;
      await beforeSubmit();
      if (!safe() || !(await heading.isVisible())) return;
      const key = createHash("sha256")
        .update(
          JSON.stringify([profileId, new URL(url).host, posting(new URL(url))]),
        )
        .digest("hex");
      await writeFile(
        join(dataDir(), "workday-submit-" + key),
        new Date().toISOString(),
        { flag: "wx", mode: 0o600 },
      );
      if (!safe()) return;
      await submit.click({ timeout: 5000 }).catch(() => {});
      await page
        .getByText(
          /thank you for (applying|your application)|application (has been )?(submitted|received)/i,
        )
        .first()
        .waitFor({ timeout: 12000 })
        .catch(() => {});
      return "attempted";
    }
    if (step === "autofill with resume") {
      if (run.pendingResume) return;
      const uploaded = page.getByText(/successfully uploaded/i).first();
      await uploaded
        .waitFor({ state: "visible", timeout: 15000 })
        .catch(() => {});
      if (!(await uploaded.isVisible())) return;
    }
    const next = page.getByRole("button", {
      name: /^(save and continue|continue|next)$/i,
    });
    if (!(await next.isVisible()) || !(await next.isEnabled()) || !safe())
      return;
    await next.click({ timeout: 5000 });
    await page
      .getByRole("heading", { name: title, exact: true })
      .first()
      .waitFor({ state: "hidden", timeout: 10000 })
      .catch(() => {});
    await heading.waitFor({ state: "visible", timeout: 10000 }).catch(() => {});
    if (
      !safe() ||
      (await heading.count()) !== 1 ||
      seen.has((await heading.innerText()).trim().toLowerCase())
    )
      return;
    const nextStep = (await heading.innerText()).trim().toLowerCase();
    if (nextStep === "my information") {
      await page
        .getByLabel(/^first name\s*\*?$/i)
        .first()
        .waitFor({ state: "visible", timeout: 10000 })
        .catch(() => {});
    }
    if (!safe()) return;
    await fill();
  }
}
