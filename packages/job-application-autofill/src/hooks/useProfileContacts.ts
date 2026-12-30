import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import { usePendingSave } from "./PendingSaves";

import { readContacts, updateProfileContact } from "../api/client";
import { Resume } from "@moyarich/resume";
import { ProfileContact } from "../types/api-types";

const contactValues = (entry: ProfileContact): Resume["contact"] => {
  return Object.fromEntries(
    Object.entries(entry).filter(
      ([key]) => !["id", "profileId", "name", "isDefault"].includes(key),
    ),
  ) as Resume["contact"];
};
const signature = (entry: ProfileContact) =>
  JSON.stringify({ name: entry.name, contact: contactValues(entry) });

export interface ProfileContacts {
  profileId: string;
  enabled: boolean;
  setMessage: Dispatch<SetStateAction<string>>;
}

/** Owns contact records and contact-record writes only. */
export function useProfileContacts({
  profileId,
  enabled,
  setMessage,
}: ProfileContacts) {
  const [contacts, setContacts] = useState<ProfileContact[]>([]);
  const [defaultContactId, setDefaultContactId] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const saved = useRef(new Map<string, string>());
  const queue = useRef<Promise<void>>(Promise.resolve());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const blocked = useRef(false);

  const scopeKey = JSON.stringify([profileId, enabled]);
  const scope = useRef(scopeKey);
  scope.current = scopeKey;
  const [loadedScope, setLoadedScope] = useState("");
  const ready = hydrated && loadedScope === scopeKey;
  const latest = useRef(contacts);
  latest.current = contacts;

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    setHydrated(false);
    setLoadedScope("");
    queue.current.catch(() => {}).then(() => readContacts(profileId))
      .then((items) => {
        if (cancelled || scope.current !== scopeKey) return;
        saved.current = new Map(
          items.map((item) => [item.id, signature(item)]),
        );
        setContacts(items);
        setDefaultContactId(items.find((item) => item.isDefault)?.id ?? null);
        blocked.current = false;
        setLoadedScope(scopeKey);
        setHydrated(true);
      })
      .catch((error) => {
        if (!cancelled) setMessage("Could not load contacts: " + String(error));
      });
    return () => {
      cancelled = true;
    };
  }, [profileId, enabled]);

  async function persistContacts() {
    if (!ready || scope.current !== scopeKey) throw new Error("Selection changed before saving.");
    const contacts = latest.current;
    if (blocked.current) throw new Error("Contact changes could not be saved.");
    for (const item of contacts) {
      const next = signature(item);
      if (next === saved.current.get(item.id)) continue;
      await updateProfileContact(
        profileId,
        item.id,
        item.name,
        contactValues(item),
        saved.current.get(item.id),
      );
      if (scope.current !== scopeKey) return;
      saved.current.set(item.id, next);
    }
  }

  useEffect(() => {
    if (!ready || blocked.current) return;
    if (
      !contacts.some((item) => signature(item) !== saved.current.get(item.id))
    )
      return;
    const current = setTimeout(() => {
      queue.current = queue.current.then(() => persistContacts()).catch((error) => {
        if (scope.current !== scopeKey) return;
        blocked.current = true;
        setMessage("Could not save contacts: " + String(error));
      });
    }, 350);
    timer.current = current;
    return () => clearTimeout(current);
  }, [contacts, ready, profileId]);

  async function flushContacts() {
    if (timer.current) clearTimeout(timer.current);
    if (!ready) return;
    const operation = queue.current.then(() => persistContacts());
    queue.current = operation.catch(() => {});
    await operation;
  }

  usePendingSave(
    () =>
      ready &&
      contacts.some((item) => signature(item) !== saved.current.get(item.id)),
    flushContacts,
  );

  return {
    contacts: ready ? contacts : [],
    setContacts,
    defaultContactId: ready ? defaultContactId : null,
    setDefaultContactId,
    contactsHydrated: ready,
    flushContacts,
  };
}
