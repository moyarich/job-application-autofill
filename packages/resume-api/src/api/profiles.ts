import type { RouteHandler } from "../types/types.ts";
import { reply } from "../server/reply.ts";
import { record } from "./record.ts";

export const handleProfiles: RouteHandler = async ({
  req,
  url,
  store,
  profileId,
}) => {
  if (url.pathname === "/api/profiles" && req.method === "GET")
    return reply(200, {
      profiles: [store.getProfile(profileId)],
      defaultProfileId: profileId,
    });
  if (url.pathname === "/api/profiles/" + profileId && req.method === "PATCH") {
    const payload = record(await req.readJson());
    return reply(200, store.renameProfile(profileId, payload.name));
  }
};
