import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const schema = JSON.parse(
  readFileSync(
    new URL(
      "../../packages/job-application-api/src/database/seeds/application-preferences/workday.json",
      import.meta.url,
    ),
    "utf8",
  ),
);

test("Workday schema contains only reusable standard JSON Schema fields", () => {
  expect(schema.type).toBe("object");
  expect(schema.additionalProperties).toBe(false);
  expect(schema.properties.usWorkAuthorization.enum).toEqual(["Yes", "No"]);
  expect(schema.properties.visaSponsorship.enum).toEqual(["Yes", "No"]);
  expect(schema.properties).not.toHaveProperty("employerHost");
  expect(schema.properties).not.toHaveProperty("automaticRequisition");
  expect(JSON.stringify(schema)).not.toMatch(/accenture|x-ui/i);
});
