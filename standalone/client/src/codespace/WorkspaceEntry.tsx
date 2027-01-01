// v41: CodeSpace przebudowane na Workspace Loops (główny ekran).
// Stare Mini IDE zostaje jako legacy pod przyciskiem — funkcje
// Docker Sandbox / worker / Proof Center nie znikają, zmienia się
// tylko domyślny widok na Workspace (Loops/Context/Skills).
import { useState } from "react";
import { CodeSpaceScreen as MiniIdeScreen, type CodeSpaceProps } from "./CodeSpace";
import { WorkspaceLoopsScreen } from "../workspace/WorkspaceLoops";

export function CodeSpaceScreen(props: CodeSpaceProps) {
  const [legacy, setLegacy] = useState(false);
  if (legacy) return <MiniIdeScreen {...props} />;
  return (
    <WorkspaceLoopsScreen
      onBack={props.onBack}
      notice={props.notice}
      onOpenMiniIde={() => setLegacy(true)}
    />
  );
}
