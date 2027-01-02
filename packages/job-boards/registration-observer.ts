import type { Page } from "playwright";
import {
  saveEmployerCredentials,
  credentialKey,
  type AccountCredentials,
} from "./credential-store.ts";
import type { EmployerAccountIdentity } from "./employer-account.ts";

type Observer = {
  check: () => Promise<void>;
  save: (save: boolean) => Promise<void>;
  state: () => "pending" | "prompt" | "saved" | "failed" | undefined;
  pendingLogin: (
    profile: string,
    host: string,
    accountId?: string,
  ) => AccountCredentials | undefined;
};
const observers = new WeakMap<Page, Observer>();

/** Keep submitted employer registration credentials in memory until verified. */
export async function observeRegistration(
  page: Page,
  profileId: string,
  identity: EmployerAccountIdentity,
  accountId?: string,
) {
  credentialKey(profileId, identity, accountId);
  if (observers.has(page)) return;
  const origin = "https://" + identity.host;
  let pending: AccountCredentials | undefined;
  let ready = false;
  let saved = false;
  let saving = false;
  let closed = false;
  let failure = false;
  const safe = () => {
    try {
      return new URL(page.url()).origin === origin;
    } catch {
      return false;
    }
  };
  const check = async () => {
    if (closed || saving || ready || !pending || !safe()) return;
    const account = pending;
    const signOut = page
      .getByRole("button", { name: /^sign out$/i })
      .or(page.getByRole("link", { name: /^sign out$/i }))
      .or(page.getByRole("menuitem", { name: /^sign out$/i }));
    const createAccount = page.getByRole("heading", {
      name: /^(?:create (?:an? |your )?account|sign up|register(?: an account)?)$/i,
    }).first();
    const signedIn = await signOut.first().isVisible().catch(() => false);
    const text = await page.locator("body").innerText().catch(() => "");
    const successMessage = /account (?:created|registered|verified)|registration (?:complete|successful)|welcome|(?:verify|check) your email|candidate home/i.test(text);
    const passwordFields = await page.locator('input[type="password"]:visible').count();
    if (
      (!signedIn && !successMessage) ||
      pending !== account ||
      (await createAccount.isVisible().catch(() => false)) ||
      passwordFields > 0 ||
      !safe() ||
      closed ||
      saving ||
      !pending
    )
      return;
    ready = true;
  };
  let checking: Promise<void> | undefined;
  const runCheck = () =>
    (checking ??= check().finally(() => {
      checking = undefined;
    }));
  observers.set(page, {
    save: async (save) => {
      if (closed || !pending || !safe())
        throw new Error("No verified employer signup is waiting to be saved.");
      if (!save) {
        pending = undefined;
        ready = false;
        failure = false;
        return;
      }
      if (saving) return;
      saving = true;
      try {
        await saveEmployerCredentials(profileId, identity, pending, accountId);
        saved = true;
        pending = undefined;
        ready = false;
        failure = false;
      } catch (error) {
        failure = true;
        throw error;
      } finally {
        saving = false;
      }
    },
    state: () =>
      failure ? "failed" : ready ? "prompt" : pending ? "pending" : saved ? "saved" : undefined,
    pendingLogin: (profile, host, account) =>
      !closed && account === accountId && profile === profileId && host === identity.host && safe()
        ? pending
        : undefined,
    check: async () => {
      await runCheck();
      if (failure)
        throw new Error(
          "Account created, but credentials could not be saved to the vault. Check Bitwarden and continue again.",
        );
    },
  });
  try {
    await page.exposeBinding(
      "__moyaRegistrationSubmitted",
      (source, email: unknown, password: unknown) => {
        if (
          closed ||
          saving ||
          source.frame !== page.mainFrame() ||
          !safe() ||
          typeof email !== "string" ||
          typeof password !== "string" ||
          !email.trim() ||
          !password ||
          email.length > 320 ||
          password.length > 1024
        )
          return;
        pending = { email, password };
        failure = false;
      },
    );
    const install = (expectedOrigin: string) => {
      if (location.origin !== expectedOrigin || window.top !== window) return;
      const capture = (event: Event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        if (event.type === "click") {
          const button = target.closest(
            "button, input[type=submit], [role=button]",
          );
          if (
            !button ||
            !/^(create (?:an? |your )?account|sign up|register)$/i.test(
              (
                button.textContent ||
                (button as HTMLInputElement).value ||
                ""
              ).trim(),
            )
          )
            return;
        }
        const heading = Array.from(
          document.querySelectorAll("h1,h2,h3,[role=heading]"),
        ).some(
          (el) =>
            /^(create (?:an? |your )?account|sign up|register)$/i.test(
              el.textContent?.trim() || "",
            ) && el.getClientRects().length,
        );
        if (
          !heading &&
          !/create[ -]?account|sign[ -]?up|register/i.test(location.pathname)
        )
          return;
        const fields = Array.from(
          document.querySelectorAll<HTMLInputElement>("input"),
        ).filter((el) => el.getClientRects().length && !el.disabled);
        const email = fields.find(
          (el) =>
            el.type === "email" ||
            /email/i.test(
              [
                el.name,
                el.id,
                el.getAttribute("data-automation-id"),
                el.getAttribute("aria-label"),
                el.labels?.[0]?.textContent,
              ].join(" "),
            ),
        ) || fields.find((el) => /username/i.test(
          [el.name, el.id, el.getAttribute("autocomplete"), el.getAttribute("aria-label"), el.labels?.[0]?.textContent].join(" "),
        ));
        const passwords = fields.filter((el) => el.type === "password");
        if (
          !email?.value ||
          !passwords[0]?.value ||
          (passwords[1] && passwords[0].value !== passwords[1].value)
        )
          return;
        const binding = (
          window as unknown as {
            __moyaRegistrationSubmitted: (
              email: string,
              password: string,
            ) => Promise<void>;
          }
        ).__moyaRegistrationSubmitted;
        void binding(email.value, passwords[0].value).catch(() => {});
      };
      document.addEventListener("click", capture, true);
      document.addEventListener("submit", capture, true);
    };
    await page.addInitScript(install, origin);
    await page.evaluate(install, origin);
    const timer = setInterval(() => {
      if (!failure) void runCheck().catch(() => {});
    }, 1000);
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

export async function chooseRegistrationCredentialSave(page: Page, save: boolean) {
  const observer = observers.get(page);
  if (!observer) throw new Error("No employer signup is waiting for a vault decision.");
  await observer.save(save);
}

// Some tenants ask for a fresh login after email verification.
export function pendingRegistrationLogin(
  page: Page,
  profile: string,
  host: string,
  accountId?: string,
) {
  return observers.get(page)?.pendingLogin(profile, host, accountId);
}

export function registrationVaultState(page: Page) {
  return observers.get(page)?.state();
}
