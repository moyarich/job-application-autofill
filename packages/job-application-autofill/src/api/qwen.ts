export async function getQwenStatus(signal?: AbortSignal): Promise<{ status: string; busy: boolean }> {
  const response = await fetch("/api/resume/qwen/status", { signal });
  if (!response.ok) throw new Error("Qwen status unavailable");
  return response.json();
}
