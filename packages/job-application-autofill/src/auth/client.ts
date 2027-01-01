export type Account = {
  username: string;
  profileId: string;
  admin: boolean;
  expires: number;
};
export async function authRequest(
  action: string,
  body?: Record<string, string>,
): Promise<Account | null> {
  const response = await fetch("/auth/" + action, {
    method: body ? "POST" : "GET",
    cache: "no-store",
    headers: {
      "X-Moya-Client": "dashboard",
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Account request failed.");
  return data;
}

let challenge: Promise<boolean> | undefined;
export async function workspaceFetch(url: string, options?: RequestInit) {
  const send = () => fetch(url, options);
  let response = await send();
  if (response.status === 428) {
    challenge ??= new Promise<boolean>((resolve) => {
      window.dispatchEvent(
        new CustomEvent("moya-confirm", { detail: resolve }),
      );
    }).finally(() => {
      challenge = undefined;
    });
    if (await challenge) response = await send();
  }
  if (response.status === 401) window.dispatchEvent(new Event("moya-expired"));
  return response;
}
