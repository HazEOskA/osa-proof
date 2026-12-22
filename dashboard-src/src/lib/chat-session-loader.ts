// Chat session loader: wires previously unused demo-team templates and sample missions
// into native fleet-chat history. Templates are optional user choices, never forced.
import { AGENT_TEMPLATES, type AgentTemplate } from "../../../packages/demo-team/src/templates/agent-templates";
import { SAMPLE_MISSIONS, type SampleMission } from "../../../packages/demo-team/src/templates/sample-missions";

export { AGENT_TEMPLATES, SAMPLE_MISSIONS };
export type { AgentTemplate, SampleMission };

export const FLEET_CHAT_SEED_FLAG = "osa.native-chat.seeded.v1";
export const SEEDED_MISSION_COUNT = 3;
/** Live chat registry accepts only UUID conversation IDs. */
export const LIVE_CONVERSATION_ID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

type FlagReader = { getItem(key: string): string | null };
type FlagWriter = { setItem(key: string, value: string): void };

function fnv(input: string, seed: number): number {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Stable UUID-shaped id so seeded history can be sent on the live chat path. */
export function conversationIdForSeed(key: string): string {
  const hex = [0x811c9dc5, 0x9e3779b9, 0x85ebca6b, 0xc2b2ae35]
    .map((seed, index) => fnv(key + ":" + index, seed).toString(16).padStart(8, "0"))
    .join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export function repairLiveConversationId(id: string): string {
  return LIVE_CONVERSATION_ID.test(id) ? id : conversationIdForSeed("legacy:" + id);
}

export function repairLiveConversationIds<T extends { id: string }>(sessions: T[]): T[] {
  return sessions.map((session) => {
    const id = repairLiveConversationId(session.id);
    return id === session.id ? session : { ...session, id };
  });
}

export type SeedAgentId = "jeverson" | "leader" | "coding" | "builder" | "commerce" | "hermes" | "security" | "research" | "runtime";
export type SeedModelId = "auto" | "nvidia" | "openrouter";
export type SeedMsg = {
  id: string;
  role: "user" | "assistant";
  text: string;
  at: string;
  status: "USER" | "VERIFIED" | "BLOCKED" | "MODEL";
};
export type SeedSession = {
  id: string;
  title: string;
  agent: SeedAgentId;
  model: SeedModelId;
  updated: string;
  messages: SeedMsg[];
};

const stamp = () => new Date().toISOString();

export function seedFleetChatSessions(now = stamp()): SeedSession[] {
  return SAMPLE_MISSIONS.slice(0, SEEDED_MISSION_COUNT).map((mission) => ({
    id: conversationIdForSeed("sample-mission:" + mission.mission_id),
    title: mission.title,
    agent: "research",
    model: "auto",
    updated: now,
    messages: [
      {
        id: "seed-" + mission.mission_id + "-objective",
        role: "user",
        text: mission.objective,
        at: now,
        status: "USER",
      },
      {
        id: "seed-" + mission.mission_id + "-note",
        role: "assistant",
        text: "PRZYKŁADOWA MISJA · " + mission.title + "\n" + mission.notes +
          "\nOczekiwany werdykt: " + mission.expected_verdict +
          "\nPrzepływ: " + mission.flow.join(" → ") +
          "\nTo wpis historii demonstracyjnej z SAMPLE_MISSIONS, nie wykonanie modelu i nie dowód.",
        at: now,
        status: "BLOCKED",
      },
    ],
  }));
}

export function mergeSeededHistory<T extends { id: string }>(sessions: T[], seeds: T[]): T[] {
  const ids = new Set(sessions.map((session) => session.id));
  const missing = seeds.filter((seed) => !ids.has(seed.id));
  // Keep the current conversation first; seeded missions appear in history beside it.
  // Never drop an existing conversation to make room for a demo seed.
  const room = Math.max(0, 50 - sessions.length);
  return [...sessions, ...missing.slice(0, room)];
}

export function shouldSeedFleetChatHistory(storage: FlagReader | null | undefined): boolean {
  try {
    return storage?.getItem(FLEET_CHAT_SEED_FLAG) !== "1";
  } catch {
    return true;
  }
}

export function markFleetChatHistorySeeded(storage: FlagWriter | null | undefined): void {
  try {
    storage?.setItem(FLEET_CHAT_SEED_FLAG, "1");
  } catch {
    // History still renders even if the seed flag cannot persist.
  }
}

export function templatesForChat(): AgentTemplate[] {
  return AGENT_TEMPLATES;
}
