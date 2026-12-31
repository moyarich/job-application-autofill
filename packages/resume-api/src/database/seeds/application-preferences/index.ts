import ashbyPreferences from "./ashby.json" with { type: "json" };
import greenhousePreferences from "./greenhouse.json" with { type: "json" };
import leverPreferences from "./lever.json" with { type: "json" };
import smartRecruitersPreferences from "./smart-recruiters.json" with { type: "json" };
import workdayPreferences from "./workday.json" with { type: "json" };

export const applicationPreferenceSchemas = {
  ashby: { label: "Ashby", schema: ashbyPreferences },
  greenhouse: { label: "Greenhouse", schema: greenhousePreferences },
  lever: { label: "Lever", schema: leverPreferences },
  "smart-recruiters": {
    label: "SmartRecruiters",
    schema: smartRecruitersPreferences,
  },
  workday: { label: "Workday", schema: workdayPreferences },
};

