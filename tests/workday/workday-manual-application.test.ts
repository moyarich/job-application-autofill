import { it, expect } from "vitest";
import { chromium } from "playwright";
import { chooseWorkdayManualApplication } from "../../packages/job-boards/boards/workday/workday-login.ts";

it("chooses manual application instead of native resume parsing", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent('<button onclick="document.title=\'parser\'">Autofill with Resume</button><button onclick="document.title=\'manual\'">Apply Manually</button>');
    expect(await chooseWorkdayManualApplication(page)).toBe(true);
    expect(await page.title()).toBe("manual");
    await page.setContent('<button onclick="document.title=\'parser\'">Autofill with Resume</button>');
    expect(await chooseWorkdayManualApplication(page)).toBe(false);
    expect(await page.title()).not.toBe("parser");
  } finally {
    await browser.close();
  }
}, 20000);
