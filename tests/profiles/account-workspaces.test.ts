import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { openAccountWorkspace } from "../../packages/resume-api/src/database/account-workspaces.ts";

describe("account workspace storage", () => {
  it("does not share profiles or resumes across account databases", () => {
    const root = mkdtempSync(join(tmpdir(), "moya-accounts-"));
    const a = openAccountWorkspace(root, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
    const b = openAccountWorkspace(root, "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb");
    try {
      const profile = a.createProfile("Private profile");
      const resume = a.createResume(profile.id, "Private resume");
      expect(b.listProfiles().some((row) => row.id === profile.id)).toBe(false);
      expect(() => b.listResumes(profile.id)).toThrow();
      expect(a.listResumes(profile.id)).toContainEqual(resume);
      expect(() => openAccountWorkspace(root, "../legacy")).toThrow();
    } finally {
      a.close();
      b.close();
      rmSync(root, { recursive: true, force: true });
    }
  });
});
