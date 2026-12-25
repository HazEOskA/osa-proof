import type { TeamGraph } from "../data/types";

export interface SessionIdentity { identity_id?: string; provider?: string; organization_id?: string; project_ids?: string[] }
type Scope = Pick<TeamGraph, "organization_id" | "project_id">;

/**
 * A fresh Build draft carries the bundled snapshot's organization, which a signed-in user usually cannot
 * write to. Move such a draft into the user's own scope. team_id is shared by every fresh draft and is
 * unique per API, so it gets the scope too. A draft that already left the snapshot scope is never moved.
 */
export function bindDraftScope(team: TeamGraph, bundled: Scope, identity: SessionIdentity | null | undefined): TeamGraph {
  const organization = identity?.organization_id;
  if (!identity || !organization || identity.identity_id === "idn_open_mode") return team;
  if (team.organization_id !== bundled.organization_id || team.project_id !== bundled.project_id) return team;
  const projects = identity.project_ids ?? [];
  const project = projects.includes(team.project_id) || identity.provider === "local-dev" ? team.project_id : projects[0];
  if (!project || (organization === team.organization_id && project === team.project_id)) return team;
  return { ...team, organization_id: organization, project_id: project, team_id: `${team.team_id}.${organization}.${project}` };
}
