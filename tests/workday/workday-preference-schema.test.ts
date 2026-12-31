import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const schema = JSON.parse(
  readFileSync(
    new URL(
      "../../packages/job-boards/boards/workday/application_preferences_schema.json",
      import.meta.url,
    ),
    "utf8",
  ),
);

test("Workday application preferences include verified fields and scope Accenture questions", () => {
  expect(schema.additionalProperties).toBe(false);
  for (const unsupported of [
    "country",
    "currency",
    "workArrangement",
    "employmentType",
    "availabilityType",
  ]) {
    expect(schema.properties).not.toHaveProperty(unsupported);
  }

  const hostPattern = new RegExp(schema.properties.employerHost.pattern);
  expect(hostPattern.test("accenture.wd103.myworkdayjobs.com")).toBe(true);
  expect(hostPattern.test("kcura.wd1.myworkdayjobs.com")).toBe(true);
  const groups = schema["x-ui"].groups;
  const accentureGroups = groups.filter((group: { title: string }) =>
    group.title.startsWith("Accenture"),
  );
  expect(accentureGroups.length).toBe(2);
  for (const group of accentureGroups) {
    expect(group.when).toEqual({
      field: "employerHost",
      equals: "accenture.wd103.myworkdayjobs.com",
    });
    for (const field of group.fields)
      expect(schema.properties).toHaveProperty(field);
  }
  expect(groups[0].fields).toEqual(["employerHost", "acceptCookies"]);
});
