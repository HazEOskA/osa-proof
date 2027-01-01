// OSA standalone shim for @hatch/space-sdk/client.
// Typed RPC over HTTP to the owner's OSA Proof backend. The endpoint
// and bearer token live in localStorage (set on the endpoint config
// screen); secrets for Termux/MCP/providers never enter the APK.
import { QueryClient } from "@tanstack/react-query";
import type { CSSProperties, ReactNode } from "react";

export const ENDPOINT_KEY = "osa-proof-endpoint";
export const TOKEN_KEY = "osa-proof-token";
export const SESSION_KEY = "osa-proof-session";
export const USER_KEY = "osa-proof-user";
// v49: brak wpisanego endpointu właściciela w bundlu. Tryb embedded
// działa lokalnie; tryb zdalny wymaga endpointu z ustawień/parowania.
export const DEFAULT_ENDPOINT = "";

export function getEndpoint(): string {
  try {
    return (localStorage.getItem(ENDPOINT_KEY) ?? DEFAULT_ENDPOINT).replace(/\/+$/, "");
  } catch {
    return DEFAULT_ENDPOINT;
  }
}

export function getSession(): string {
  try {
    return localStorage.getItem(SESSION_KEY) ?? "";
  } catch {
    return "";
  }
}

export function clearSession(): void {
  try {
    localStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(USER_KEY);
  } catch { /* ignore */ }
  window.dispatchEvent(new Event("osa-auth-expired"));
}

export function getToken(): string {
  try {
    return localStorage.getItem(TOKEN_KEY) ?? "";
  } catch {
    return "";
  }
}

export const spaceQueryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, staleTime: 5_000 },
  },
});

let failureNotice: (() => string) | null = null;
export function setFailureNoticeText(fn: () => string): void {
  failureNotice = fn;
}

// Dwa kształty T: rejestr akcji (typeof Actions, wpisy {handler}) oraz
// klient (typeof api, wpisy-funkcje). Klient w kodzie używa typeof api.
export type ApiRequest<T, K extends keyof T> = T[K] extends {
  readonly __reqIn?: infer A;
  handler: (...args: any[]) => any;
}
  ? A
  : T[K] extends (...args: any[]) => any
    ? Parameters<T[K]>[0]
    : never;
export type ApiResponse<T, K extends keyof T> = T[K] extends {
  readonly __res?: infer R;
  handler: (...args: any[]) => any;
}
  ? R
  : T[K] extends (...args: any[]) => any
    ? Awaited<ReturnType<T[K]>>
    : never;

type ActionClient<T> = {
  [K in keyof T]: (args?: ApiRequest<T, K>) => Promise<ApiResponse<T, K>>;
};

export function createActionClient<T>(): ActionClient<T> {
  return new Proxy(
    {},
    {
      get(_target, prop) {
        if (typeof prop !== "string") return undefined;
        return async (args: unknown = {}) => {
          // v4: backend wbudowany w APK — akcje biegną lokalnie
          // (SQLite w aplikacji), zero adresu i tokenu. Tryb zdalny
          // (backend S22 + social login) tylko po świadomym przełączeniu
          // localStorage osa-proof-mode=remote.
          let mode = "embedded";
          try {
            mode = localStorage.getItem("osa-proof-mode") ?? "embedded";
          } catch { /* ignore */ }
          if (mode !== "remote") {
            const { dispatchEmbedded } = await import(
              "../../client/src/embedded/runtime"
            );
            const { data, invalidated } = await dispatchEmbedded(
              prop,
              args ?? {},
            );
            if (invalidated) void spaceQueryClient.invalidateQueries();
            return data;
          }
          const endpoint = getEndpoint();
          const token = getSession() || getToken();
          let res: Response;
          try {
            res = await fetch(`${endpoint}/actions`, {
              method: "POST",
              headers: {
                "content-type": "application/json",
                ...(token ? { authorization: `Bearer ${token}` } : {}),
              },
              body: JSON.stringify({ action: prop, args: args ?? {} }),
            });
          } catch (e) {
            throw new Error(
              `Brak połączenia z backendem OSA Proof (${endpoint || "ten sam origin"}). ` +
                `Sprawdź endpoint w ustawieniach aplikacji. (${e instanceof Error ? e.message : String(e)})`,
            );
          }
          if (res.headers.get("x-osa-invalidate") === "1") {
            void spaceQueryClient.invalidateQueries();
          }
          const text = await res.text();
          let data: any = null;
          try {
            data = text ? JSON.parse(text) : null;
          } catch {
            /* non-JSON error body */
          }
          if (res.status === 401 && getSession()) clearSession();
          if (!res.ok) {
            throw new Error(
              data?.error ??
                failureNotice?.() ??
                `Backend zwrócił HTTP ${res.status}.`,
            );
          }
          return data;
        };
      },
    },
  ) as ActionClient<T>;
}

export function SafeAreaTopScrim({
  backgroundColor,
}: {
  backgroundColor?: string;
}): ReactNode {
  const style: CSSProperties = {
    position: "fixed",
    top: 0,
    left: 0,
    right: 0,
    height: "env(safe-area-inset-top, 0px)",
    backgroundColor: backgroundColor ?? "transparent",
    zIndex: 50,
    pointerEvents: "none",
  };
  return <div aria-hidden style={style} />;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export async function fileToBase64(
  file: File,
): Promise<{ dataBase64: string; mimeType: string }> {
  const buf = new Uint8Array(await file.arrayBuffer());
  return { dataBase64: bytesToBase64(buf), mimeType: file.type };
}
