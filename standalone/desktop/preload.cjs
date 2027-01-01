// OSA Proof Desktop — preload (contextIsolation, sandbox).
// Renderer dostaje dokładnie trzy rzeczy: znacznik platformy,
// natywny fetch (odpowiednik CapacitorHttp z APK) i sygnał flush
// przed zamknięciem. Żadnego Node, żadnych ścieżek, żadnych sekretów.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("osaDesktop", Object.freeze({
  platform: process.platform, // "win32" | "darwin" | "linux"
  version: "0.1.0",
  // Zwraca { status, headers, bodyText } — kształt jak CapacitorHttp
  // po stronie runtime.ts (parsowanie JSON robi klient).
  fetch: (req) => ipcRenderer.invoke("osa:fetch", req),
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
