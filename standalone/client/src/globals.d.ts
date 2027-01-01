/// <reference types="vite/client" />
declare module "*.css";

// Powłoka desktopowa (Electron preload) — obecna tylko na Win/Linux/macOS.
// W APK/przeglądarce undefined i klient działa jak dotąd.
interface OsaDesktopBridge {
  platform: string;
  version: string;
  fetch: (req: {
    method?: string;
    url: string;
    headers?: Record<string, string>;
    body?: string | null;
    timeoutMs?: number;
  }) => Promise<{ status: number; headers: Record<string, string>; bodyText: string }>;
  onFlushRequest: (cb: () => void) => void;
}
interface Window {
  osaDesktop?: OsaDesktopBridge;
}
