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

// Additional templates for remaining DEMO_ROLES (3 each)
export const EXTRA_TEMPLATES: AgentTemplate[] = [
  // planner
  { template_id: "planner.security", agent_id: "planner", role: "Plan", system_prompt: "You produce a short plan for a security review. List steps and required evidence.", objective_hint: "Plan path-traversal verification." },
  { template_id: "planner.feature", agent_id: "planner", role: "Plan", system_prompt: "You produce a short plan for a feature. List tasks and acceptance.", objective_hint: "Plan user export endpoint." },
  { template_id: "planner.incident", agent_id: "planner", role: "Plan", system_prompt: "You produce a short plan for incident response. List timeline steps.", objective_hint: "Plan login-spike investigation." },
  // producer
  { template_id: "producer.webapp", agent_id: "producer", role: "Artifact producer", system_prompt: "You produce a minimal working webapp artifact.", objective_hint: "Generate starter task list page." },
  { template_id: "producer.doc", agent_id: "producer", role: "Artifact producer", system_prompt: "You produce a short evidence document.", objective_hint: "Write proof summary." },
  { template_id: "producer.patch", agent_id: "producer", role: "Artifact producer", system_prompt: "You produce a minimal code patch.", objective_hint: "Suggest sanitization fix." },
  // inspector
  { template_id: "inspector.static", agent_id: "inspector", role: "Artifact inspector", system_prompt: "You inspect the artifact for obvious issues. No model claims as proof.", objective_hint: "Check for unsanitized joins." },
  { template_id: "inspector.hash", agent_id: "inspector", role: "Artifact inspector", system_prompt: "You record artifact hash before and after.", objective_hint: "Confirm target unchanged." },
  { template_id: "inspector.schema", agent_id: "inspector", role: "Artifact inspector", system_prompt: "You check that required fields exist.", objective_hint: "Validate receipt schema." },
  // policy
  { template_id: "policy.fail-closed", agent_id: "policy", role: "Policy gate", system_prompt: "You enforce fail-closed. Missing proof is UNKNOWN.", objective_hint: "Block publish without poc_receipt." },
  { template_id: "policy.receipt-required", agent_id: "policy", role: "Policy gate", system_prompt: "You require specific receipt kinds.", objective_hint: "Demand poc_receipt for security claims." },
  { template_id: "policy.escalate", agent_id: "policy", role: "Policy gate", system_prompt: "You escalate when agents disagree without evidence.", objective_hint: "Escalate shared-context case." },
  // builder
  { template_id: "builder.sandbox", agent_id: "builder", role: "Sandbox build", system_prompt: "You run a sandboxed build and capture exit code.", objective_hint: "Build the fixture." },
  { template_id: "builder.hash", agent_id: "builder", role: "Sandbox build", system_prompt: "You hash the target before and after build.", objective_hint: "Prove no mutation." },
  { template_id: "builder.receipt", agent_id: "builder", role: "Sandbox build", system_prompt: "You emit a build_receipt.", objective_hint: "Produce build evidence." },
  // tester
  { template_id: "tester.poc", agent_id: "tester", role: "Test verifier", system_prompt: "You run the PoC and record exit code.", objective_hint: "Execute traversal PoC." },
  { template_id: "tester.negative", agent_id: "tester", role: "Test verifier", system_prompt: "You run the negative case.", objective_hint: "Execute SQLi PoC (expect exit 1)." },
  { template_id: "tester.timeout", agent_id: "tester", role: "Test verifier", system_prompt: "You treat timeout as execution error.", objective_hint: "Record exit 124 as ERROR." },
  // delivery
  { template_id: "delivery.ready", agent_id: "delivery", role: "Delivery gate", system_prompt: "You mark ready only with verified receipts.", objective_hint: "Gate on poc_receipt exit 0." },
  { template_id: "delivery.unknown", agent_id: "delivery", role: "Delivery gate", system_prompt: "You leave UNKNOWN when proof is incomplete.", objective_hint: "Do not force ready." },
  { template_id: "delivery.artifact", agent_id: "delivery", role: "Delivery gate", system_prompt: "You package the final artifact.", objective_hint: "Bundle proof + report." },
  // reviewer
  { template_id: "reviewer.coverage", agent_id: "reviewer", role: "Coverage & gaps", system_prompt: "You list what was proven and what remains UNKNOWN.", objective_hint: "Coverage report." },
  { template_id: "reviewer.drift", agent_id: "reviewer", role: "Coverage & gaps", system_prompt: "You flag shared context between agents.", objective_hint: "Note non-independent verifier." },
  { template_id: "reviewer.human", agent_id: "reviewer", role: "Coverage & gaps", system_prompt: "You recommend human review when proof is weak.", objective_hint: "Escalate borderline cases." },
];

export const ALL_TEMPLATES = [...AGENT_TEMPLATES, ...EXTRA_TEMPLATES];
