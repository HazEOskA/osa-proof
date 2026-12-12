/** Deterministic escape scanner. Independent of agents.
 *  Looks for path-join sinks without code-level sanitization.
 *  Comments are ignored.
 */
export interface EscapeCandidate {
  file: string;
  line: number;
  match: string;
  has_code_sanitize: boolean;
  severity: "HIGH" | "INFO";
  kind: "path_traversal_candidate";
  independent: true;
}

const JOIN = /os\.path\.join\s*\(([^)]+)\)/g;
const SANITIZE = [
  /Path\s*\([^)]+\)\.name/,
  /os\.path\.basename\s*\(/,
  /os\.path\.realpath\s*\(/,
  /\.is_relative_to\s*\(/,
  /safe_name\s*=/,
];

function stripComments(code: string): string {
  return code.replace(/#.*/g, "");
}

export function scanFile(file: string, content: string): EscapeCandidate[] {
  const stripped = stripComments(content);
  const out: EscapeCandidate[] = [];
  let m: RegExpExecArray | null;
  const re = new RegExp(JOIN.source, "g");
  while ((m = re.exec(content)) !== null) {
    const args = m[1];
    if (!/\b(name|filename|path|user_input|param)\b/i.test(args)) continue;
    const start = Math.max(0, m.index - 200);
    const ctx = stripped.slice(start, m.index + m[0].length + 200);
    const has = SANITIZE.some(p => p.test(ctx));
    const line = content.slice(0, m.index).split("\n").length;
    out.push({
      file,
      line,
      match: m[0].trim(),
      has_code_sanitize: has,
      severity: has ? "INFO" : "HIGH",
      kind: "path_traversal_candidate",
      independent: true,
    });
  }
  return out;
}

export function scanSources(files: {name: string; content: string}[]): EscapeCandidate[] {
  return files.flatMap(f => scanFile(f.name, f.content));
}
