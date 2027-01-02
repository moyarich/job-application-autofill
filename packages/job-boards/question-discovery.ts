import type { Page } from "playwright";
import type { ApplicationQuestion } from "./index.ts";

// DOM scanning is read-only and does not extract field values or credentials.
export async function discoverQuestions(
  page: Page,
): Promise<ApplicationQuestion[]> {
  return page.evaluate(() => {
    const fields = [
      ...document.querySelectorAll(
        "input:not([type=hidden]), textarea, select, [role=combobox], [role=radiogroup]",
      ),
    ];
    const normalized: ApplicationQuestion[] = [];
    const seen = new Set<string>();
    for (const el of fields) {
      if (!(el instanceof HTMLElement)) continue;
      if (el.closest("[hidden], [aria-hidden=true]")) continue;
      if (el.getClientRects().length === 0) continue;
      const input = el instanceof HTMLInputElement ? el : null;
      if (
        input &&
        /^(file|password|submit|button|reset|image)$/i.test(input.type)
      )
        continue;
      const group = el.closest("fieldset, [role=group], [role=radiogroup]");
      const legends = group?.querySelector("legend, [role=heading]");
      const idLabel = el.id
        ? document.querySelector('label[for="' + CSS.escape(el.id) + '"]')
        : null;
      const label = (
        legends?.textContent ||
        idLabel?.textContent ||
        el.closest("label")?.textContent ||
        el.getAttribute("aria-label") ||
        el.getAttribute("placeholder") ||
        el.getAttribute("name") ||
        ""
      )
        .trim()
        .replace(/\s+/g, " ")
        .slice(0, 300);
      if (
        !label ||
        /for robots only|do not (?:enter|fill)|leave (?:this )?(?:field )?(?:empty|blank)|honeypot/i.test(
          label,
        ) ||
        seen.has(label.toLowerCase())
      )
        continue;
      seen.add(label.toLowerCase());
      const required =
        el.hasAttribute("required") ||
        el.getAttribute("aria-required") === "true" ||
        Boolean(el.closest("[aria-required=true]"));
      const kind = el.matches("[role=radiogroup], input[type=radio]")
        ? "radio"
        : el.matches("input[type=checkbox]")
          ? "checkbox"
          : el.matches("select")
            ? "select"
            : el.matches("[role=combobox]")
              ? "combobox"
              : el.matches("textarea")
                ? "textarea"
                : "text";
      let options: string[] = [];
      if (el instanceof HTMLSelectElement)
        options = [...el.options]
          .map((option) => option.textContent?.trim() || "")
          .filter(Boolean);
      else if (kind === "radio")
        options = [
          ...(group || el.parentElement || el).querySelectorAll("label"),
        ]
          .map((node) => node.textContent?.trim() || "")
          .filter(Boolean);
      normalized.push({ label, kind, required, options: options.slice(0, 30) });
    }
    return normalized.slice(0, 100);
  });
}

