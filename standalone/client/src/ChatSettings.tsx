// Settings → Chat (układ ze screenshota Osy 19.12.2026): Chat Style
// Standard/Bubbles, Keyboard, Header, Replies, In New Chats (tool calls /
// thinking / fold / link previews / memory updates), Links, Activity,
// Collapsed Voice Button, Dictation. Nazwy Hermes zamienione na OSA /
// nazwę aktywnego agenta. Każde ustawienie zapisuje się server-side jak
// Look & Feel i działa w czacie; ograniczenia opisane wprost przy sekcji.
import type { ReactNode } from "react";
import {
  Activity,
  ArrowLeft,
  Brain,
  Check,
  Eye,
  Link2,
  List,
  ListCollapse,
  Mic,
  SquareUser,
  Wrench,
} from "lucide-react";
import { SettingsCard, SettingsToggle, type Settings, type SettingsPatch } from "./LookFeel";

function SectionLabel({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  return (
    <p className="flex items-center gap-2 pb-3 text-[15px] font-extrabold" style={{ color: "var(--dim)" }}>
      {icon}
      {children}
    </p>
  );
}

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { id: T; name: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div
      className="flex rounded-full p-1"
      style={{ background: "var(--surface-2)" }}
      role="radiogroup"
      aria-label={label}
    >
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          aria-label={`${label}: ${o.name}`}
          onClick={() => onChange(o.id)}
          className="flex-1 rounded-full py-2.5 font-extrabold transition-colors"
          style={
            value === o.id
              ? { background: "var(--border)", color: "var(--text)" }
              : { color: "var(--dim)" }
          }
        >
          {o.name}
        </button>
      ))}
    </div>
  );
}

/** Podgląd stylu jak na screenie: Standard = agent plain + user w dymku,
 * Bubbles = agent w dymkach. */
function StylePreview({ style, selected, onSelect }: { style: "standard" | "bubbles"; selected: boolean; onSelect: () => void }) {
  const name = style === "standard" ? "Standard" : "Bubbles";
  const pill = "inline-block rounded-full bg-[#3a3a3c] px-3 py-1.5 text-[13px] font-bold text-white";
  const plain = "text-[13px] font-bold text-white";
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      aria-label={`Chat Style: ${name}`}
      onClick={onSelect}
      className="flex min-h-[188px] flex-col rounded-[22px] bg-black p-4 text-left"
      style={{
        border: selected ? "2.5px solid var(--accent)" : "1px solid var(--border)",
      }}
    >
      <span className="flex flex-1 flex-col gap-2.5">
        {style === "standard" ? (
          <>
            <span className={plain}>Your day is all planned.</span>
            <span className="self-center"><span className={pill}>Sounds good!</span></span>
            <span className={plain}>I&rsquo;ll take care of it.</span>
          </>
        ) : (
          <>
            <span><span className={pill}>Your day is all planned.</span></span>
            <span className={`${plain} self-end pr-1`}>Sounds good!</span>
            <span><span className={pill}>I&rsquo;ll take care of it.</span></span>
          </>
        )}
      </span>
      <span className="flex items-center justify-between pt-3 text-[16px] font-extrabold text-white">
        {name}
        {selected ? (
          <span
            className="flex h-6 w-6 items-center justify-center rounded-full text-white"
            style={{ background: "var(--accent)" }}
          >
            <Check size={15} strokeWidth={3.5} />
          </span>
        ) : (
          <span className="h-6 w-6 rounded-full border-2 border-white/40" aria-hidden />
        )}
      </span>
    </button>
  );
}

export function ChatSettingsScreen({
  settings,
  onBack,
  onChange,
}: {
  settings: Settings;
  onBack: () => void;
  onChange: (patch: SettingsPatch) => void;
}) {
  const s = settings;
  const agent = s.agentName;
  return (
    <div className="pb-10">
      <div className="flex items-center gap-4 pt-2 pb-4">
        <button
          type="button"
          aria-label="Wróć do ustawień"
          onClick={onBack}
          className="flex h-12 w-12 items-center justify-center rounded-full"
          style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
        >
          <ArrowLeft size={22} />
        </button>
        <h1 className="text-2xl font-extrabold">Chat</h1>
      </div>

      <SettingsCard>
        <SectionLabel>Chat Style</SectionLabel>
        <div className="grid grid-cols-2 gap-3" role="radiogroup" aria-label="Chat Style">
          <StylePreview
            style="standard"
            selected={s.chatStyle === "standard"}
            onSelect={() => onChange({ chatStyle: "standard" })}
          />
          <StylePreview
            style="bubbles"
            selected={s.chatStyle === "bubbles"}
            onSelect={() => onChange({ chatStyle: "bubbles" })}
          />
        </div>
        <p className="pt-3 text-sm font-semibold" style={{ color: "var(--dim)" }}>
          Choose how messages appear in all your conversations.
        </p>
      </SettingsCard>

      <div className="pt-4">
        <SettingsCard>
          <SectionLabel>Tryb czatu</SectionLabel>
          <Segmented
            label="Tryb czatu"
            value={s.chatMode}
            options={[
              { id: "standard", name: "Standard" },
              { id: "compact", name: "Compact" },
            ]}
            onChange={(v) => onChange({ chatMode: v })}
          />
          <p className="pt-3 text-sm font-semibold" style={{ color: "var(--dim)" }}>
            Przeniesione z Ustawień globalnych (v51) — tryb czatu mieszka tylko tutaj.
          </p>
        </SettingsCard>
      </div>

      <div className="pt-4">
        <SettingsCard>
          <SectionLabel>Keyboard</SectionLabel>
          <SettingsToggle
            label="Dismiss keyboard after sending"
            sub="Off keeps the keyboard ready for your next message."
            value={s.chatDismissKeyboard}
            onChange={(v) => onChange({ chatDismissKeyboard: v })}
          />
        </SettingsCard>
      </div>

      <div className="pt-4">
        <SettingsCard>
          <SectionLabel icon={<SquareUser size={19} />}>Header</SectionLabel>
          <SettingsToggle
            label="Workspace location"
            sub={`Shows the workspace each chat works in under the agent's name. Off shows the chat's project, when it has one.`}
            value={s.chatWorkspaceLocation}
            onChange={(v) => onChange({ chatWorkspaceLocation: v })}
          />
        </SettingsCard>
      </div>

      <div className="pt-4">
        <SettingsCard>
          <SectionLabel icon={<List size={19} />}>Replies</SectionLabel>
          <SettingsToggle
            label="Stream replies"
            sub={`Shows each reply as ${agent} writes it. Off shows the whole reply once it's finished. Odpowiedź generuje serwer — stream pokazuje ją stopniowo po odebraniu.`}
            value={s.chatStreamReplies}
            onChange={(v) => onChange({ chatStreamReplies: v })}
          />
        </SettingsCard>
      </div>

      <div className="pt-4">
        <SettingsCard>
          <SectionLabel icon={<Eye size={19} />}>In New Chats</SectionLabel>
          <div className="space-y-5">
            <SettingsToggle
              icon={<Wrench size={19} />}
              label="Tool calls"
              sub={`Shows the tools ${agent} uses between messages.`}
              value={s.chatShowToolCalls}
              onChange={(v) => onChange({ chatShowToolCalls: v })}
            />
            <SettingsToggle
              icon={<Brain size={19} />}
              label="Thinking"
              sub="Shows the model's reasoning before it answers, when the model provides it."
              value={s.chatShowThinking}
              onChange={(v) => onChange({ chatShowThinking: v })}
            />
            <SettingsToggle
              icon={<ListCollapse size={19} />}
              label="Fold finished turns"
              sub={`Collapses tool calls and thinking into one row once ${agent} has answered.`}
              value={s.chatFoldFinishedTurns}
              onChange={(v) => onChange({ chatFoldFinishedTurns: v })}
            />
            <SettingsToggle
              icon={<Link2 size={19} />}
              label="Link previews"
              sub="Shows a preview card for each web page a reply links to. Previews are loaded by this phone."
              value={s.chatLinkPreviews}
              onChange={(v) => onChange({ chatLinkPreviews: v })}
            />
            <SettingsToggle
              icon={<Brain size={19} />}
              label="Memory updates"
              sub={`Shows a note when ${agent} updates its memory or skills after a turn. Tu: zapis wątku i kontekstu server-side po każdej odpowiedzi.`}
              value={s.chatMemoryUpdates}
              onChange={(v) => onChange({ chatMemoryUpdates: v })}
            />
          </div>
          <p className="pt-4 text-sm leading-snug font-semibold" style={{ color: "var(--dim)" }}>
            Each chat can change these in its own settings. Chats you already changed keep their
            choice.
          </p>
        </SettingsCard>
      </div>

      <div className="pt-4">
        <SettingsCard>
          <SectionLabel icon={<Link2 size={19} />}>Links</SectionLabel>
          <SettingsToggle
            label={`Open links in ${agent} Agent`}
            sub="Off opens web pages in your default browser."
            value={s.chatOpenLinksInAgent}
            onChange={(v) => onChange({ chatOpenLinksInAgent: v })}
          />
        </SettingsCard>
      </div>

      <div className="pt-4">
        <SettingsCard>
          <SectionLabel icon={<Activity size={19} />}>Activity</SectionLabel>
          <SettingsToggle
            label="Activity emoji"
            sub={`Show an emoji in the chat's header for what ${agent} is doing.`}
            value={s.chatActivityEmoji}
            onChange={(v) => onChange({ chatActivityEmoji: v })}
          />
        </SettingsCard>
      </div>

      <div className="pt-4">
        <SettingsCard>
          <SectionLabel icon={<Mic size={19} />}>Collapsed Voice Button</SectionLabel>
          <Segmented
            label="Collapsed Voice Button"
            value={s.chatCollapsedVoiceButton}
            options={[
              { id: "voice-message", name: "Voice message" },
              { id: "live-voice", name: "Live voice" },
            ]}
            onChange={(v) => onChange({ chatCollapsedVoiceButton: v })}
          />
          <p className="pt-3 text-[15px] font-bold" style={{ color: "var(--dim)" }}>
            Record a message to send
          </p>
          <p className="pt-1 text-sm leading-snug font-semibold" style={{ color: "var(--dim)" }}>
            Sets what the microphone button starts when the message field is collapsed. Live voice
            to dyktowanie na żywo w tym czacie — rozmowa głosowa z agentem nie jest podpięta.
          </p>
        </SettingsCard>
      </div>

      <div className="pt-4">
        <SettingsCard>
          <SectionLabel icon={<Mic size={19} />}>Dictation</SectionLabel>
          <Segmented
            label="Dictation"
            value={s.chatDictation}
            options={[
              { id: "on-this-phone", name: "On this phone" },
              { id: "osa", name: agent },
            ]}
            onChange={(v) => onChange({ chatDictation: v })}
          />
          <p className="pt-3 text-[15px] font-bold" style={{ color: "var(--dim)" }}>
            Words appear as you speak, recognized on this phone.
          </p>
          <p className="pt-1 text-sm leading-snug font-semibold" style={{ color: "var(--dim)" }}>
            Sets where your dictation is turned into text. In fleet chats, dictation always runs
            on this phone. Dyktowanie przez {agent} wymaga endpointu transkrypcji server-side —
            nie jest podpięte, czat powie to wprost zamiast udawać.
          </p>
        </SettingsCard>
      </div>
    </div>
  );
}
