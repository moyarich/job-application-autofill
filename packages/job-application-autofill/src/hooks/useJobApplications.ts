import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import type { JobApplication } from "../index";
import { usePendingSave } from "./PendingSaves";
import { readJobs, saveJob, deleteJob } from "../api/client";

export interface IJobApplications {
  jobs: JobApplication[];
  setJobs: Dispatch<SetStateAction<JobApplication[]>>;
  jobsHydrated: boolean;
  flushJobs: () => Promise<void>;
  removeJob: (jobId: string) => Promise<void>;
}

/** Applications have their own list, revision, and save queue. No resume state. */
export function useJobApplications({
  profileId,
  enabled,
  applicationId,
  setMessage,
}: {
  profileId: string;
  enabled: boolean;
  applicationId: string | null;
  setMessage: Dispatch<SetStateAction<string>>;
}): IJobApplications {
  const [jobs, setJobs] = useState<JobApplication[]>([]);
  const [jobsHydrated, setJobsHydrated] = useState(false);
  const revisionsRef = useRef<Record<string, number>>({});
  const savedRef = useRef("");
  const queue = useRef<Promise<void>>(Promise.resolve());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const blocked = useRef(false);
  const scope = useRef({ profileId, enabled });
  const generation = useRef(0);
  const [loadedProfile, setLoadedProfile] = useState<string | null>(null);
  const latestJobs = useRef(jobs);
  latestJobs.current = jobs;
  scope.current = { profileId, enabled };
  const hydrated = enabled && jobsHydrated && loadedProfile === profileId;

  useEffect(() => {
    const epoch = ++generation.current;
    let cancelled = false;
    setJobsHydrated(false);
    setLoadedProfile(null);
    setJobs([]);
    if (!enabled) return;
    queue.current.catch(() => {}).then(() => readJobs(profileId))
      .then((result) => {
        if (cancelled || generation.current !== epoch) return;
        setJobs(result.jobs);
        revisionsRef.current = result.revisions;
        savedRef.current = JSON.stringify(result.jobs);
        blocked.current = false;
        setLoadedProfile(profileId);
        setJobsHydrated(true);
      })
      .catch((error) => {
        if (!cancelled)
          setMessage("Could not load applications: " + String(error));
      });
    return () => {
      cancelled = true;
    };
  }, [profileId, enabled]);

  async function persistJobs(snapshot = latestJobs.current) {
    if (!hydrated || scope.current.profileId !== profileId || !scope.current.enabled)
      throw new Error("Application profile changed before saving.");
    const epoch = generation.current;
    const assertScope = () => {
      if (generation.current !== epoch || scope.current.profileId !== profileId || !scope.current.enabled)
        throw new Error("Application profile changed before saving.");
    };
    if (blocked.current)
      throw new Error("Application updates could not be saved.");
    const signature = JSON.stringify(snapshot);
    if (signature === savedRef.current) return;
    const previous = JSON.parse(savedRef.current || "[]") as JobApplication[];
    const before = new Map(previous.map((job) => [job.id, job]));
    const after = new Map(snapshot.map((job) => [job.id, job]));
    for (const job of snapshot) {
      assertScope();
      if (JSON.stringify(before.get(job.id)) === JSON.stringify(job)) continue;
      const result = await saveJob(profileId, {
        revision: revisionsRef.current[job.id] ?? 0,
        job,
      });
      assertScope();
      revisionsRef.current[job.id] = result.revision;
      before.set(job.id, job);
      savedRef.current = JSON.stringify([...before.values()]);
    }
    for (const previousJob of previous) {
      if (after.has(previousJob.id)) continue;
      assertScope();
      await deleteJob(
        profileId,
        previousJob.id,
        revisionsRef.current[previousJob.id],
      );
      assertScope();
      delete revisionsRef.current[previousJob.id];
      before.delete(previousJob.id);
      savedRef.current = JSON.stringify([...before.values()]);
    }
    savedRef.current = signature;
  }

  useEffect(() => {
    if (!hydrated || applicationId || blocked.current) return;
    if (JSON.stringify(jobs) === savedRef.current) return;
    const current = setTimeout(() => {
      queue.current = queue.current.then(() => persistJobs(jobs)).catch((error) => {
        if (scope.current.profileId !== profileId) return;
        blocked.current = true;
        setMessage("Could not save applications: " + String(error));
      });
    }, 350);
    timer.current = current;
    return () => clearTimeout(current);
  }, [jobs, hydrated, applicationId, profileId]);

  async function flushJobs() {
    if (timer.current) clearTimeout(timer.current);
    if (!hydrated) return;
    const operation = queue.current.then(() => persistJobs());
    queue.current = operation.catch(() => {});
    await operation;
    if (blocked.current)
      throw new Error("Application updates could not be saved.");

  }

  async function removeJob(jobId: string) {
    if (timer.current) clearTimeout(timer.current);
    const operation = queue.current.then(async () => {
      await persistJobs();
      if (scope.current.profileId !== profileId) throw new Error("Application profile changed.");
      await deleteJob(profileId, jobId, revisionsRef.current[jobId]);
      if (scope.current.profileId !== profileId) return;
      delete revisionsRef.current[jobId];
      const saved = JSON.parse(savedRef.current || "[]") as JobApplication[];
      savedRef.current = JSON.stringify(
        saved.filter((job) => job.id !== jobId),
      );
      setJobs((items) => items.filter((job) => job.id !== jobId));
    });
    queue.current = operation.catch(() => {});
    await operation;
  }

  usePendingSave(
    () =>
      hydrated &&
      !applicationId &&
      JSON.stringify(jobs) !== savedRef.current,
    flushJobs,
  );

  return { jobs: hydrated ? jobs : [], setJobs, jobsHydrated: hydrated, flushJobs, removeJob };
}
