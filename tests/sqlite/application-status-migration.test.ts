import { test, expect } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  openStore,
  DEFAULT_PROFILE_ID,
} from "../fixtures/store.ts";

test("rejects obsolete application statuses without changing linked answers", () => {
  const dir = mkdtempSync(join(tmpdir(), "moya-status-upgrade-"));
  const path = join(dir, "test.sqlite");
  const job = {
    id: "a6fc0143-2ef0-42f8-a164-4d13f2943519",
    company: "Example",
    role: "Engineer",
    url: "https://example.com/jobs/1",
    createdAt: "2026-12-01T00:00:00.000Z",
    status: "saved",
    notes: "Retained notes",
  };
  try {
    const initial = openStore(path);
    initial.updateJobRecord({ revision: 0, job });
    initial.saveApplicationAnswers(DEFAULT_PROFILE_ID, job.id, {
      "Verified question": "Verified response",
    });
    initial.close();

    const upgraded = openStore(path);
    const { jobs, revisions } = upgraded.getJobList(DEFAULT_PROFILE_ID);
    expect(jobs[0]).toMatchObject({ ...job, status: "saved" });
    expect(revisions[job.id]).toBe(1);
    expect(upgraded.listApplicationAnswers(DEFAULT_PROFILE_ID, job.id)).toEqual({
      "Verified question": "Verified response",
    });
    expect(() =>
      upgraded.updateJobRecord({
        revision: 1,
        job: { ...job, status: "ready_for_review" },
      }),
    ).toThrow(/status/i);
    upgraded.close();

    const direct = new DatabaseSync(path);
    try {
      expect(() =>
        direct.prepare("UPDATE applications SET status=? WHERE id=?").run(
          "ready_for_review",
          job.id,
        ),
      ).toThrow(/status|constraint/i);
    } finally {
      direct.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
