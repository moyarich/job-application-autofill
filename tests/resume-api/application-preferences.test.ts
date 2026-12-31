import { expect, it } from "vitest";
import {
  openStore,
  DEFAULT_PROFILE_ID as owner,
} from "../../packages/resume-api/src/database/store.ts";

it("keeps preferences reusable, defaults unique, and application choices scoped to their owner", () => {
  const store = openStore(":memory:");
  try {
    const jobId = "e8796d4c-828e-4634-aa60-ab39bc95e241";
    store.updateJobRecord({
      revision: 0,
      job: {
        id: jobId,
        company: "Render",
        role: "Engineer",
        url: "https://jobs.ashbyhq.com/example",
        status: "saved",
        createdAt: "2026-11-18",
        notes: "",
      },
    });
    const first = store.saveApplicationPreference(owner, null, {
      name: "First",
      jobBoard: "ashby",
      isDefault: false,
      data: {},
    });
    const second = store.saveApplicationPreference(owner, null, {
      name: "Second",
      jobBoard: "ashby",
      isDefault: false,
      data: {},
    });
    expect(first.isDefault).toBe(true);
    expect(store.getApplicationPreference(owner, jobId).preference?.id).toBe(
      first.id,
    );
    store.selectApplicationPreference(owner, jobId, second.id);
    expect(store.getApplicationPreference(owner, jobId).preference?.id).toBe(
      second.id,
    );
    expect(
      store.listApplicationPreferences(owner).find((p) => p.id === first.id)
        ?.data,
    ).toEqual({});
    const updated = store.saveApplicationPreference(owner, second.id, {
      ...second,
      isDefault: true,
      name: "Updated second",
      data: {},
    });
    expect(
      store.listApplicationPreferences(owner).filter((p) => p.isDefault),
    ).toHaveLength(1);
    expect(() =>
      store.saveApplicationPreference(owner, second.id, second),
    ).toThrow(/changed/);
    const other = store.createProfile("Other");
    expect(store.listApplicationPreferences(other.id)).toEqual([]);
    expect(() =>
      store.saveApplicationPreference(other.id, first.id, first),
    ).toThrow();
    expect(() =>
      store.selectApplicationPreference(other.id, jobId, first.id),
    ).toThrow();
    store.selectApplicationPreference(owner, jobId, null);
    expect(store.getApplicationPreference(owner, jobId)).toMatchObject({
      selectedId: null,
      preference: { id: second.id },
    });
    store.deleteApplicationPreference(owner, second.id, updated.revision);
    expect(store.getApplicationPreference(owner, jobId).preference?.id).toBe(
      first.id,
    );
    const remaining = store.listApplicationPreferences(owner)[0];
    store.deleteApplicationPreference(owner, first.id, remaining.revision);
    expect(store.getApplicationPreference(owner, jobId).preference).toBeNull();
  } finally {
    store.close();
  }
});

it("validates board data and applies only the corresponding board's default", () => {
  const store = openStore(":memory:");
  try {
    expect(
      store.listApplicationPreferenceSchemas().map(({ jobBoard }) => jobBoard),
    ).toEqual(["ashby", "greenhouse", "lever", "smart-recruiters", "workday"]);
    expect(() =>
      store.saveApplicationPreference(owner, null, {
        name: "General",
        isDefault: true,
        data: {},
      }),
    ).toThrow(/Choose a supported job board/);
    const ashby = store.saveApplicationPreference(owner, null, {
      name: "Ashby",
      jobBoard: "ashby",
      isDefault: false,
      data: {},
    });
    const greenhouse = store.saveApplicationPreference(owner, null, {
      name: "Greenhouse",
      jobBoard: "greenhouse",
      isDefault: false,
      data: {},
    });
    expect(ashby).toMatchObject({
      jobBoard: "ashby",
      isDefault: true,
      data: {},
    });
    expect(() =>
      store.saveApplicationPreference(owner, null, {
        name: "Invalid",
        jobBoard: "ashby",
        isDefault: false,
        data: { salaryMinimum: "140000" },
      }),
    ).toThrow(/Invalid preference data/);
    const workday = store.saveApplicationPreference(owner, null, {
      name: "Workday",
      jobBoard: "workday",
      isDefault: true,
      data: {},
    });
    const jobId = "e8796d4c-828e-4634-aa60-ab39bc95e241";
    store.updateJobRecord({
      revision: 0,
      job: {
        id: jobId,
        company: "Render",
        role: "Engineer",
        url: "https://jobs.ashbyhq.com/example",
        status: "saved",
        createdAt: "2026-11-18",
        notes: "",
      },
    });
    expect(store.getApplicationPreference(owner, jobId)).toMatchObject({
      jobBoard: "ashby",
      preference: { id: ashby.id },
    });
    expect(() =>
      store.selectApplicationPreference(owner, jobId, greenhouse.id),
    ).toThrow(/not available/);
    expect(() =>
      store.selectApplicationPreference(owner, jobId, workday.id),
    ).toThrow(/not available/);
    const workdayJobId = "de418572-f31f-4049-842f-9d49f72319d4";
    store.updateJobRecord({
      revision: 0,
      job: {
        id: workdayJobId,
        company: "Example",
        role: "Engineer",
        url: "https://example.wd1.myworkdayjobs.com/en-US/careers/job/engineer",
        status: "saved",
        createdAt: "2026-11-18",
        notes: "",
      },
    });
    expect(store.getApplicationPreference(owner, workdayJobId)).toMatchObject({
      jobBoard: "workday",
      preference: {
        id: workday.id,
        data: {},
      },
    });
    store.deleteApplicationPreference(owner, ashby.id, ashby.revision);
    expect(store.getApplicationPreference(owner, jobId).preference).toBeNull();
    expect(
      store
        .listApplicationPreferences(owner)
        .find(({ id }) => id === greenhouse.id)?.isDefault,
    ).toBe(true);
  } finally {
    store.close();
  }
});

it("versions, deletes and recreates workspace schemas without affecting other workspaces", () => {
  const store = openStore(":memory:");
  try {
    const other = store.createProfile("Other schema owner");
    const original = store.listApplicationPreferenceSchemas(owner).find(s => s.jobBoard === "workday")!;
    const custom = { type: "object", properties: { reusable: { type: "string" } }, additionalProperties: false };
    store.saveApplicationPreferenceSchema(owner, "workday", custom, original.revision);
    expect(store.listApplicationPreferenceSchemas(owner).find(s => s.jobBoard === "workday")?.schema).toEqual(custom);
    expect(store.listApplicationPreferenceSchemas(other.id).find(s => s.jobBoard === "workday")?.schema).toEqual(original.schema);
    expect(() => store.saveApplicationPreferenceSchema(owner, "workday", custom, original.revision)).toThrow(/changed/);
    store.saveApplicationPreferenceSchema(owner, "workday", null, original.revision + 1);
    expect(store.listApplicationPreferenceSchemas(owner).some(s => s.jobBoard === "workday")).toBe(false);
    store.saveApplicationPreferenceSchema(owner, "workday", original.schema, original.revision + 2);
    expect(store.listApplicationPreferenceSchemaVersions(owner, "workday").map(v => v.revision)).toEqual([4,3,2,1]);
  } finally {
    store.close();
  }
});

it("resets only the selected schema and retains revision history and preference values", () => {
  const store = openStore(":memory:");
  try {
    const original = store.listApplicationPreferenceSchemas(owner).find(s => s.jobBoard === "workday")!;
    const other = store.createProfile("Reset isolation");
    const otherSchemas = store.listApplicationPreferenceSchemas(other.id);
    const custom = { type: "object", properties: { custom: { type: "string" } }, additionalProperties: false };
    store.saveApplicationPreferenceSchema(owner, "workday", custom, original.revision);
    const preference = store.saveApplicationPreference(owner, null, {name:"Custom",jobBoard:"workday",isDefault:true,data:{custom:"keep"}});
    expect(() => store.resetApplicationPreferenceSchema(owner,"workday",2)).toThrow(/conflicts/);
    expect(store.listApplicationPreferences(owner)).toContainEqual(preference);
    store.saveApplicationPreference(owner, preference.id, {...preference,data:{}});
    store.resetApplicationPreferenceSchema(owner,"workday",2);
    expect(store.listApplicationPreferenceSchemas(owner).find(s => s.jobBoard === "workday")?.schema).toEqual(original.schema);
    expect(store.listApplicationPreferenceSchemaVersions(owner,"workday").map(v => v.revision)).toEqual([3,2,1]);
    expect(store.listApplicationPreferenceSchemas(other.id)).toEqual(otherSchemas);
    expect(store.listApplicationPreferences(owner)[0].id).toBe(preference.id);
  } finally {
    store.close();
  }
});

it("associates preference data with a stable workspace schema identity", () => {
  const store = openStore(":memory:");
  try {
    const schema = store.listApplicationPreferenceSchemas(owner).find(s => s.jobBoard === "workday")!;
    const other = store.createProfile("Other schema identity");
    const otherSchema = store.listApplicationPreferenceSchemas(other.id).find(s => s.jobBoard === "workday")!;
    expect(schema).toHaveProperty("id");
    expect(otherSchema).not.toEqual(schema);
    const id = "id" in schema ? schema.id : undefined;
    const preference = store.saveApplicationPreference(owner,null,{name:"Workday",schemaId:id,isDefault:true,data:{}});
    expect(preference.schemaId).toBe(id);
    store.resetApplicationPreferenceSchema(owner,"workday",schema.revision);
    expect(store.listApplicationPreferences(owner)[0].schemaId).toBe(id);
    expect(store.listApplicationPreferenceSchemas(owner).find(s => s.jobBoard === "workday")).toMatchObject({id});
  } finally { store.close(); }
});
