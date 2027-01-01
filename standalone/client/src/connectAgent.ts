// v35: „Polecenie dla agenta” — wspólny przepływ wszystkich kart
// Podpinek. Kopiuje ludzkie polecenie PL (nigdy surowy JSON), zapisuje
// pending command i przełącza na czat agenta, gdzie czeka karta
// Gate 0 „Czy zatwierdzasz podpinkę X?” Zatwierdzam/Odrzucam.
import { api } from "./api";

export const PENDING_CONNECT_KEY = "osa-pending-connect-command-v35";

export type PendingConnect = {
  gateId: string;
  cardId: string;
  cardName: string;
  command: string;
  question: string;
  expiresAt: string;
  createdAt: string;
};

export function readPendingConnect(): PendingConnect | null {
  try {
    const raw = localStorage.getItem(PENDING_CONNECT_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as PendingConnect;
    if (!p.gateId || !p.command || Date.parse(p.expiresAt) <= Date.now()) {
      localStorage.removeItem(PENDING_CONNECT_KEY);
      return null;
    }
    return p;
  } catch {
    return null;
  }
}

export function clearPendingConnect(): void {
  try {
    localStorage.removeItem(PENDING_CONNECT_KEY);
  } catch {
    /* pending i tak wygaśnie po stronie backendu */
  }
}

/**
 * 1) backend tworzy pending Gate 0 i ludzkie polecenie,
 * 2) polecenie ląduje w schowku (tekst PL, zero JSON),
 * 3) pending command w localStorage + przejście do czatu agenta.
 */
export async function startAgentCommand(
  cardId: string,
  onOpenChat?: () => void,
): Promise<PendingConnect> {
  const r = await api.connectGateAgentCommand({ id: cardId as never });
  const pending: PendingConnect = {
    gateId: r.gateId,
    cardId: r.cardId,
    cardName: r.cardName,
    command: r.command,
    question: r.question,
    expiresAt: r.expiresAt,
    createdAt: new Date().toISOString(),
  };
  try {
    await navigator.clipboard?.writeText(r.command);
  } catch {
    /* schowek niedostępny — polecenie i tak jest wpisane w czacie */
  }
  try {
    localStorage.setItem(PENDING_CONNECT_KEY, JSON.stringify(pending));
  } catch {
    /* czat odtworzy pending gate z backendu (connectGateState) */
  }
  onOpenChat?.();
  return pending;
}
