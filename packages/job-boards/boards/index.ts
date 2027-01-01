import type { JobSiteAdapter } from "../types.ts";
import greenhouse from "./greenhouse/index.ts";
import rippling from "./rippling/index.ts";
import lever from "./lever/index.ts";
import workday from "./workday/index.ts";
import ashby from "./ashby/index.ts";
import smartRecruiters from "./smart-recruiters/index.ts";

export const ADAPTERS: Readonly<Record<string, JobSiteAdapter>> = Object.freeze(
  {
    greenhouse,
    lever,
    rippling,
    workday,
    ashby,
    "smart-recruiters": smartRecruiters,
  },
);
