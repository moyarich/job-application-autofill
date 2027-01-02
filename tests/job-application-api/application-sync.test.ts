import { describe, expect, it, vi } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import {
  createApplicationSync,
  classifyChange,
  automaticChoice,
  normalizedUrl,
  parseMapping,
  parseStatusMapping,
  decodeStatus,
} from "../../packages/job-application-api/src/database/repositories/application-sync.ts";
import type { createConnections } from "../../packages/job-application-api/src/database/repositories/connections.ts";

const mapping = {
  baseId: "app123",
  tableId: "tbl123",
  fields: { company: "fld1", role: "fld2", url: "fld3", notes: "fld4" },
};

describe("application transfer", () => {
  it("only chooses safe synchronization directions", () => {
    expect(automaticChoice("local_changed", true)).toBe("local");
    expect(automaticChoice("local_changed", false)).toBeNull();
    expect(automaticChoice("remote_changed", false)).toBe("remote");
    expect(automaticChoice("converged", false)).toBe("remote");
    for (const state of [
      "conflict",
      "diverged",
      "remote_missing",
      "unchanged",
    ] as const) {
      expect(automaticChoice(state, true)).toBeNull();
    }
  });
  it("supports optional one-to-one status mappings and rejects ambiguous values", () => {
    const status = {
      fieldId: "fld5",
      values: {
        saved: "New",
        in_progress: "Working",
        submitted: "Applied",
        interview: "Interviewing",
        rejected: "Declined",
      },
    };
    expect(parseMapping({ ...mapping, status })).toEqual({
      ...mapping,
      status,
    });
    expect(decodeStatus(parseStatusMapping(status, []), "Applied")).toBe(
      "submitted",
    );
    const legacy = {
      ...status,
      values: { ...status.values, ready_for_review: "Review" },
    };
    const converted = parseStatusMapping(legacy, []);
    expect(converted).toEqual({ ...status, legacyReview: "Review" });
    expect(decodeStatus(converted, "Review")).toBe("in_progress");
    expect(parseMapping({ ...mapping, status: legacy }).status).toEqual(
      converted,
    );
    expect(
      decodeStatus(parseStatusMapping(status, []), "Unknown"),
    ).toBeUndefined();
    expect(() =>
      parseStatusMapping(
        { ...status, values: { ...status.values, rejected: "New" } },
        [],
      ),
    ).toThrow();
    expect(() => parseStatusMapping(status, ["fld5"])).toThrow();
  });
  it("distinguishes independent edits, conflicts, convergence and missing records", () => {
    expect(classifyChange("a", "a", "a", "a")).toBe("unchanged");
    expect(classifyChange("a", "a", "b", "a")).toBe("local_changed");
    expect(classifyChange("a", "a", "a", "b")).toBe("remote_changed");
    expect(classifyChange("a", "a", "b", "c")).toBe("conflict");
    expect(classifyChange("a", "a", "b", "b")).toBe("converged");
    expect(classifyChange("a", "b", "a", "b")).toBe("diverged");
    expect(classifyChange("a", "a", "a", null)).toBe("remote_missing");
  });
  it("validates field identifiers and normalizes HTTPS URLs", () => {
    expect(parseMapping(mapping)).toEqual(mapping);
    expect(() =>
      parseMapping({
        ...mapping,
        fields: { ...mapping.fields, notes: "fld1" },
      }),
    ).toThrow();
    expect(normalizedUrl("https://example.com/job#details")).toBe(
      "https://example.com/job",
    );
    expect(normalizedUrl("http://example.com")).toBeNull();
    expect(normalizedUrl("https://user:password@example.com")).toBeNull();
  });

  it("imports new URLs only and skips existing exports", async () => {
    const db = new DatabaseSync(":memory:");
    try {
      db.exec(
        "CREATE TABLE connections(id TEXT PRIMARY KEY, profile_id TEXT NOT NULL); CREATE TABLE applications(profile_id TEXT, id TEXT, PRIMARY KEY(profile_id,id)); CREATE TABLE connection_mappings(connection_id TEXT PRIMARY KEY, mapping_json TEXT)",
      );
      db.exec(
        readFileSync(
          new URL(
            "../../packages/job-application-api/src/database/tables/connection-transfers.sql",
            import.meta.url,
          ),
          "utf8",
        ),
      );
      db.exec(
        readFileSync(
          new URL(
            "../../packages/job-application-api/src/database/tables/connection-sync-runs.sql",
            import.meta.url,
          ),
          "utf8",
        ),
      );
      db.exec(
        readFileSync(
          new URL(
            "../../packages/job-application-api/src/database/tables/connection-schedules.sql",
            import.meta.url,
          ),
          "utf8",
        ),
      );
      db.exec(
        "INSERT INTO connections VALUES('connection','profile'); INSERT INTO applications VALUES('profile','job')",
      );
      const listConnections = vi.fn(() => [
        { id: "connection", connectorId: "airtable", allowWrites: true },
      ]);
      const callConnectionTool = vi.fn(async () => ({
        records: [
          {
            id: "rec1",
            fields: {
              fld1: "Company",
              fld2: "Engineer",
              fld3: "https://example.com/job",
              fld4: "",
            },
          },
        ],
      }));
      const connections = {
        listConnections,
        callConnectionTool,
      } as unknown as ReturnType<typeof createConnections>;
      db.prepare("INSERT INTO connection_mappings VALUES(?,?)").run(
        "connection",
        JSON.stringify(mapping),
      );
      const job = {
        id: "job",
        company: "Company",
        role: "Engineer",
        url: "https://example.com/job",
        notes: "",
      };
      const save = vi.fn();
      const sync = createApplicationSync(
        db,
        connections,
        () => ({ jobs: [job] }),
        save,
      );
      expect(
        await sync.importConnectionApplications("profile", "connection"),
      ).toEqual({ imported: 0, skipped: 1 });
      expect(save).not.toHaveBeenCalled();
      expect(
        await sync.exportConnectionApplication("profile", "connection", {
          jobId: "job",
        }),
      ).toEqual({ created: false, reason: "already exists" });
      expect(callConnectionTool).toHaveBeenCalledTimes(2);
      expect(sync.listConnectionHistory("profile", "connection")).toHaveLength(
        2,
      );
      expect(sync.listConnectionRecordLinks("profile", "connection")).toEqual(
        [],
      );
      expect(sync.getConnectionSchedule("profile", "connection")).toBeNull();
      expect(() =>
        sync.saveConnectionSchedule("profile", "connection", {
          intervalMinutes: 1,
        }),
      ).toThrow();
      expect(
        sync.saveConnectionSchedule("profile", "connection", {
          intervalMinutes: 60,
        }),
      ).toMatchObject({ intervalMinutes: 60 });
      await sync.runDueConnectionSchedules();
      expect(callConnectionTool).toHaveBeenCalledTimes(2);
      db.prepare(
        "UPDATE connection_schedules SET next_run_at=? WHERE connection_id=?",
      ).run("2000-01-01T00:00:00.000Z", "connection");
      await sync.runDueConnectionSchedules();
      expect(sync.getConnectionSchedule("profile", "connection")).toMatchObject(
        { intervalMinutes: 60 },
      );
      expect(callConnectionTool).toHaveBeenCalledTimes(3);
      expect(
        sync.saveConnectionSchedule("profile", "connection", {
          intervalMinutes: null,
        }),
      ).toBeNull();
      db.prepare(
        "INSERT INTO connection_record_links VALUES(?,?,?,?,?,?,?,?,?)",
      ).run(
        "connection",
        "profile",
        "job",
        "app123",
        "tbl123",
        "rec1",
        "old-local",
        "old-remote",
        "2026-11-24",
      );
      const report = await sync.reviewConnectionChanges(
        "profile",
        "connection",
      );
      expect(report.changes).toHaveLength(1);
      expect(report.changes[0].state).toBe("converged");
      expect(report.changes[0].reviewToken).toMatch(/^[a-f0-9]{64}$/);
      expect(save).not.toHaveBeenCalled();
      expect(callConnectionTool.mock.calls).toHaveLength(4);
      expect(sync.listConnectionHistory("profile", "connection")).toHaveLength(
        3,
      );
      callConnectionTool.mockResolvedValueOnce({
        records: [],
      });
      // A stale review must fail before either side is written.
      await expect(
        sync.resolveConnectionChange("profile", "connection", {
          applicationId: "job",
          reviewToken: report.changes[0].reviewToken,
          choice: "remote",
        }),
      ).rejects.toThrow("Invalid Airtable record");
      expect(save).not.toHaveBeenCalled();
      const outcome = await sync.syncConnectionApplications(
        "profile",
        "connection",
      );
      expect(outcome.failed).toBe(1);
      expect(sync.listConnectionHistory("profile", "connection")).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            direction: "sync",
            status: "partial",
            failureCode: "resolution_failed",
            result: expect.objectContaining({ failed: 1 }),
          }),
        ]),
      );
      db.prepare(
        "INSERT INTO connection_sync_runs(id,connection_id,status,started_at) VALUES(?,?,?,?)",
      ).run("interrupted", "connection", "running", "2026-11-24");
      expect(sync.listConnectionHistory("profile", "connection")).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: "interrupted", status: "interrupted" }),
        ]),
      );
    } finally {
      db.close();
    }
  });
});
