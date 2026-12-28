// Most do natywnego silnika widgetów (Capacitor plugin OsaWidgetEngine:
// SQLite + Android Keystore). Poza APK zwraca null — panel działa na
// silniku TS i oznacza natywny stan jako UNKNOWN, nie fikcję.
import { Capacitor, registerPlugin } from "@capacitor/core";

export interface NativeWidgetState {
  native: boolean; stoppedLocal: boolean; pendingGates: number;
  queued: number; events: number; online: boolean;
  source: string; updatedAt: number; pendingView: string; pendingWidget: string;
}
export interface NativeGate {
  id: number; widgetId: string; projectId: string; title: string;
  status: string; requestedBy: string; createdAt: number;
}
interface OsaWidgetEnginePlugin {
  getNativeState(): Promise<NativeWidgetState>;
  listGates(): Promise<{ gates: NativeGate[] }>;
  decideGate(opts: { id: number; approve: boolean }): Promise<{ ok: boolean }>;
  issueCommand0(): Promise<{ id: number; confirmations: { runtimeId: string; state: string; ackAt: number | null; source: string }[] }>;
  resumeLocal(): Promise<{ ok: boolean }>;
  syncQueue(): Promise<{ synced: number; queued: number; online: boolean }>;
}

const plugin = registerPlugin<OsaWidgetEnginePlugin>("OsaWidgetEngine");

export async function nativeState(): Promise<NativeWidgetState | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try { return await plugin.getNativeState(); } catch { return null; }
}
export async function nativeGates(): Promise<NativeGate[] | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try { return (await plugin.listGates()).gates; } catch { return null; }
}
export async function nativeDecideGate(id: number, approve: boolean): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try { return (await plugin.decideGate({ id, approve })).ok; } catch { return false; }
}
export async function nativeCommand0() {
  if (!Capacitor.isNativePlatform()) return null;
  try { return await plugin.issueCommand0(); } catch { return null; }
}
export async function nativeResume(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try { return (await plugin.resumeLocal()).ok; } catch { return false; }
}
export async function nativeSync() {
  if (!Capacitor.isNativePlatform()) return null;
  try { return await plugin.syncQueue(); } catch { return null; }
}
