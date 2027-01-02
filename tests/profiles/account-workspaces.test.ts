import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { openAccountWorkspace } from "../../packages/job-application-api/src/database/account-workspaces.ts";

it("isolates SQLite files and rejects account path traversal", () => {
  const root = mkdtempSync(join(tmpdir(), "moya-accounts-"));
  const ownerId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const otherId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const a = openAccountWorkspace(root, ownerId);
  const b = openAccountWorkspace(root, otherId);
  try {
    const aProfile = a.getProfile(a.registerUser("owner", "fixture-password-hash", ownerId));
    const bProfile = b.getProfile(b.registerUser("other", "fixture-password-hash", otherId));
    const resume = a.createResume(aProfile.id, "Private resume");
    expect(b.listProfiles()).toEqual([bProfile]);
    expect(b.listResumes(bProfile.id)).toEqual([]);
    expect(() => b.listResumes(aProfile.id)).toThrow();
    expect(a.listResumes(aProfile.id)).toContainEqual(resume);
    expect(() => openAccountWorkspace(root, "../legacy")).toThrow();
  } finally {
    a.close();
    b.close();
    rmSync(root, { recursive: true, force: true });
  }
});
