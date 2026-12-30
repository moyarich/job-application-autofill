import type { Page } from "playwright";
import { saveEmployerCredentials, type AccountCredentials } from "./credential-store.ts";
import type { EmployerAccountIdentity } from "./employer-account.ts";

type Observer = { check: () => Promise<void> };
const observers = new WeakMap<Page, Observer>();

/** Keep submitted registration credentials in memory until authentication is confirmed. */
export async function observeRegistration(page: Page, profileId: string, identity: EmployerAccountIdentity) {
  if (observers.has(page)) return;
  const origin = "https://" + identity.host;
  let pending: AccountCredentials | undefined;
  let saving = false;
  let closed = false;
  let failure = false;
  const safe = () => {
    try { return new URL(page.url()).origin === origin; } catch { return false; }
  };
  const check = async () => {
    if (closed || saving || !pending || !safe()) return;
    const visible = (name: RegExp) => page.getByRole("button", { name }).first().isVisible().catch(() => false);
    if (!(await visible(/^sign out$/i)) ||
        !(await page.getByLabel(/^first name\\s*\\*?$/i).first().isVisible().catch(() => false)) ||
        !safe() || closed || saving || !pending) return;
    saving = true;
    try {
      await saveEmployerCredentials(profileId, identity, pending);
      pending = undefined;
      failure = false;
    } catch {
      failure = true;
    } finally { saving = false; }
  };
  observers.set(page, { check: async () => {
    await check();
    if (failure) throw new Error("Account created, but credentials could not be saved to the vault. Check Bitwarden and continue again.");
  } });
  try {
    await page.exposeBinding("__moyaRegistrationSubmitted", (source, email: unknown, password: unknown) => {
      if (closed || saving || source.frame !== page.mainFrame() || !safe() ||
          typeof email !== "string" || typeof password !== "string" ||
          !email.trim() || !password || email.length > 320 || password.length > 1024) return;
      pending = { email, password };
      failure = false;
    });
    const install = (expectedOrigin: string) => {
      if (location.origin !== expectedOrigin || window.top !== window) return;
      const capture = (event: Event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        if (event.type === "click") {
          const button = target.closest("button, input[type=submit], [role=button]");
          if (!button || !/^(create (?:an? )?account|sign up|register)$/i.test((button.textContent || (button as HTMLInputElement).value || "").trim())) return;
        }
        const heading = Array.from(document.querySelectorAll("h1,h2,h3,[role=heading]")).some(el => /^(create (?:an? )?account|sign up|register)$/i.test(el.textContent?.trim() || "") && el.getClientRects().length);
        if (!heading) return;
        const fields = Array.from(document.querySelectorAll<HTMLInputElement>("input")).filter(el => el.getClientRects().length && !el.disabled);
        const email = fields.find(el => el.type === "email" || /email/i.test(el.name + " " + el.id));
        const passwords = fields.filter(el => el.type === "password");
        if (!email?.value || passwords.length < 2 || !passwords[0].value || passwords[0].value !== passwords[1].value) return;
        const binding = (window as unknown as { __moyaRegistrationSubmitted: (email: string, password: string) => Promise<void> }).__moyaRegistrationSubmitted;
        void binding(email.value, passwords[0].value).catch(() => {});
      };
      document.addEventListener("click", capture, true);
      document.addEventListener("submit", capture, true);
    };
    await page.addInitScript(install, origin);
    await page.evaluate(install, origin);
    const timer = setInterval(() => { if (!failure) void check().catch(() => {}); }, 1000);
    timer.unref();
    page.once("close", () => {
      closed = true;
      pending = undefined;
      clearInterval(timer);
      observers.delete(page);
    });
  } catch (error) {
    observers.delete(page);
    throw error;
  }
}

export async function flushRegistrationCredentials(page: Page) {
  await observers.get(page)?.check();
}
