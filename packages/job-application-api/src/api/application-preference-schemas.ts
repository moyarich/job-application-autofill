import type { RouteHandler } from "../types/types.ts";
import { reply } from "../server/reply.ts";
import { record } from "./record.ts";

export const handleApplicationPreferenceSchemas: RouteHandler = async ({req,url,store,profileId}) => {
  const pathname = url.pathname.replace(/^\/api\/application-preferences\/schemas(?=\/|$)/, "/api/application-preference-schemas");
  if (pathname === "/api/application-preference-schemas" && req.method === "GET")
    return reply(200, {
      schemas: store.listApplicationPreferenceSchemas(profileId),
      availableBoards: store.listApplicationPreferenceSchemas().map(({jobBoard,label}) => ({jobBoard,label})),
    });
  const reset = pathname.match(/^\/api\/application-preference-schemas\/([a-z0-9-]+)\/reset$/i);
  if (reset && req.method === "POST") {
    const body = record(await req.readJson());
    if (!Number.isInteger(body.revision))
      throw new Error("Expected a schema revision.");
    return reply(200, {
      schemas: store.resetApplicationPreferenceSchema(profileId, reset[1], body.revision as number),
    });
  }
  const schema = pathname.match(/^\/api\/application-preference-schemas\/([a-z0-9-]+)$/i);
  if (schema && req.method === "GET")
    return reply(200, { versions: store.listApplicationPreferenceSchemaVersions(profileId, schema[1]) });
  if (schema && (req.method === "PUT" || req.method === "POST" || req.method === "DELETE")) {
    const body = record(await req.readJson());
    return reply(200, { schemas: store.saveApplicationPreferenceSchema(profileId, schema[1], req.method === "DELETE" ? null : body.schema, typeof body.revision === "number" ? body.revision : undefined) });
  }
  return undefined;
};
