import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight, Copy, Check, Menu, Search, X, ExternalLink } from "lucide-react";
import { DOCS_META, DOCS_SECTIONS, searchDocs, type DocsSection } from "./content";
import osaLogo from "../assets/order/osa-logo.webp";
import mascotIdle from "../assets/mascot-idle.jpg";
import "./docs.css";

// OSA Framework Docs — układ 1:1 jak docs OpenClaw (sidebar z grupami,
// wyszukiwarka, strony z nagłówkami/kodem/tabelami/calloutami, prev/next,
// kotwice), branding OSA: logo + maskotka Guardiana z assetów apki,
// kolory z theme apki (--bg/--text/--dim + cyan/magenta/zielony).
// Treść offline z content.ts — zero fetchy sieciowych.

function anchorFromHash(): string | null {
  if (typeof window === "undefined") return null;
  const h = window.location.hash.replace(/^#/, "");
  const id = h.startsWith("docs/") ? h.slice(5) : h;
  return DOCS_SECTIONS.some((s) => s.id === id) ? id : null;
}

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const re = /(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    const tok = m[0];
    const key = `${keyPrefix}-${i++}`;
    if (tok.startsWith("`")) {
      parts.push(<code key={key} className="docs-inline-code">{tok.slice(1, -1)}</code>);
    } else if (tok.startsWith("**")) {
      parts.push(<strong key={key}>{tok.slice(2, -2)}</strong>);
    } else {
      const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(tok);
      if (link) {
        parts.push(
          <a key={key} href={link[2]} target="_blank" rel="noreferrer" className="docs-link">
            {renderInline(link[1], key)}
            <ExternalLink size={13} aria-hidden />
          </a>,
        );
      } else parts.push(tok);
    }
    last = m.index + tok.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = code;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };
  return (
    <div className="docs-code">
      <div className="docs-code-head">
        <span>{lang || "code"}</span>
        <button type="button" onClick={() => void copy()} aria-label="Kopiuj kod">
          {copied ? <Check size={15} /> : <Copy size={15} />}
          {copied ? "Skopiowane" : "Kopiuj"}
        </button>
      </div>
      <pre>{code}</pre>
    </div>
  );
}

/** Lekki renderer markdown-lite (bez nowych zależności npm). */
export function renderMarkdown(body: string): ReactNode[] {
  const lines = body.split("\n");
  const out: ReactNode[] = [];
  let i = 0;
  let k = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    if (line.startsWith("```")) {
      const lang = line.slice(3).trim();
      const buf: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith("```")) buf.push(lines[i++]);
      i++;
      out.push(<CodeBlock key={k++} lang={lang} code={buf.join("\n")} />);
      continue;
    }
    if (line.startsWith("|")) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].startsWith("|")) {
        const cells = lines[i].split("|").slice(1, -1).map((c) => c.trim());
        if (!cells.every((c) => /^-+$/.test(c))) rows.push(cells);
        i++;
      }
      const [head, ...rest] = rows;
      out.push(
        <div key={k++} className="docs-table-wrap">
          <table className="docs-table">
            <thead><tr>{head?.map((c, j) => <th key={j}>{renderInline(c, `th${k}-${j}`)}</th>)}</tr></thead>
            <tbody>
              {rest.map((r, ri) => (
                <tr key={ri}>{r.map((c, j) => <td key={j}>{renderInline(c, `td${k}-${ri}-${j}`)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    if (line.startsWith("> ")) {
      const buf: string[] = [];
      while (i < lines.length && lines[i].startsWith("> ")) buf.push(lines[i++].slice(2));
      out.push(<aside key={k++} className="docs-callout">{renderInline(buf.join(" "), `co${k}`)}</aside>);
      continue;
    }
    const heading = /^(#{2,4})\s+(.*)$/.exec(line);
    if (heading) {
      const slug = heading[2].toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      const Tag = heading[1].length === 2 ? "h2" : "h3";
      out.push(
        <Tag key={k++} id={slug} className="docs-heading">
          <a href={`#${slug}`} className="docs-anchor" aria-label={`Kotwica: ${heading[2]}`}>#</a>
          {renderInline(heading[2], `h${k}`)}
        </Tag>,
      );
      i++;
      continue;
    }
    if (/^[-*]\s+/.test(line) || /^\d+\.\s+/.test(line)) {
      const ordered = /^\d+\.\s+/.test(line);
      const items: string[] = [];
      while (i < lines.length && (/^[-*]\s+/.test(lines[i]) || /^\d+\.\s+/.test(lines[i]))) {
        items.push(lines[i].replace(/^([-*]|\d+\.)\s+/, ""));
        i++;
      }
      const List = ordered ? "ol" : "ul";
      out.push(
        <List key={k++} className="docs-list">
          {items.map((it, j) => <li key={j}>{renderInline(it, `li${k}-${j}`)}</li>)}
        </List>,
      );
      continue;
    }
    const buf: string[] = [line];
    i++;
    while (
      i < lines.length && lines[i].trim() &&
      !lines[i].startsWith("```") && !lines[i].startsWith("|") &&
      !lines[i].startsWith("> ") && !/^#{2,4}\s+/.test(lines[i]) &&
      !/^[-*]\s+/.test(lines[i]) && !/^\d+\.\s+/.test(lines[i])
    ) buf.push(lines[i++]);
    out.push(<p key={k++} className="docs-p">{renderInline(buf.join(" "), `p${k}`)}</p>);
  }
  return out;
}

function highlight(text: string, query: string): ReactNode[] {
  const q = query.trim();
  if (!q) return [text];
  const lower = text.toLowerCase();
  const needle = q.toLowerCase();
  const parts: ReactNode[] = [];
  let at = 0;
  let idx = lower.indexOf(needle, at);
  let n = 0;
  while (idx !== -1) {
    if (idx > at) parts.push(text.slice(at, idx));
    parts.push(<mark key={n++} className="docs-mark">{text.slice(idx, idx + q.length)}</mark>);
    at = idx + q.length;
    idx = lower.indexOf(needle, at);
  }
  if (at < text.length) parts.push(text.slice(at));
  return parts;
}

const STATUS_CLASS: Record<string, string> = {
  LIVE: "ok", REGISTERED: "ok", REFERENCE: "info", PARTIAL: "warn",
  GATED: "warn", PLANNED: "warn", "NOT REGISTERED": "warn",
  BLOCKED: "bad", "NOT VERIFIED": "bad",
};

export function DocsScreen({ onBack, initialAnchor }: { onBack?: () => void; initialAnchor?: string }) {
  const [activeId, setActiveId] = useState<string>(
    () => (initialAnchor && DOCS_SECTIONS.some((s) => s.id === initialAnchor) ? initialAnchor : anchorFromHash()) ?? DOCS_SECTIONS[0].id,
  );
  const [query, setQuery] = useState("");
  const [drawer, setDrawer] = useState(false);
  const articleRef = useRef<HTMLElement>(null);

  const active: DocsSection = DOCS_SECTIONS.find((s) => s.id === activeId) ?? DOCS_SECTIONS[0];
  const activeIndex = DOCS_SECTIONS.indexOf(active);
  const prev = DOCS_SECTIONS[activeIndex - 1];
  const next = DOCS_SECTIONS[activeIndex + 1];
  const hits = useMemo(() => searchDocs(query), [query]);
  const groups = useMemo(() => {
    const map = new Map<string, DocsSection[]>();
    for (const s of DOCS_SECTIONS) map.set(s.group, [...(map.get(s.group) ?? []), s]);
    return [...map.entries()];
  }, []);

  const go = (id: string) => {
    setActiveId(id);
    setDrawer(false);
    setQuery("");
    window.history.replaceState(null, "", `#docs/${id}`);
    articleRef.current?.scrollTo({ top: 0 });
    window.scrollTo({ top: 0 });
  };

  useEffect(() => {
    const onHash = () => {
      const id = anchorFromHash();
      if (id) setActiveId(id);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const sidebar = (
    <nav className="docs-sidebar" aria-label="Spis treści dokumentacji">
      <div className="docs-brand">
        <img src={osaLogo} alt="Logo OSA" className="docs-logo" />
        <img src={mascotIdle} alt="Maskotka Guardiana OSA — czarny kaptur, czerwone oczy" className="docs-mascot" />
        <div>
          <strong>OSA Framework Docs</strong>
          <span>OSA Proof · offline</span>
        </div>
      </div>
      <label className="docs-search">
        <Search size={18} aria-hidden />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Szukaj w dokumentacji…"
          aria-label="Szukaj w dokumentacji"
        />
        {query && (
          <button type="button" onClick={() => setQuery("")} aria-label="Wyczyść wyszukiwanie"><X size={16} /></button>
        )}
      </label>
      {query.trim() ? (
        <div className="docs-results" role="listbox" aria-label="Wyniki wyszukiwania">
          <p className="docs-results-count">
            {hits.length === 0 ? "Brak trafień." : `${hits.reduce((a, h) => a + h.count, 0)} trafień w ${hits.length} sekcjach`}
          </p>
          {hits.map((hit) => (
            <button key={hit.section.id} type="button" className="docs-result" onClick={() => go(hit.section.id)}>
              <span className="docs-result-title">{highlight(hit.section.title, query)} <em>×{hit.count}</em></span>
              <span className="docs-result-snippet">{highlight(hit.snippet, query)}</span>
            </button>
          ))}
        </div>
      ) : (
        groups.map(([group, sections]) => (
          <div key={group} className="docs-group">
            <p className="docs-group-title">{group}</p>
            {sections.map((s) => (
              <button
                key={s.id}
                type="button"
                className={`docs-nav-item${s.id === activeId ? " is-active" : ""}`}
                aria-current={s.id === activeId ? "page" : undefined}
                onClick={() => go(s.id)}
              >
                <span>{s.title}</span>
                {s.status && <span className={`docs-chip docs-chip-${STATUS_CLASS[s.status] ?? "info"}`}>{s.status}</span>}
              </button>
            ))}
          </div>
        ))
      )}
    </nav>
  );

  return (
    <div className="docs-root">
      <header className="docs-topbar">
        {onBack && (
          <button type="button" className="docs-icon-btn" onClick={onBack} aria-label="Wróć">
            <ArrowLeft size={22} />
          </button>
        )}
        <button type="button" className="docs-icon-btn docs-burger" onClick={() => setDrawer(true)} aria-label="Otwórz spis treści">
          <Menu size={22} />
        </button>
        <img src={osaLogo} alt="" className="docs-topbar-logo" />
        <div className="docs-topbar-title">
          <strong>OSA Framework Docs</strong>
          <span>{active.group} / {active.title}</span>
        </div>
      </header>

      <div className="docs-layout">
        <div className="docs-sidebar-desktop">{sidebar}</div>
        {drawer && (
          <div className="docs-drawer-wrap">
            <button type="button" className="docs-drawer-scrim" aria-label="Zamknij spis treści" onClick={() => setDrawer(false)} />
            <div className="docs-drawer">
              <button type="button" className="docs-icon-btn docs-drawer-close" onClick={() => setDrawer(false)} aria-label="Zamknij spis treści">
                <X size={22} />
              </button>
              {sidebar}
            </div>
          </div>
        )}

        <article ref={articleRef} className="docs-article" id={active.id}>
          <p className="docs-breadcrumb">{active.group} / <strong>{active.title}</strong></p>
          <h1 className="docs-title">
            {active.title}
            {active.status && <span className={`docs-chip docs-chip-${STATUS_CLASS[active.status] ?? "info"}`}>{active.status}</span>}
          </h1>
          {renderMarkdown(active.body)}

          <nav className="docs-prevnext" aria-label="Poprzednia i następna sekcja">
            {prev ? (
              <button type="button" onClick={() => go(prev.id)}>
                <ChevronLeft size={20} aria-hidden />
                <span><small>Poprzednia</small>{prev.title}</span>
              </button>
            ) : <span />}
            {next && (
              <button type="button" className="docs-next" onClick={() => go(next.id)}>
                <span><small>Następna</small>{next.title}</span>
                <ChevronRight size={20} aria-hidden />
              </button>
            )}
          </nav>

          <footer className="docs-footer">
            <p>
              Źródło: <a href={DOCS_META.source} target="_blank" rel="noreferrer" className="docs-link">{DOCS_META.source}</a>
              {" · "}Repo: <a href={DOCS_META.repoUrl} target="_blank" rel="noreferrer" className="docs-link">{DOCS_META.repo}</a>
              {" · "}Format: <code className="docs-inline-code">{DOCS_META.format}</code>
              {" · "}Wersja: {DOCS_META.version}
            </p>
            <p>{DOCS_META.warning}</p>
          </footer>
        </article>
      </div>
    </div>
  );
}
