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

test("Workday exposes reusable answers without requiring a tenant", () => {
  expect(schema.required ?? []).not.toContain("employerHost");
  const fields = schema["x-ui"].groups[0].fields;
  expect(fields).toContain("usWorkAuthorization");
  expect(fields).toContain("visaSponsorship");
  expect(schema.properties.employerHost["x-ui"].widget).toBe("hidden");
  expect(schema.properties.automaticRequisition["x-ui"].widget).toBe("hidden");
});
