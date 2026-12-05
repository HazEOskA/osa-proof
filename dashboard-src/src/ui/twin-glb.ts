export const MAX_TWIN_BYTES = 12 * 1024 * 1024;

function noExternal(value: unknown): boolean {
  const pending = [value];
  while (pending.length) {
    const item = pending.pop();
    if (item === null || typeof item !== "object") continue;
    for (const [k,v] of Object.entries(item)) {
      if (k === "uri") return false;
      if (v !== null && typeof v === "object") pending.push(v);
    }
  }
  return true;
}

export function checkTwinGlb(bytes: ArrayBuffer) {
  if (bytes.byteLength < 28 || bytes.byteLength > MAX_TWIN_BYTES) throw Error("Nieprawidłowy rozmiar GLB.");
  const view = new DataView(bytes);
  if (view.getUint32(0,true)!==0x46546c67 || view.getUint32(4,true)!==2 || view.getUint32(8,true)!==bytes.byteLength)
    throw Error("To nie jest plik GLB 2.0.");
  const jsonLength = view.getUint32(12,true);
  if (!jsonLength || jsonLength > Math.min(bytes.byteLength-20,2*1024*1024) ||
    view.getUint32(16,true)!==0x4e4f534a) throw Error("Niepoprawny opis sceny.");
  const value = JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(new Uint8Array(bytes,20,jsonLength)));
  if (!noExternal(value)) throw Error("GLB musi zawierać wszystkie tekstury i dane w jednym pliku.");
  const accessors: {count?: number}[] = value?.accessors;
  if (!Array.isArray(accessors) || accessors.length > 1500 ||
    accessors.some(a=>!Number.isSafeInteger(a?.count)||a.count!<0||a.count!>1_000_000) ||
    accessors.reduce((n,a)=>n+a.count!,0)>3_000_000) throw Error("Model przekracza limit złożoności.");
  if (!Array.isArray(value.meshes) || !value.meshes.length || value.meshes.length > 300)
    throw Error("Brak siatki lub zbyt wiele elementów 3D.");
}
