import { helpWorkdaySignIn } from "../../packages/job-boards/boards/workday/workday-login.ts";
import { it, expect, vi } from "vitest";
import { chromium } from "playwright";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  acceptWorkdayCookies,
  checkAccentureConsent,
  workdayOptions,
  advanceWorkday,
  fillAccentureHistory,
  sameApplication,
} from "../../packages/job-boards/boards/workday/automatic.ts";
const host = "accenture.wd103.myworkdayjobs.com";
const url =
  "https://" + host + "/AccentureCareers/job/Chicago/Developer_R00363415";
const preference = {
  jobBoard: "workday",
  data: {
    employerHost: host,
    acceptCookies: true,
    accentureCommunications: true,
    automaticRequisition: "R00363415",
    accentureFormerEmployee: "No",
  },
};
it("scopes Workday decisions by host and requisition", () => {
  expect(workdayOptions(preference, url).apply).toBe(true);
  expect(workdayOptions(preference, url + "2").apply).toBe(false);
  const relativityUrl =
    "https://kcura.wd1.myworkdayjobs.com/en-US/External_Career_Site/job/Illinois/Software-Engineer_26-0246";
  expect(
    workdayOptions(
      {
        jobBoard: "workday",
        data: {
          employerHost: "kcura.wd1.myworkdayjobs.com",
          acceptCookies: true,
        },
      },
      relativityUrl,
    ),
  ).toEqual({ acceptCookies: true, communications: false, apply: false });
  expect(workdayOptions(preference, relativityUrl)).toEqual({});
  expect(
    workdayOptions(preference, url.replace("accenture.", "other.")),
  ).toEqual({});
  expect(sameApplication(url, url + "/apply/autofill")).toBe(true);
  expect(sameApplication(url, url + "2/apply")).toBe(false);
  expect(sameApplication(url, url)).toBe(false);
});
it("honors consent, fills prior employment, stops at missing fields and submits one matching review only", async () => {
  const dir = await mkdtemp(join(tmpdir(), "workday-test-"));
  vi.stubEnv("MOYA_DB_PATH", join(dir, "test.sqlite"));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.route("**/*", (route) =>
      route.fulfill({ contentType: "text/html", body: "<main></main>" }),
    );
    await page.goto(url + "/apply/autofill");
    await page.setContent(`<main><button onclick="this.remove()">Accept Cookies</button>
<p>By ticking this box, I agree to receive information (including feedback surveys) about Accenture and new job opportunities.</p>
<label><input type=checkbox>I Agree</label>
<div><p>Have you ever worked for Accenture or any of its affiliates?*</p>
<label><input name=former type=radio>Yes</label><label><input name=former type=radio>No</label></div></main>`);
    await acceptWorkdayCookies(page, url);
    expect(await page.locator("button").count()).toBe(0);
    expect(await checkAccentureConsent(page, false)).toBe(false);
    expect(await checkAccentureConsent(page, true)).toBe(true);
    await fillAccentureHistory(page, preference);
    expect(await page.getByLabel("No").isChecked()).toBe(true);
    const run = {
      page,
      url,
      profileId: "fixture",
      missing: [],
      pendingResume: null,
      applicationPreference: preference,
    };
    const fill = vi.fn(async () => {}),
      flush = vi.fn(async () => {});
    const form = `<main><h2>My Information</h2><label>City<input required></label><button onclick="document.querySelector('main').innerHTML=document.querySelector('template').innerHTML">Save and Continue</button></main>
<template><h2>Review</h2><button onclick="document.body.innerText='Application submitted'">Submit</button></template>`;
    await page.setContent(form);
    await advanceWorkday(run, fill, flush);
    expect(fill).not.toHaveBeenCalled();
    await page.getByLabel("City").fill("Test");
    expect(await advanceWorkday(run, fill, flush)).toBe("attempted");
    expect(fill).toHaveBeenCalledTimes(1);
    expect(flush).toHaveBeenCalledTimes(1);
    await page.setContent(
      "<main><h2>Review</h2><button>Submit</button></main>",
    );
    await expect(advanceWorkday(run, fill, flush)).rejects.toMatchObject({
      code: "EEXIST",
    });
  } finally {
    await browser.close();
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
  }
}, 20000);

it("clicks Accenture's sign-in overlay once instead of its hidden submit", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.route("**/*", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<h2>Sign In</h2>
      <button onclick="this.remove()">Sign in with email</button>
      <label>Email Address<input></label><label>Password<input type="password"></label>
      <div role="button" aria-label="Submit" data-automation-id="click_filter" onclick="document.body.innerHTML='<h2>My Information</h2>'">Submit</div>
      <button data-automation-id="signInSubmitButton" aria-hidden="true" onclick="document.body.innerHTML='wrong button'">Sign In</button>`,
      }),
    );
    await page.goto(url + "/apply");
    await helpWorkdaySignIn(
      { page, url },
      {
        WORKDAY_USER_EMAIL: "fixture@example.com",
        WORKDAY_PASSWORD: "fixture-password",
      },
    );
    expect(await page.locator("h2").innerText()).toBe("My Information");
  } finally {
    await browser.close();
  }
});

it("recognizes Workday’s selected country and phone code and matches a saved source", async () => {
  const { fillWorkdayContact } =
    await import("../../packages/job-boards/boards/workday/contact/contact.ts");
  const { missingWorkdayRequiredFields } =
    await import("../../packages/job-boards/boards/workday/required-fields.ts");
  const { fillReferralSource } =
    await import("../../packages/job-boards/boards/workday/automatic.ts");
  const { emptyCandidate } =
    await import("../../packages/job-application-autofill/src/index.ts");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.route("**/*", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<main>
    <button aria-label="Country/Territory United States of America">United States of America</button>
    <div data-automation-id="formField-phone"><span>United States of America (+1)</span><label>Country/Territory Phone Code*<input required></label></div>
    <label>How Did You Hear About Us?*<input required></label>
    <div role=option onclick="this.remove()"><span>Fixture source</span></div>
    </main>`,
      }),
    );
    await page.goto(url + "/apply");
    const { filled } = await fillWorkdayContact(page, {
      ...emptyCandidate,
      contact: {
        ...emptyCandidate.contact,
        country: "United States of America",
        phoneCountryCode: "+1",
      },
    });
    expect(filled).toEqual(
      expect.arrayContaining(["country", "phoneCountryCode"]),
    );
    expect(await missingWorkdayRequiredFields(page)).toEqual([
      "How Did You Hear About Us?",
    ]);
    await fillReferralSource(page, {
      ...preference,
      data: { ...preference.data, referralSource: "Fixture source" },
    });
    expect(await page.getByRole("option").count()).toBe(0);
  } finally {
    await browser.close();
  }
});
