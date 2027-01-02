import {
  openStore as openDatabase,
  DEFAULT_PROFILE_ID,
} from "../../packages/job-application-api/src/database/store.ts";
export * from "../../packages/job-application-api/src/database/store.ts";

// Repository fixtures use predictable IDs. Production registration always generates a UUID.
export function openStore(file: string) {
  const store = openDatabase(file);
  if (!store.findUser("Default profile"))
    store.registerUser("Default profile", "fixture", DEFAULT_PROFILE_ID);
  return Object.assign(store, {
    createProfile(name: string) {
      return store.getProfile(store.registerUser(name, "fixture"));
    },
  });
}

import { createProfileHandler } from "../../packages/job-application-api/src/server/app.ts";
export function fixtureApi(
  store: ReturnType<typeof openDatabase>,
  options: { origin: string },
) {
  return createProfileHandler(store, options, DEFAULT_PROFILE_ID);
}
