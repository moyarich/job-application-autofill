import type { Page } from "playwright";
import type { Resume } from "@moyarich/resume";
import { educationFields, educationSelectors } from "./selectors.ts";

export async function fillWorkdayEducation(
  page: Page,
  entries: Resume["education"],
) {
  const result: { filled: string[]; unresolved: string[] } = {
    filled: [],
    unresolved: [],
  };
  if (!entries.length) return result;
  const heading = page
    .getByText(educationFields.heading, { exact: true })
    .first();
  if (!(await heading.isVisible().catch(() => false)))
    return { filled: [], unresolved: ["education: section not visible"] };
  const section = heading.locator("xpath=ancestor::*[.//button][1]");
  for (const [i, entry] of entries.entries()) {
    const key = `education[${i}]`;
    const rows = section
      .getByText(educationFields.row, { exact: true })
      .locator("xpath=ancestor::*[.//input][1]");
    // Workday's numbered education cards keep school controls local to each entry.
    let target = null;
    for (let j = 0; j < (await rows.count()); j++) {
      const school = rows
        .nth(j)
        .getByLabel(educationFields.institution)
        .first();
      const value = await school
        .inputValue({ timeout: 1000 })
        .catch(() => null);
      if (value === entry.institution || value === "") {
        target = rows.nth(j);
        break;
      }
    }
    if (!target) {
      const count = await rows.count();
      try {
        await section
          .getByRole("button", { name: educationFields.add })
          .last()
          .click({ timeout: 2000 });
        await rows.nth(count).waitFor({ state: "visible", timeout: 2500 });
        target = rows.nth(count);
      } catch {
        result.unresolved.push(key + ": could not add row");
        continue;
      }
    }
    const errors: string[] = [];
    const parts = entry.degree.split("|").map((value) => value.trim());
    for (const [label, value, name] of [
      [educationFields.institution, entry.institution, "institution"],
      [educationFields.degree, parts[0], "degree"],
      [
        educationFields.fieldOfStudy,
        entry.fieldOfStudy || parts[1],
        "fieldOfStudy",
      ],
    ] as const) {
      if (!value) continue;
      const input = target
        .getByLabel(label)
        .or(target.getByRole("combobox", { name: label }))
        .or(target.getByRole("button", { name: label }))
        .first();
      const bachelor =
        name === "degree" && /^Bachelor of (Science|Arts)$/i.test(value);
      const generic = /^Bachelor[’']s Degree$/i;
      try {
        if (!(await input.isVisible().catch(() => false))) {
          errors.push(name);
          continue;
        }
        const old = await input.inputValue({ timeout: 1000 }).catch(() => null);
        if (
          old === value ||
          old?.replace(/\s*\([^)]*\)\s*$/, " ").trim() === value
        )
          continue;
        if (
          old &&
          !/^(select one|select)$/i.test(old) &&
          !(await input.evaluate((node) => node.tagName === "SELECT"))
        ) {
          errors.push(name);
          continue;
        }
        if (await input.evaluate((node) => node.tagName === "SELECT")) {
          const options = await input.locator("option").allTextContents();
          let match =
            options.find((option) => option.trim() === value) ||
            options.find(
              (option) =>
                option.replace(/\s*\([^)]*\)\s*$/, "").trim() === value,
            );
          if (!match && bachelor)
            match = options.find((option) => generic.test(option.trim()));
          if (!match) throw new Error("No matching option");
          await input.selectOption({ label: match }, { timeout: 2000 });
        } else if (
          (await input.getAttribute("aria-haspopup")) ||
          (await input.getAttribute("aria-autocomplete")) ||
          (await input.getAttribute("data-automation-id")) === "searchBox" ||
          (await input.getAttribute("role")) === "combobox" ||
          (await input.evaluate((node) => node.tagName === "BUTTON"))
        ) {
          await input.click({ timeout: 2000 });
          // Only type in this field or its popup, never a sibling education search.
          const search =
            (await input.isEditable().catch(() => false)) &&
            (await input.evaluate((el) => el.tagName === "INPUT"))
              ? input
              : page
                  .getByRole("listbox")
                  .getByPlaceholder(educationFields.search)
                  .first();
          if (await search.isVisible().catch(() => false)) {
            await search.fill(value, { timeout: 2000 });
            await search.press("Enter", { timeout: 2000 });
          }
          const name = new RegExp(
            "^" +
              value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") +
              "(?:\\s*\\([^)]*\\))?$",
            "i",
          );
          const exact = page
            .getByRole("option", { name })
            .or(
              page
                .locator(educationSelectors.promptOption)
                .getByText(name, { exact: true }),
            )
            .or(page.getByRole("radio", { name }))
            .or(page.getByRole("listbox").getByText(name))
            .first();
          if (
            bachelor &&
            !(await exact.waitFor({ state: "visible", timeout: 800 }).then(
              () => true,
              () => false,
            ))
          ) {
            await page
              .getByRole("option", { name: generic })
              .or(page.getByRole("listbox").getByText(generic))
              .first()
              .click({ timeout: 2000 });
          } else await exact.click({ timeout: 2000 });
        } else await input.fill(value, { timeout: 2000 });
      } catch {
        errors.push(name);
      }
    }
    if (entry.startDate || entry.endDate) errors.push("dates");
    if (errors.length) result.unresolved.push(key + ": " + errors.join(", "));
    else result.filled.push(key);
  }
  return result;
}
