import { useAccount } from "../../auth/AccountGate";
import { useCallback, useEffect, useRef, useState } from "react";
import { getLlmStatus, controlLlm, type LlmStatus } from "../../api/llm";
import { WorkspaceHeader } from "../../components/WorkspaceHeader/WorkspaceHeader";

export function PageLlmManagement() {
  const admin = useAccount()?.admin;
  const [state, setState] = useState<LlmStatus>({ status: "checking", busy: false });
  const [checking, setChecking] = useState(false);
  const [working, setWorking] = useState(false);
  const [lastChecked, setLastChecked] = useState<Date | null>(null);
  const [error, setError] = useState("");
  const inFlight = useRef<AbortSignal | null | undefined>(null);

  const check = useCallback(async (signal?: AbortSignal) => {
    if (inFlight.current !== null && !inFlight.current?.aborted) return;
    inFlight.current = signal;
    setChecking(true);
    setError("");
    try {
      const result = await getLlmStatus(signal);
      if (!signal?.aborted) {
        setState(result);
        setLastChecked(new Date());
      }
    } catch {
      if (!signal?.aborted) {
        setError("Unable to check LLM status.");
        setState({ status: "offline", busy: false });
        setLastChecked(new Date());
      }
    } finally {
      if (inFlight.current === signal) {
        inFlight.current = null;
        if (!signal?.aborted) setChecking(false);
      }
    }
  }, []);

  useEffect(() => {
    const abort = new AbortController();
    void check(abort.signal);
    return () => abort.abort();
  }, [check]);

  async function change(action: "start" | "stop") {
    setWorking(true);
    setError("");
    try {
      setState(await controlLlm(action));
      setLastChecked(new Date());
    } catch (cause) {
      setError(String(cause));
    } finally {
      setWorking(false);
    }
  }

  return (
    <>
      <WorkspaceHeader title="LLM management" />
      <section className="panel" aria-label="Local LLM service">
        <h2>LLM service</h2>
        <p>Provider: {state.provider ?? "local"}</p>
        <p role="status">Status: {state.status}{state.busy ? " — processing" : ""}</p>
        <p>Configured model: {state.configuredModel ?? "Unknown"}</p>
        <p>Loaded model: {state.loadedModel ?? (state.loadedModel === null ? "Not loaded" : "Unknown")}</p>
        {lastChecked && <p>Last checked: {lastChecked.toLocaleString()}</p>}
        {state.status === "offline" && <p>Start the configured LLM server to connect.</p>}
        {error && <p role="alert">{error}</p>}
        <div className="actions">
          <button className="secondary" type="button" disabled={checking || working} onClick={() => void check()}>{checking ? "Checking…" : "Check status"}</button>
          {admin && state.lifecycle !== false && <button className="primary" type="button" disabled={checking || working || state.busy || !["stopped", "failed"].includes(state.status)} onClick={() => void change("start")}>Start model</button>}
          {admin && state.lifecycle !== false && <button className="secondary" type="button" disabled={checking || working || state.busy || state.status !== "ready"} onClick={() => void change("stop")}>Stop model</button>}
        </div>
      </section>
    </>
  );
}
