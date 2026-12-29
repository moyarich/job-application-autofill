import { useEffect, useState } from "react";
import { getLlmStatus, controlLlm } from "../../api/llm";
import { WorkspaceHeader } from "../../components/WorkspaceHeader/WorkspaceHeader";

export function PageLlmManagement() {
  const [state, setState] = useState({ status: "checking", busy: false });
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (working) return;
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function check() {
      try {
        const result = await getLlmStatus(abort.signal);
        if (!abort.signal.aborted) setState(result);
      } catch {
        if (!abort.signal.aborted) setState({ status: "offline", busy: false });
      } finally {
        if (!abort.signal.aborted) timer = setTimeout(check, 3000);
      }
    }
    void check();
    return () => { abort.abort(); clearTimeout(timer); };
  }, [working]);
  async function change(action: "start" | "stop") {
    setWorking(true);
    setError("");
    try { setState(await controlLlm(action)); }
    catch (cause) { setError(String(cause)); }
    finally { setWorking(false); }
  }
  return (
    <>
      <WorkspaceHeader title="LLM management" />
      <section className="panel" aria-label="Local LLM service">
        <h2>Local LLM service</h2>
        <p role="status">Status: {state.status}{state.busy ? " — processing" : ""}</p>
        {state.status === "offline" && <p>Start the configured LLM server to connect.</p>}
        {error && <p role="alert">{error}</p>}
        <div className="actions">
          <button className="primary" type="button" disabled={working || state.busy || !["stopped", "failed"].includes(state.status)} onClick={() => void change("start")}>Start model</button>
          <button className="secondary" type="button" disabled={working || state.busy || state.status !== "ready"} onClick={() => void change("stop")}>Stop model</button>
        </div>
      </section>
    </>
  );
}
