import { test, expect } from "vitest";
import { chromium } from "playwright";
import { fillWorkdayEducation } from "../../packages/job-boards/boards/workday/education/education.ts";
test("fills saved education into a numbered Workday card", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(
      `<div><h3>Education</h3><div><h4>Education 1</h4><label>School or University*<input></label><label for="degree">Degree*</label><select id="degree"><option></option><option>Bachelor of Science</option></select><label>Field of Study<input></label></div><button>Add Another</button></div>`,
    );
    const entries = [
      {
        institution: "DeVry University",
        degree:
          "Bachelor of Science | Computer Information Systems | Chicago, IL",
        fieldOfStudy: "",
        location: "",
        startDate: "",
        endDate: "",
        description: "",
      },
    ];
    expect((await fillWorkdayEducation(page, entries)).unresolved).toEqual([]);
    expect(await page.getByLabel("School or University*").inputValue()).toBe(
      "DeVry University",
    );
    expect((await fillWorkdayEducation(page, entries)).unresolved).toEqual([]);
  } finally {
    await browser.close();
  }
});

test("opens an empty education section and selects the equivalent degree level", async () => {
  const { workdaySteps } =
    await import("../../packages/job-boards/boards/workday/steps.ts");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent(
      `<div><h3>Education</h3><template><div><h4>Education 1</h4><label>School<input></label><label>Degree<select><option>Select One</option><option>Master’s Degree</option><option>Bachelor’s Degree</option></select></label></div></template><button onclick="this.before(document.querySelector('template').content.cloneNode(true))">Add</button></div>`,
    );
    const step = workdaySteps.find((s) => s.id === "workday.education")!;
    const ctx = {
      page,
      profile: {
        education: [
          { institution: "Example University", degree: "Bachelor of Science" },
        ],
      },
    } as unknown as import("../../packages/job-boards/types.ts").JobSiteStepContext;
    expect(await step.matches(ctx)).toBe(true);
    expect((await step.run(ctx)).missing).toEqual([]);
    expect(await page.getByLabel("Degree").inputValue()).toBe(
      "Bachelor’s Degree",
    );
  } finally {
    await browser.close();
  }
});
