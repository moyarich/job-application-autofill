import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import {
  readEmployerCredentials,
  saveEmployerCredentials,
  vaultEnabled,
} from "../packages/job-boards/credential-store.ts";
import { employerAccountIdentity } from "@moyarich/job-boards/employer-account";

const [, , profile, job] = process.argv;
if (!vaultEnabled()) throw new Error("Enable Bitwarden first.");
const db = new DatabaseSync(process.env.MOYA_DB_PATH, { readOnly: true });
const row = db
  .prepare(
    `SELECT a.url,a.company,c.email FROM applications a
JOIN resumes r ON r.id=a.resume_id AND r.profile_id=a.profile_id
JOIN profile_contact c ON c.id=r.contact_id AND c.profile_id=r.profile_id
WHERE a.profile_id=? AND a.id=?`,
  )
  .get(profile, job);
db.close();
const identity = row && employerAccountIdentity(row.url, row.company);
if (
  identity?.provider !== "workday" ||
  !/^[a-z0-9-]+\.wd\d+\.myworkdayjobs\.com$/.test(identity.host) ||
  !row.email
)
  throw new Error("Select a saved Workday job with a linked resume and email.");
const password = readFileSync(0, "utf8");
if (!password || password.length > 1024)
  throw new Error("Invalid password length.");
await saveEmployerCredentials(profile, identity, {
  email: row.email,
  password,
});
const saved = await readEmployerCredentials(profile, identity);
if (saved?.email !== row.email || saved.password !== password)
  throw new Error("Could not verify the vault entry.");
console.log("Verified the saved login for " + identity.host);
