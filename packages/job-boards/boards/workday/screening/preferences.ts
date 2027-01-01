import type { Locator, Page } from "playwright";
import type { JobSiteStepContext } from "../../../types.ts";

const host = "accenture.wd103.myworkdayjobs.com";
const prompts = {
  age18:
    /^(?:Accenture is committed to not hiring employees.*?work\. )?Are you at least 18 years of age\?$/i,
  usWorkAuthorization:
    /^Are you legally authorized to work in the United States\?$/i,
  visaSponsorship:
    /^Will you now or in the future require sponsorship and\/or support for employment visa status(?: \(for example, H-1B, L-1, TN visa status\))?\?(?: For purposes of this question, .*)?$/i,
  employmentAgreements:
    /^Have you entered into a non-disclosure, non-solicit or non-compete agreement or understanding of any kind\?(?: This may have been .*)?$/i,
  accentureProject:
    /^At your current employer, are you currently working on a project with Accenture or have you worked on a project with Accenture in the past 24 months\?$/i,
  accentureContractor:
    /^Are you a current or former contractor for Accenture\?$/i,
  governmentEmployment:
    /^In the past five \(5\) years, have you been employed by, or completed an internship with, any state-owned entity, local, state\/provincial, or federal\/central government entity, including the military\?$/i,
  accentureRestrictions:
    /^Are you subject to any restrictions or requirements, including notification, recusal, or approval requirements, related to engaging in employment discussions with Accenture\?$/i,
  onsiteRequirements:
    /^Are you able to meet the on-site requirements \(i\.e\.:? in office\/hybrid\/travel\/etc\.\) as detailed in the Job Description on an ongoing basis\?$/i,
  interviewAccommodation:
    /^Do you require any reasonable accommodations to participate in the interview process\?(?: Accenture is committed to providing reasonable accommodations .*)?$/i,
  accentureAiScreening:
    /^To provide you with the most effective recruitment process, Accenture may use artificial intelligence to analyze your candidate information .*you can choose to opt-out of this artificial intelligence supported screening process .*$/i,
};
type Key = keyof typeof prompts;
const keys = Object.keys(prompts) as Key[];
const aiChoices = new Map([
  ["Continue with AI screening", "with"],
  ["Continue without AI screening", "without"],
]);

// Workday often names every dropdown "Select One Required". Resolve the
// visible question in the nearest single-control container instead.
async function identify(control: Locator) {
  const labels = await control.evaluate((el) => {
    const labels = [
      el.getAttribute("aria-label") || "",
      ...Array.from((el as HTMLSelectElement).labels ?? [], (x) => x.innerText),
    ];
    for (let parent = el.parentElement; parent; parent = parent.parentElement) {
      if (
        parent.querySelectorAll(
          'select,button[aria-haspopup="listbox"],button[data-automation-id="selectWidget"]',
        ).length > 1
      )
        break;
      const copy = parent.cloneNode(true) as HTMLElement;
      copy
        .querySelectorAll(
          "button,select,[role=listbox],script,style,[aria-hidden=true]",
        )
        .forEach((n) => n.remove());
      copy.querySelectorAll("p,br,div").forEach((n) => n.after(" "));
      labels.push(copy.textContent || "");
      if (parent.matches("main,body")) break;
    }
    return labels;
  });
  for (const label of labels) {
    const text = label
      .replace(/\s+/g, " ")
      .replace(/[\s*]+$/, "")
      .trim();
    const key = keys.find((k) => prompts[k].test(text));
    if (key) return key;
  }
}

export async function fillScreeningPreferences(
  page: Page,
  preference: JobSiteStepContext["applicationPreference"],
) {
  const result = { filled: [] as string[], missing: [] as string[] };
  if (
    preference?.jobBoard !== "workday"
  )
    return result;
  const data = preference.data;
  const url = new URL(page.url());
  if (
    url.protocol !== "https:" || !/^[a-z0-9-]+\.wd\d+\.myworkdayjobs\.com$/.test(url.host) ||
    !url.pathname.includes("/apply") ||
    !(await page
      .getByRole("heading", { name: /^Application Questions$/i })
      .isVisible())
  )
    return result;
  const controls = page.locator("select:visible,button:visible");
  const matches = new Map<Key, Locator[]>();
  for (const control of await controls.all()) {
    if (
      !(await control.evaluate(
        (el) =>
          el.tagName === "SELECT" ||
          el.hasAttribute("aria-haspopup") ||
          el.getAttribute("data-automation-id") === "selectWidget" ||
          /^select one/i.test((el as HTMLElement).innerText.trim()),
      ))
    )
      continue;
    const key = await identify(control);
    if (key) matches.set(key, [...(matches.get(key) ?? []), control]);
  }
  for (const [key, fields] of matches) {
    if ((key.startsWith("accenture") || key === "onsiteRequirements") && (url.hostname !== host || data.employerHost !== host)) continue;
    const answer = data[key];
    if (typeof answer !== "string" || !answer) continue;
    if (
      key === "onsiteRequirements" &&
      (!data.automaticRequisition ||
        url.pathname.match(/_(R\d+)\/apply/i)?.[1] !==
          data.automaticRequisition)
    )
      continue;
    const ai = aiChoices.get(answer);
    if (key === "accentureAiScreening" ? !ai : !["Yes", "No"].includes(answer))
      continue;
    const name = ai
      ? new RegExp(
          "^I understand and I['’]m ready to continue " +
            ai +
            " my application involving artificial intelligence$",
          "i",
        )
      : new RegExp("^" + answer + "$", "i");
    const field = fields[0];
    const read = () =>
      field.evaluate((el) =>
        el instanceof HTMLSelectElement
          ? el.selectedOptions[0]?.textContent?.trim() || ""
          : (el as HTMLElement).innerText.trim(),
      );
    try {
      if (fields.length !== 1 || page.url() !== url.href) throw Error();
      const before = await read();
      if (name.test(before)) continue;
      if (!/^(select one( required)?|select)?$/i.test(before)) throw Error();
      if (await field.evaluate((el) => el.tagName === "SELECT")) {
        const options = (
          await field.locator("option").allTextContents()
        ).filter((s) => name.test(s.trim()));
        if (options.length !== 1) throw Error();
        await field.selectOption({ label: options[0] }, { timeout: 2000 });
      } else {
        await field.click({ timeout: 2000 });
        const option = page
          .getByRole("option", { name })
          .or(page.getByRole("listbox").getByText(name))
          .filter({ visible: true });
        await option.first().waitFor({ timeout: 2000 });
        const choice = page
          .getByRole("option", { name })
          .filter({ visible: true });
        if (page.url() !== url.href) throw Error();
        await ((await choice.count()) ? choice : option).click({
          timeout: 2000,
        });
      }
      await page.waitForFunction(
        ({ el, source }) =>
          new RegExp(source, "i").test(
            (el instanceof HTMLSelectElement
              ? el.selectedOptions[0]?.textContent
              : (el as HTMLElement).innerText
            )?.trim() || "",
          ),
        {
          el: await field.elementHandle({ timeout: 1500 }),
          source: name.source,
        },
        { timeout: 2000 },
      );
      result.filled.push(key);
    } catch {
      await page.keyboard.press("Escape").catch(() => {});
      result.missing.push(key);
    }
  }
  return result;
}
