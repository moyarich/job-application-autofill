/* -------------------------------------------------------------------------
 * Answers state: load on change, manual refresh, save from employer form
 * ---------------------------------------------------------------------- */

import { useState, useCallback, useEffect, useRef } from "react";

import { fetchAnswers } from "../api/client";
import { saveEmployerFormAnswers } from "../api/answers";
import { AnswerMap, AnswersResponse } from "../types/api-types";
import { ApplicationQnA } from "../types/application-q-n-a";

export interface ApplicationAnswers {
  savedAnswers: AnswerMap;
  ApplicationQnAs: ApplicationQnA[];
  currentAnswerRecords: ApplicationQnA[];
  message: string;
  saving: boolean;
  refresh: () => Promise<void>;
  saveFromEmployerForm: (sessionId: string) => Promise<void>;
}
export function useApplicationAnswers(
  applicationId: string | null | undefined,
  profileId: string,
  resumeId: string | null | undefined,
): ApplicationAnswers {
  const [savedAnswers, setSavedAnswers] = useState<AnswerMap>({});
  const [ApplicationQnAs, setApplicationQnAs] = useState<ApplicationQnA[]>([]);
  const [currentAnswerRecords, setCurrentAnswerRecords] = useState<
    ApplicationQnA[]
  >([]);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);

  const key = JSON.stringify([applicationId, profileId, resumeId]);
  const scope = useRef(key);
  scope.current = key;
  const sequence = useRef(0);
  const [loadedKey, setLoadedKey] = useState("");
  const apply = useCallback((data: AnswersResponse) => {
    setSavedAnswers(data.answers ?? {});
    setApplicationQnAs(data.examples ?? []);
    setCurrentAnswerRecords(data.currentRecords ?? []);
  }, []);

  // Reset, then load whenever the application or profile changes.
  useEffect(() => {
    const request = ++sequence.current;
    setLoadedKey("");
    setMessage("");
    setSaving(false);
    apply({});
    if (!applicationId) return;

    const abort = new AbortController();
    fetchAnswers(applicationId, profileId, abort.signal)
      .then((data) => {
        if (scope.current !== key || sequence.current !== request) return;
        apply(data);
        setLoadedKey(key);
      })
      .catch(() => {
        /* Optional context: stay on the reset state. */
      });
    return () => abort.abort();
  }, [applicationId, profileId, apply, key]);

  const refresh = useCallback(async () => {
    if (!applicationId) return;
    const request = ++sequence.current;
    const data = await fetchAnswers(applicationId, profileId);
    if (scope.current !== key || sequence.current !== request) return;
    apply(data);
    setLoadedKey(key);
  }, [applicationId, profileId, apply]);

  const saveFromEmployerForm = useCallback(
    async (sessionId: string) => {
      if (scope.current !== key || !applicationId) return;
      setSaving(true);
      try {
        const result = await saveEmployerFormAnswers(
          sessionId,
          profileId,
          resumeId ?? undefined,
        );
        if (scope.current !== key) return;
        await refresh();
        if (scope.current !== key) return;
        setMessage(
          result.count
            ? "Saved answers from the employer form to this application."
            : "No completed custom answers detected on the current employer page.",
        );
      } catch (error) {
        if (scope.current !== key) return;
        setMessage(
          error instanceof Error ? error.message : "Unable to save answers.",
        );
      } finally {
        if (scope.current === key) setSaving(false);
      }
    },
    [profileId, resumeId, applicationId, key, refresh],
  );

  return {
    savedAnswers: loadedKey === key ? savedAnswers : {},
    ApplicationQnAs: loadedKey === key ? ApplicationQnAs : [],
    currentAnswerRecords: loadedKey === key ? currentAnswerRecords : [],
    message,
    saving,
    refresh,
    saveFromEmployerForm,
  };
}
