import { useMemo, useState } from "react";
import {
  Background,
  Controls,
  Handle,
  Position,
  ReactFlow,
  type Connection,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useBuild, validateLinear } from "../build";
import { CrewPortrait, resolvePortrait } from "../brand/crew";
import { useOsa } from "../ctx";
import type { Mission, Run, TeamGraph } from "../data/types";
import { evaluateDecision, type DecisionLane, type DecisionState } from "./decision-engine";
import "./workflow.css";

const uid = () => crypto.randomUUID();

const STATE_LABEL: Record<DecisionState, string> = {
  UNKNOWN: "UNKNOWN",
  BLOCKED: "BLOCKED",
  GO: "GO",
  NO_GO: "NO-GO",
};

type AgentData = { role: string; agent_id: string; step: string; portrait: string; state: DecisionState };
type StageData = { kind: "claim" | "evidence" | "gate"; title: string; detail: string; state: DecisionState };
type DecisionData = { state: DecisionState; reason: string };

function AgentNode({ data, selected }: NodeProps<Node<AgentData>>) {
  return (
    <div className={`wf-node wf-agent ${selected ? "selected" : ""} state-${data.state}`}>
      <Handle type="target" position={Position.Left} />
      <CrewPortrait id={data.portrait} size={42} />
      <div>
        <span className="wf-kicker">{data.step}</span>
        <strong>{data.role}</strong>
        <small>{data.agent_id}</small>
      </div>
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

function StageNode({ data, selected }: NodeProps<Node<StageData>>) {
  return (
    <div className={`wf-node wf-stage ${selected ? "selected" : ""} state-${data.state}`}>
      <Handle type="target" position={Position.Top} />
      <span className="wf-kicker">{data.kind}</span>
      <strong>{data.title}</strong>
      <small>{STATE_LABEL[data.state]}</small>
      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}

function DecisionNode({ data, selected }: NodeProps<Node<DecisionData>>) {
  return (
    <div className={`wf-node wf-decision ${selected ? "selected" : ""} state-${data.state}`}>
      <Handle type="target" position={Position.Left} />
      <span className="wf-kicker">decyzja</span>
      <strong>{STATE_LABEL[data.state]}</strong>
      <small>{data.reason}</small>
    </div>
  );
}

const nodeTypes = { agent: AgentNode, stage: StageNode, decision: DecisionNode };

function buildFlow(team: TeamGraph, lanes: DecisionLane[], order: string[], decision: DecisionState, reason: string): { nodes: Node[]; edges: Edge[] } {
  const nodes: Node[] = [];
  const edges: Edge[] = [];
  const col = 268;

  order.forEach((agentId, index) => {
    const agent = team.agents.find((item) => item.agent_id === agentId);
    const lane = lanes.find((item) => item.agent_id === agentId);
    if (!agent || !lane) return;
    const x = index * col;
    nodes.push({
      id: `agent:${agentId}`,
      type: "agent",
      position: { x, y: 16 },
      data: {
        role: agent.role,
        agent_id: agent.agent_id,
        step: String(index + 1).padStart(2, "0"),
        portrait: resolvePortrait(agent),
        state: lane.gate.state,
      },
    });
    const stages: { id: string; kind: StageData["kind"]; title: string; detail: string; state: DecisionState }[] = [
      { id: `claim:${agentId}`, kind: "claim", title: lane.claim.reported ? "Claim zgłoszony" : "Brak claimu", detail: lane.claim.reason, state: lane.claim.state },
      { id: `evidence:${agentId}`, kind: "evidence", title: "Evidence", detail: lane.evidence.reason, state: lane.evidence.state },
      { id: `gate:${agentId}`, kind: "gate", title: "Bramka", detail: lane.gate.reason, state: lane.gate.state },
    ];
    stages.forEach((stage, stageIndex) => {
      nodes.push({
        id: stage.id,
        type: "stage",
        position: { x: x + 18, y: 128 + stageIndex * 92 },
        data: { kind: stage.kind, title: stage.title, detail: stage.detail, state: stage.state },
        draggable: false,
      });
    });
    edges.push({ id: `a-c:${agentId}`, source: `agent:${agentId}`, target: `claim:${agentId}`, className: "wf-derived" });
    edges.push({ id: `c-e:${agentId}`, source: `claim:${agentId}`, target: `evidence:${agentId}`, className: "wf-derived" });
    edges.push({ id: `e-g:${agentId}`, source: `evidence:${agentId}`, target: `gate:${agentId}`, className: "wf-derived" });
  });

  for (const edge of team.edges) {
    edges.push({
      id: edge.edge_id,
      source: `agent:${edge.from_agent_id}`,
      target: `agent:${edge.to_agent_id}`,
      label: "handoff",
      animated: true,
    });
  }

  const lastGate = order.filter((agentId) => lanes.find((lane) => lane.agent_id === agentId)?.reachable).at(-1);
  nodes.push({
    id: "decision",
    type: "decision",
    position: { x: Math.max(order.length, 1) * col, y: 196 },
    data: { state: decision, reason },
    draggable: false,
  });
  if (lastGate) edges.push({ id: "to-decision", source: `gate:${lastGate}`, target: "decision", className: "wf-derived" });
  return { nodes, edges };
}

function runsFor(runs: Run[], mission: Mission | null): Run[] {
  if (!mission) return [];
  return runs.filter((run) => run.proof.mission_id === mission.mission_id);
}

export default function WorkflowStudio() {
  const { workspace: w, update } = useBuild();
  const { data, go } = useOsa();
  const missions = data.missions.filter((mission) => mission.team_id === w.team.team_id);
  const [missionChoice, setMissionChoice] = useState<string | null>(null);
  const mission = missionChoice === "" ? null : missions.find((item) => item.mission_id === missionChoice) ?? missions[0] ?? null;
  const matchingRuns = runsFor(data.runs, mission);
  const [runChoice, setRunChoice] = useState<string | null>(null);
  const run = runChoice === "" ? null : matchingRuns.find((item) => item.run_id === runChoice) ?? matchingRuns[0] ?? null;
  const [selected, setSelected] = useState(w.team.agents[0]?.agent_id ?? "");
  const [from, setFrom] = useState(w.team.agents[0]?.agent_id ?? "");
  const [to, setTo] = useState(w.team.agents[1]?.agent_id ?? "");
  const [note, setNote] = useState("");

  const result = useMemo(() => evaluateDecision(w.team, mission, run), [w.team, mission, run]);
  const flow = useMemo(() => buildFlow(w.team, result.lanes, result.order, result.decision, result.reason), [w.team, result]);
  const options = w.team.agents.map((agent) => ({ value: agent.agent_id, label: `${agent.role} · ${agent.agent_id}` }));
  const lane = result.lanes.find((item) => item.agent_id === selected);
  const agent = w.team.agents.find((item) => item.agent_id === selected);
  const errors = validateLinear(w.team);

  const applyTeam = (team: TeamGraph, message: string) => {
    const nextErrors = validateLinear(team);
    if (nextErrors.length) {
      setNote(nextErrors.join(" "));
      return;
    }
    update({ ...w, team });
    setNote(message);
  };

  const connectAgents = (source: string, target: string) => {
    if (!source || !target || source === target) {
      setNote("Handoff wymaga dwóch różnych agentów.");
      return;
    }
    const edges = w.team.edges.filter((edge) => edge.from_agent_id !== source);
    applyTeam(
      { ...w.team, edges: [...edges, { edge_id: `edge_${uid()}`, from_agent_id: source, to_agent_id: target, kind: "handoff" }] },
      "Handoff zapisany w Team Graph. Poprzednie wyjście z tego agenta zostało zastąpione, bo runtime przyjmuje jedno wyjście.",
    );
  };

  const onConnect = (connection: Connection) => {
    const source = connection.source?.startsWith("agent:") ? connection.source.slice(6) : "";
    const target = connection.target?.startsWith("agent:") ? connection.target.slice(6) : "";
    if (!source || !target) {
      setNote("Łączyć można tylko węzły agentów. Claim, evidence i bramka są projekcją decyzji.");
      return;
    }
    connectAgents(source, target);
  };

  const addStep = () => {
    const id = `agent_${uid().slice(0, 8)}`;
    const last = result.order.filter((agentId) => w.team.agents.some((item) => item.agent_id === agentId)).at(-1);
    const agents = [...w.team.agents, { agent_id: id, role: "Nowy krok", executor_ref: "dev.builder.v1", tool_capabilities: [] }];
    const edges = last
      ? [...w.team.edges.filter((edge) => edge.from_agent_id !== last), { edge_id: `edge_${uid()}`, from_agent_id: last, to_agent_id: id, kind: "handoff" as const }]
      : w.team.edges;
    applyTeam({ ...w.team, agents, edges }, "Krok dodany na końcu liniowego przepływu.");
    setSelected(id);
  };

  const removeSelected = () => {
    if (!agent || w.team.agents.length < 2) return;
    const incoming = w.team.edges.find((edge) => edge.to_agent_id === agent.agent_id);
    const outgoing = w.team.edges.find((edge) => edge.from_agent_id === agent.agent_id);
    let edges = w.team.edges.filter((edge) => edge.from_agent_id !== agent.agent_id && edge.to_agent_id !== agent.agent_id);
    if (incoming && outgoing) {
      edges = [...edges, { edge_id: `edge_${uid()}`, from_agent_id: incoming.from_agent_id, to_agent_id: outgoing.to_agent_id, kind: "handoff" }];
    }
    applyTeam({ ...w.team, agents: w.team.agents.filter((item) => item.agent_id !== agent.agent_id), edges }, "Krok usunięty. Sąsiednie handoffy zostały spięte.");
    setSelected(w.team.agents.find((item) => item.agent_id !== agent.agent_id)?.agent_id ?? "");
  };

  return (
    <>
      <div className="build-toolbar">
        <label className="build-field">
          <span>Zespół</span>
          <input value={w.team.team_id} onChange={(event) => update({ ...w, team: { ...w.team, team_id: event.target.value } })} />
        </label>
        <label className="build-field">
          <span>Wersja</span>
          <input value={w.team.version} onChange={(event) => update({ ...w, team: { ...w.team, version: event.target.value } })} />
        </label>
        <label className="build-field">
          <span>Misja do oceny</span>
          <select
            value={mission?.mission_id ?? ""}
            onChange={(event) => {
              setMissionChoice(event.target.value);
              setRunChoice(null);
            }}
          >
            <option value="">Bez misji · decyzja UNKNOWN</option>
            {missions.map((item) => (
              <option key={item.mission_id} value={item.mission_id}>
                {item.mission_id} · {item.objective}
              </option>
            ))}
          </select>
        </label>
        <label className="build-field">
          <span>Uruchomienie</span>
          <select value={run?.run_id ?? ""} onChange={(event) => setRunChoice(event.target.value)}>
            <option value="">Bez runu · decyzja UNKNOWN</option>
            {matchingRuns.map((item) => (
              <option key={item.run_id} value={item.run_id}>
                {item.run_id} · receipt {item.proof.verdict}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className={`wf-decision-bar state-${result.decision}`} role="status">
        <div>
          <span className="label">SILNIK DECYZJI</span>
          <strong>{STATE_LABEL[result.decision]}</strong>
        </div>
        <p>{result.reason}</p>
      </div>

      <div className="wf-layout">
        <section className="wf-canvas" aria-label="Wizualny graf przepływu i decyzji">
          <ReactFlow
            nodes={flow.nodes}
            edges={flow.edges}
            nodeTypes={nodeTypes}
            fitView
            fitViewOptions={{ padding: 0.18 }}
            minZoom={0.35}
            nodesConnectable
            onConnect={onConnect}
            onNodeClick={(_, node) => {
              if (node.id.startsWith("agent:")) setSelected(node.id.slice(6));
              else if (node.id.includes(":")) setSelected(node.id.split(":")[1] ?? selected);
            }}
            onEdgesDelete={(deleted) => {
              const ids = new Set(deleted.map((edge) => edge.id));
              const handoffs = w.team.edges.filter((edge) => ids.has(edge.edge_id));
              if (!handoffs.length) return;
              update({ ...w, team: { ...w.team, edges: w.team.edges.filter((edge) => !ids.has(edge.edge_id)) } });
              setNote("Handoff usunięty z Team Graph.");
            }}
            proOptions={{ hideAttribution: true }}
          >
            <Background gap={22} color="rgb(72 92 117 / 0.35)" />
            <Controls showInteractive={false} />
          </ReactFlow>
        </section>

        <section className="build-inspector">
          <h3>Budowa przepływu</h3>
          <p className="build-note">Team Graph zostaje źródłem prawdy. Przeciągnij połączenie między agentami albo użyj pól poniżej. Węzły claim, evidence i bramka są liczone, nie edytowane.</p>
          <div className="build-toolbar">
            <button className="build-button primary" onClick={addStep}>+ Krok</button>
            <button className="build-button" onClick={() => setNote(errors.length ? errors.join(" ") : "Graf spełnia kontrakt liniowego przepływu.")}>Sprawdź graf</button>
            <button className="build-button" disabled={!!errors.length} onClick={() => go("build:studio")}>Otwórz w Studio</button>
          </div>
          <label className="build-field">
            <span>Od agenta</span>
            <select value={from} onChange={(event) => setFrom(event.target.value)}>
              {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          <label className="build-field">
            <span>Do agenta</span>
            <select value={to} onChange={(event) => setTo(event.target.value)}>
              {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          <button className="build-button primary" onClick={() => connectAgents(from, to)} disabled={!from || !to || from === to}>Połącz handoff</button>
          {note ? <p role="status" className="build-feedback">{note}</p> : null}

          <div className="wf-steps">
            {result.order.map((agentId, index) => {
              const item = result.lanes.find((laneItem) => laneItem.agent_id === agentId);
              const role = w.team.agents.find((entry) => entry.agent_id === agentId)?.role ?? agentId;
              return (
                <button key={agentId} className={`build-row ${selected === agentId ? "selected" : ""}`} onClick={() => setSelected(agentId)}>
                  <span className="build-tag">{String(index + 1).padStart(2, "0")}</span>
                  <span>
                    <strong>{role}</strong>
                    <small>{item?.gate.reason ?? agentId}</small>
                  </span>
                  <span className="build-tag">{item ? STATE_LABEL[item.gate.state] : "UNKNOWN"}</span>
                </button>
              );
            })}
          </div>

          {agent && lane ? (
            <>
              <h3>{agent.role}</h3>
              <p className="build-note">{agent.agent_id} · {agent.executor_ref}</p>
              <dl className="wf-facts">
                <div><dt>Claim</dt><dd>{lane.claim.reason}</dd></div>
                <div><dt>Evidence</dt><dd>{lane.evidence.reason}</dd></div>
                <div><dt>Bramka</dt><dd>{lane.gate.reason}</dd></div>
              </dl>
              <button className="build-button" onClick={removeSelected} disabled={w.team.agents.length < 2}>Usuń krok</button>
              <button
                className="build-button"
                onClick={() => {
                  update({ ...w, team: { ...w.team, edges: w.team.edges.filter((edge) => edge.from_agent_id !== agent.agent_id) } });
                  setNote("Wyjście tego agenta odłączone.");
                }}
              >
                Odłącz handoff
              </button>
            </>
          ) : (
            <p>Wybierz krok na grafie albo na liście.</p>
          )}
          {!missions.length ? <p className="build-note">API nie zwróciło misji. Graf można budować, ale decyzja zostaje UNKNOWN, dopóki nie ma kryteriów, evidence i receiptu.</p> : null}
          <p className="build-note">Runtime nadal przyjmuje jeden liniowy łańcuch. GO pojawia się dopiero wtedy, gdy evidence spełnia kryteria i receipt jest VERIFIED.</p>
        </section>
      </div>
    </>
  );
}
