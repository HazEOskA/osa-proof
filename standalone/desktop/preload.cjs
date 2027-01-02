// OSA Proof Desktop — preload (contextIsolation, sandbox).
// Renderer dostaje: znacznik platformy, natywny fetch (odpowiednik
// CapacitorHttp z APK), sygnał flush przed zamknięciem i dostęp do
// bezpiecznego magazynu sekretów po kluczu (P0-02). Żadnego Node,
// żadnych ścieżek; sekrety tylko przez safeStorage w main.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("osaDesktop", Object.freeze({
  platform: process.platform, // "win32" | "darwin" | "linux"
  version: "0.1.1",
  // Zwraca { status, headers, bodyText } — kształt jak CapacitorHttp
  // po stronie runtime.ts (parsowanie JSON robi klient).
  fetch: (req) => ipcRenderer.invoke("osa:fetch", req),
  // P0-02: bezpieczny magazyn sekretów (safeStorage w main).
  secureAvailable: () => ipcRenderer.invoke("osa:secure-available"),
  secureGet: (key) => ipcRenderer.invoke("osa:secure-get", key),
  secureSet: (key, value) => ipcRenderer.invoke("osa:secure-set", key, value),
  secureRemove: (key) => ipcRenderer.invoke("osa:secure-remove", key),
  onFlushRequest: (cb) => {
    ipcRenderer.on("osa:flush-request", () => {
      try { cb(); } catch { /* flush nie może blokować wyjścia */ }
    });
  },
}));

// Znacznik dla CSS/JS: ta sama apka, powłoka desktopowa.
window.addEventListener("DOMContentLoaded", () => {
  document.documentElement.classList.add("osa-desktop");
  document.documentElement.dataset.osaPlatform = process.platform;
});
