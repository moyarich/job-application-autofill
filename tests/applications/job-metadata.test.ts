import { describe, expect, it } from "vitest";
import { parseJobMetadata, postingUrl } from "../../packages/job-application-api/src/services/job-metadata.ts";

describe("job posting details", () => {
  it("reads title and hiring employer from schema.org JobPosting JSON-LD", () => {
    const html = `<html><head><script type="application/ld+json">
      {"@context":"https://schema.org","@type":"JobPosting","title":"Cloud Engineer",
       "hiringOrganization":{"@type":"Organization","name":"Example &amp; Co"}}
      </script></head></html>`;
    expect(parseJobMetadata(html)).toEqual({
      role: "Cloud Engineer",
      company: "Example & Co",
    });
  });

  it("uses page title and site metadata when JSON-LD is unavailable", () => {
    const html = `<meta property="og:title" content="Platform Engineer | Jobs">
      <meta property="og:site_name" content="Sample Labs">`;
    expect(parseJobMetadata(html)).toEqual({
      role: "Platform Engineer",
      company: "Sample Labs",
    });
  });

  it("returns editable empty values when the posting lacks metadata", () => {
    expect(parseJobMetadata("<html><body>Sign in</body></html>")).toEqual({
      role: "",
      company: "",
    });
  });
});

it("extracts job facts and safe text through DOM parsing", () => {
  const html = `<link href="https://example.com/job/42" rel="canonical">
    <script type='application/ld+json'>{"@type":"JobPosting","title":"AI Developer","hiringOrganization":{"name":"Example"},"jobLocation":{"address":{"addressLocality":"Milpitas","addressRegion":"CA"}},"identifier":{"value":"JR42"},"employmentType":"FULL_TIME","description":"<p>Build <strong>tools</strong>.</p><script>unsafe()</script>"}</script>`;
  const result = parseJobMetadata(
    html.replace("unsafe()</script>", "unsafe()<\\/script>"),
  );
  expect(result.role).toBe("AI Developer");
  expect(result.details).toMatchObject({
    location: "Milpitas, CA",
    requisitionId: "JR42",
    employmentType: "FULL_TIME",
    postingUrl: "https://example.com/job/42",
  });
  expect(result.details?.description).toBe("Build **tools**.");
});

it("keeps an explicitly posted salary range with the description", () => {
  const result = parseJobMetadata(
    `<script type="application/ld+json">{"@type":"JobPosting","title":"Developer","hiringOrganization":{"name":"Example"},"description":"<p>Build developer tools.</p><p>Base salary: $160,000 – $190,000/year</p>"}</script>`,
  );
  expect(result.details?.salary).toBe("$160,000 – $190,000/year");
  expect(result.details?.description).toContain("Build developer tools.");
  expect(
    parseJobMetadata("<main><h1>Developer</h1></main>").details?.salary,
  ).toBeUndefined();
});

it("reads Greenhouse employer and job details when Open Graph only supplies the role", () => {
  const html = `<title>Job Application for Senior Full Stack Developer at Example Health</title>
    <meta property="og:title" content="Senior Full Stack Developer">
    <div class="job__location">Remote</div>
    <div class="job__description"><p>Build web applications.</p></div>`;
  expect(parseJobMetadata(html)).toEqual({
    company: "Example Health",
    role: "Senior Full Stack Developer",
    details: { location: "Remote", description: "Build web applications." },
  });
});

it("imports the employer and job details from a Rippling posting", () => {
  const html = `<meta property="og:site_name" content="Rippling Recruiting">
    <meta property="og:title" content="Senior Software Engineer | Careers at Aalyria">
    <script id="__NEXT_DATA__" type="application/json">{"props":{"pageProps":{"apiData":{"jobPost":{"companyName":"Aalyria","employmentType":{"id":"Salaried, full-time"}},"workLocations":["Remote (United States)"]}}}}</script>
    <main><h1>Senior Software Engineer</h1><div class="ATS_htmlPreview"><p>Build APIs.</p></div></main>`;
  expect(parseJobMetadata(html)).toEqual({
    company: "Aalyria",
    role: "Senior Software Engineer",
    details: {
      location: "Remote (United States)",
      employmentType: "Salaried, full-time",
      description: "Build APIs.",
    },
  });
});

it("accepts Workday details links and removes search parameters", () => {
  expect(postingUrl("https://kcura.wd1.myworkdayjobs.com/en-US/External_Career_Site/details/Software-Engineer_26-0246?q=engineer").href)
    .toBe("https://kcura.wd1.myworkdayjobs.com/en-US/External_Career_Site/details/Software-Engineer_26-0246");
});

it("reads Workday time type from rendered posting markup", () => {
  expect(parseJobMetadata('<h1 data-automation-id="jobPostingHeader">Engineer</h1><div data-automation-id="timeType">Full time</div>').details?.employmentType).toBe("Full time");
});
