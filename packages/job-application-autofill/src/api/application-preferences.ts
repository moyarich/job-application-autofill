import {workspaceFetch} from "../auth/client";
import type { RJSFSchema } from "@rjsf/utils";

export type BoardPreferenceSchema = {
  id?: string;
  jobBoard: string;
  label: string;
  schema: RJSFSchema;
  revision?: number;
};
export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
export type PreferenceData = Record<string, JsonValue>;

export type ApplicationPreference = {
  schemaId?: string | null;
  id: string;
  name: string;
  isDefault: boolean;
  jobBoard: string | null;
  data: PreferenceData;
  revision: number;
  updatedAt: string;
};
export type PreferenceSelection = {
  jobBoard: string | null;
  selectedId: string | null;
  preference: ApplicationPreference | null;
};

export async function preferenceRequest<T>(
  profileId: string,
  path = "",
  method = "GET",
  body?: unknown,
): Promise<T> {
  const response = await workspaceFetch("/api/" + path, {
    method,
    headers: {
      "X-Moya-Client": "dashboard",
      "X-Profile-Id": profileId,
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  const result = await response.json();
  if (!response.ok)
    throw new Error(result.error || "Could not save application preferences.");
  return result;
}
