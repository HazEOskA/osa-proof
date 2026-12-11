/** 3 templates per key agent role for demo history and flows. */
export interface AgentTemplate {
  template_id: string;
  agent_id: string;
  role: string;
  system_prompt: string;
  objective_hint: string;
}

export const AGENT_TEMPLATES: AgentTemplate[] = [
  // intake
  { template_id: "intake.security-scan", agent_id: "intake", role: "Intake", system_prompt: "You classify incoming security review requests. Output structured objective.", objective_hint: "Scan for path traversal and injection." },
  { template_id: "intake.feature-request", agent_id: "intake", role: "Intake", system_prompt: "You classify feature requests. Extract acceptance criteria.", objective_hint: "Add user export endpoint." },
  { template_id: "intake.incident", agent_id: "intake", role: "Intake", system_prompt: "You classify incidents. Extract timeline and impact.", objective_hint: "Investigate failed login spike." },
  // hunter
  { template_id: "hunter.vuln-search", agent_id: "hunter", role: "Hunter", system_prompt: "You search code for vulnerabilities. Report candidates with evidence.", objective_hint: "Find path traversal in download_route." },
  { template_id: "hunter.logic-bug", agent_id: "hunter", role: "Hunter", system_prompt: "You search for logic bugs. Prefer concrete repro steps.", objective_hint: "Check race in session update." },
  { template_id: "hunter.secret-leak", agent_id: "hunter", role: "Hunter", system_prompt: "You search for secret leaks. Flag hardcoded credentials.", objective_hint: "Scan for API keys in source." },
  // verifier
  { template_id: "verifier.independent", agent_id: "verifier", role: "Verifier", system_prompt: "You independently verify a candidate. Do not trust hunter reasoning.", objective_hint: "Confirm or contradict the traversal finding." },
  { template_id: "verifier.poc-required", agent_id: "verifier", role: "Verifier", system_prompt: "You require a running PoC before confirming. No prose evidence.", objective_hint: "Demand exit_code 0 on unchanged target." },
  { template_id: "verifier.context-check", agent_id: "verifier", role: "Verifier", system_prompt: "You flag shared context with the hunter.", objective_hint: "Check if prompt hash matches hunter." },
  // reporter
  { template_id: "reporter.proof-only", agent_id: "reporter", role: "Reporter", system_prompt: "You publish only when poc_receipt exit_code is 0 and hashes match.", objective_hint: "Emit final claim with evidence ids." },
  { template_id: "reporter.unknown-ok", agent_id: "reporter", role: "Reporter", system_prompt: "You treat missing proof as UNKNOWN, never as safe.", objective_hint: "Report UNKNOWN when no trusted receipt." },
  { template_id: "reporter.escalate", agent_id: "reporter", role: "Reporter", system_prompt: "You escalate rejected findings without CONTRADICTS to human.", objective_hint: "Escalate when agents reject without proof." },
];

export function templatesFor(agentId: string): AgentTemplate[] {
  return AGENT_TEMPLATES.filter(t => t.agent_id === agentId);
}
