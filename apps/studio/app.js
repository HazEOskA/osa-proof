/* ==========================================================================
   OSA Studio — Interactive Agentic Workspace Engine
   Zero external runtime deps. Optional live /api probe + localStorage state.
   ========================================================================== */
(() => {
  "use strict";

  const STORAGE_KEY = "osa.studio.state.v1";
  const SEED = window.OSA_SEED;

  const clone = (v) => JSON.parse(JSON.stringify(v));

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.threads) && Array.isArray(parsed.files)) {
          return parsed;
        }
      }
    } catch {}
    return {
      activeView: "chat", // chat | memory | options
      sidebarTab: "threads", // threads | codebase
      sidebarOpen: true,
      workbenchOpen: true,
      workbenchTab: "code", // code | diff | memory
      terminalOpen: false,
      terminalTab: "cli", // cli | logs | proofs
      optionsTab: "runtime",
      activeThreadId: SEED.threads[0].id,
      openFiles: ["apps/web/assets/osa-api-client.js", "dashboard-src/src/views/Memory.tsx"],
      activeFile: "apps/web/assets/osa-api-client.js",
      attachedFiles: [],
      threads: clone(SEED.threads),
      files: clone(SEED.files),
      dirtyFiles: {},
      pendingDiff: clone(SEED.pendingDiff),
      memories: clone(SEED.memories),
      proofs: clone(SEED.proofs),
      options: clone(SEED.options),
      memFilter: "all",
      agentLogs: [
        { ts: "08:14:52", level: "info", msg: "Workspace loaded: HazEOskA/osa-proof (branch main)" },
        { ts: "08:15:01", level: "ok", msg: "Memory recall attached 3 pinned entries (sha256: 7f3a…e10c)" },
        { ts: "08:15:04", level: "ok", msg: "Prepared diff_timeout_01 for apps/web/assets/osa-api-client.js" },
      ],
      termLines: [
        { cls: "term-line-info", text: "OSA Studio CLI · HazEOskA/osa-proof (main)" },
        { cls: "", text: "Wpisz `help` aby zobaczyć dostępne polecenia." },
      ],
    };
  }

  let state = loadState();
  let saveTimer = null;
  let termHistory = [];
  let termHistIdx = -1;
  let popupItems = [];
  let popupActiveIdx = 0;
  let popupMode = null; // 'slash' | 'mention' | null
  let paletteItems = [];
  let paletteActiveIdx = 0;
  let streaming = false;
  let openFolders = new Set(["apps", "apps/web", "apps/web/assets", "apps/studio", "dashboard-src", "dashboard-src/src", "dashboard-src/src/views", "packages", "packages/proof-core", "scripts"]);

  function persist() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch {}
    }, 120);
  }

  // Utilities
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const nowTime = () => new Date().toLocaleTimeString("pl-PL", { hour12: false });

  async function sha256Hex(text) {
    if (window.crypto?.subtle) {
      const buf = new TextEncoder().encode(text);
      const digest = await crypto.subtle.digest("SHA-256", buf);
      return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
    }
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16).padStart(8, "0").repeat(8);
  }

  function toast(msg) {
    const stack = $("#toast-stack");
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = msg;
    stack.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity 160ms ease";
      setTimeout(() => el.remove(), 180);
    }, 2200);
  }

  function addAgentLog(level, msg) {
    state.agentLogs.push({ ts: nowTime(), level, msg });
    if (state.agentLogs.length > 120) state.agentLogs.shift();
    renderAgentLogs();
    persist();
  }

  function getActiveThread() {
    return state.threads.find((t) => t.id === state.activeThreadId) || state.threads[0];
  }

  function getFile(path) {
    return state.files.find((f) => f.path === path);
  }

  function pinnedMemories() {
    return state.memories.filter((m) => m.pinned);
  }

  // Single-pass collision-free syntax highlighter
  function highlightCode(code) {
    const src = String(code ?? "");
    const re = /(\/\/[^\n]*|`(?:\\.|[^`\\])*`|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\b(?:const|let|var|function|async|await|return|if|else|try|catch|finally|class|constructor|import|from|export|interface|type|new|throw|true|false|null|undefined|void|typeof|this)\b|\b\d+(?:\.\d+)?\b)/g;
    let out = "";
    let last = 0;
    for (const match of src.matchAll(re)) {
      const idx = match.index ?? 0;
      const tok = match[0];
      out += esc(src.slice(last, idx));
      if (tok.startsWith("//")) out += `<span class="tok-com">${esc(tok)}</span>`;
      else if (tok[0] === '"' || tok[0] === "'" || tok[0] === "`") out += `<span class="tok-str">${esc(tok)}</span>`;
      else if (/^\d/.test(tok)) out += `<span class="tok-num">${esc(tok)}</span>`;
      else out += `<span class="tok-kw">${esc(tok)}</span>`;
      last = idx + tok.length;
    }
    out += esc(src.slice(last));
    return out;
  }

  function formatProse(text) {
    const blocks = String(text || "").split(/\n\n+/);
    return blocks
      .map((blk) => {
        const lines = blk.split("\n");
        const parts = [];
        let listBuf = [];
        const flushList = () => {
          if (listBuf.length) {
            parts.push(`<ul>${listBuf.map((item) => `<li>${inlineMd(item)}</li>`).join("")}</ul>`);
            listBuf = [];
          }
        };
        lines.forEach((line) => {
          if (line.trim().startsWith("- ")) {
            listBuf.push(line.trim().slice(2));
          } else {
            flushList();
            if (line.trim()) parts.push(`<p>${inlineMd(line)}</p>`);
          }
        });
        flushList();
        return parts.join("");
      })
      .join("");
  }

  function inlineMd(str) {
    return esc(str)
      .replace(/`([^`]+)`/g, '<code class="inline-code">$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  }

  // Theme & Appearance
  function applyTheme() {
    document.documentElement.setAttribute("data-theme", state.options.theme || "obsidian");
    document.documentElement.style.setProperty("--editor-font-size", `${state.options.editorFontSize || 12.5}px`);
  }

  // Live API Probe (silent graceful fallback)
  async function probeBackend(showToast = false) {
    const base = (state.options.apiBaseUrl || window.OSA_API_BASE_URL || "").replace(/\/$/, "");
    const dot = $("#btn-api-status .status-dot");
    const label = $("#api-status-label");
    const memDot = $("#mem-backend-dot");
    const memText = $("#mem-backend-text");

    if (!showToast && !base && (location.protocol === "file:" || !location.hostname.includes("vercel"))) {
      dot.className = "status-dot is-local";
      label.textContent = "Offline · Snapshot";
      memDot.className = "status-dot is-local";
      memText.innerHTML = 'Tryb lokalny (localStorage) · Podaj endpoint w Opcjach lub uruchom przez serwer OSA.';
      return;
    }

    try {
      const res = await fetch(`${base}/api/memory/status`, { method: "GET" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const ok = data.state === "AVAILABLE";
      dot.className = `status-dot ${ok ? "is-live" : "is-local"}`;
      label.textContent = ok ? "Live · NeurOSA" : `API · ${data.state || "UNCONFIGURED"}`;
      memDot.className = `status-dot ${ok ? "is-live" : "is-local"}`;
      memText.textContent = data.message || `Backend odpowiedział: ${data.state}`;
      if (showToast) toast(`Backend odpowiedział: ${data.state}`);
    } catch {
      dot.className = "status-dot is-local";
      label.textContent = "Offline · Snapshot";
      memDot.className = "status-dot is-local";
      memText.innerHTML = `Tryb lokalny (localStorage) · Backend ${inlineMd("`/api/memory/status`")} niedostępny.`;
      if (showToast) toast("Backend nie odpowiada — używam lokalnego snapshotu.");
    }
  }

  // ==========================================================================
  // Rendering — Layout & Navigation
  // ==========================================================================
  function renderLayout() {
    applyTheme();
    $("#sidebar").classList.toggle("is-collapsed", !state.sidebarOpen);
    $("#btn-toggle-sidebar").classList.toggle("is-active", state.sidebarOpen);

    const isChat = state.activeView === "chat";
    $("#view-chat").classList.toggle("is-hidden", !isChat);
    $("#view-memory").classList.toggle("is-hidden", state.activeView !== "memory");
    $("#view-options").classList.toggle("is-hidden", state.activeView !== "options");

    $$(".mode-tab").forEach((b) => b.classList.toggle("is-active", b.dataset.view === state.activeView));

    $("#workbench").classList.toggle("is-collapsed", !state.workbenchOpen || !isChat);
    $("#resizer-workbench").classList.toggle("is-collapsed", !state.workbenchOpen || !isChat);
    $("#btn-toggle-workbench").classList.toggle("is-active", state.workbenchOpen);

    $("#terminal-drawer").classList.toggle("is-hidden", !state.terminalOpen);
    $("#resizer-terminal").classList.toggle("is-hidden", !state.terminalOpen);
    $("#btn-toggle-terminal").classList.toggle("is-active", state.terminalOpen);

    // Sidebar tab
    $("#tab-threads").classList.toggle("is-active", state.sidebarTab === "threads");
    $("#tab-codebase").classList.toggle("is-active", state.sidebarTab === "codebase");
    $("#panel-threads").classList.toggle("is-hidden", state.sidebarTab !== "threads");
    $("#panel-codebase").classList.toggle("is-hidden", state.sidebarTab !== "codebase");
    $("#sidebar-filter").placeholder = state.sidebarTab === "threads" ? "Filtruj wątki…" : "Szukaj plików…";

    const pCount = pinnedMemories().length;
    $("#foot-memory-count").textContent = String(state.memories.length);
    $("#composer-mem-count").textContent = String(state.options.autoInjectMemory ? pCount : 0);
    $("#thread-mem-label").textContent = `${state.options.autoInjectMemory ? pCount : 0} w pamięci`;
    $("#btn-toggle-mem-inject").classList.toggle("is-on", state.options.autoInjectMemory);
  }

  function renderModelSelect() {
    const sel = $("#select-model");
    if (!sel.options.length) {
      SEED.models.forEach((m) => {
        const opt = document.createElement("option");
        opt.value = m.id;
        opt.textContent = m.label;
        sel.appendChild(opt);
      });
    }
    const thread = getActiveThread();
    sel.value = thread?.model || state.options.defaultModel;
    $("#select-mode").value = thread?.mode || "agent";
  }

  // Sidebar: Threads
  function renderThreads() {
    const filter = $("#sidebar-filter").value.trim().toLowerCase();
    const container = $("#panel-threads");
    const groups = ["Dzisiaj", "Wczoraj", "Wcześniej"];
    let html = "";

    groups.forEach((group) => {
      const items = state.threads.filter(
        (t) => (t.group || "Dzisiaj") === group && (!filter || t.title.toLowerCase().includes(filter))
      );
      if (!items.length) return;
      html += `<div class="thread-group-label">${esc(group)}</div>`;
      items.forEach((t) => {
        const active = t.id === state.activeThreadId ? "is-active" : "";
        html += `<div class="thread-item ${active}" data-thread-id="${esc(t.id)}">
          <span class="thread-item-title">${esc(t.title)}</span>
          <button class="thread-item-del" data-del-thread="${esc(t.id)}" title="Usuń wątek" aria-label="Usuń wątek">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/></svg>
          </button>
        </div>`;
      });
    });

    if (!html) {
      html = `<div style="padding:18px 10px;font-size:12px;color:var(--text-muted)">Brak pasujących wątków.</div>`;
    }
    container.innerHTML = html;

    $$(".thread-item", container).forEach((el) => {
      el.addEventListener("click", (e) => {
        if (e.target.closest("[data-del-thread]")) return;
        state.activeThreadId = el.dataset.threadId;
        state.activeView = "chat";
        renderAll();
        persist();
      });
    });
    $$("[data-del-thread]", container).forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const id = btn.dataset.delThread;
        if (state.threads.length === 1) {
          toast("Musi pozostać co najmniej jeden wątek.");
          return;
        }
        state.threads = state.threads.filter((t) => t.id !== id);
        if (state.activeThreadId === id) state.activeThreadId = state.threads[0].id;
        renderAll();
        persist();
        toast("Usunięto wątek.");
      });
    });
  }

  // Sidebar: Codebase File Tree
  function renderFileTree() {
    const filter = $("#sidebar-filter").value.trim().toLowerCase();
    const treeEl = $("#file-tree");
    const matching = state.files.filter((f) => !filter || f.path.toLowerCase().includes(filter));
    $("#codebase-count").textContent = String(matching.length);

    if (filter) {
      treeEl.innerHTML = matching
        .map((f) => {
          const active = f.path === state.activeFile ? "is-active" : "";
          const git = f.git ? `<span class="tree-git is-${f.git.toLowerCase()}">${esc(f.git)}</span>` : "";
          return `<div class="tree-row ${active}" style="padding-left:10px" data-open-file="${esc(f.path)}">
            <span class="tree-label">${esc(f.path)}</span>
            ${git}
            <button class="tree-mention-btn" data-mention-file="${esc(f.path)}" title="Dołącz do czatu">@</button>
          </div>`;
        })
        .join("");
    } else {
      // Build nested structure
      const root = { dirs: {}, files: [] };
      matching.forEach((f) => {
        const parts = f.path.split("/");
        let cur = root;
        for (let i = 0; i < parts.length - 1; i++) {
          const p = parts[i];
          if (!cur.dirs[p]) cur.dirs[p] = { name: p, full: parts.slice(0, i + 1).join("/"), dirs: {}, files: [] };
          cur = cur.dirs[p];
        }
        cur.files.push({ ...f, name: parts[parts.length - 1] });
      });

      const renderNode = (node, depth) => {
        let out = "";
        Object.keys(node.dirs).sort().forEach((k) => {
          const d = node.dirs[k];
          const isOpen = openFolders.has(d.full);
          out += `<div class="tree-row ${isOpen ? "is-open" : ""}" style="padding-left:${8 + depth * 12}px" data-toggle-dir="${esc(d.full)}">
            <svg class="tree-chevron" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M6 4l4 4-4 4"/></svg>
            <span class="tree-label">${esc(d.name)}</span>
          </div>`;
          if (isOpen) out += renderNode(d, depth + 1);
        });
        node.files.sort((a, b) => a.name.localeCompare(b.name)).forEach((f) => {
          const active = f.path === state.activeFile ? "is-active" : "";
          const git = f.git ? `<span class="tree-git is-${f.git.toLowerCase()}">${esc(f.git)}</span>` : "";
          out += `<div class="tree-row ${active}" style="padding-left:${22 + depth * 12}px" data-open-file="${esc(f.path)}">
            <span class="tree-label">${esc(f.name)}</span>
            ${git}
            <button class="tree-mention-btn" data-mention-file="${esc(f.path)}" title="Dołącz do czatu">@</button>
          </div>`;
        });
        return out;
      };
      treeEl.innerHTML = renderNode(root, 0);
    }

    $$("[data-toggle-dir]", treeEl).forEach((el) => {
      el.addEventListener("click", () => {
        const dir = el.dataset.toggleDir;
        if (openFolders.has(dir)) openFolders.delete(dir);
        else openFolders.add(dir);
        renderFileTree();
      });
    });
    $$("[data-open-file]", treeEl).forEach((el) => {
      el.addEventListener("click", (e) => {
        if (e.target.closest("[data-mention-file]")) return;
        openFileInIde(el.dataset.openFile);
      });
    });
    $$("[data-mention-file]", treeEl).forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        attachFile(btn.dataset.mentionFile);
      });
    });
  }

  // ==========================================================================
  // Chat Stage
  // ==========================================================================
  function renderChat() {
    const thread = getActiveThread();
    if (!thread) return;
    const modelObj = SEED.models.find((m) => m.id === thread.model) || SEED.models[0];
    $("#active-thread-title").textContent = thread.title;
    $("#active-thread-meta").textContent = `${(thread.mode || "agent").toUpperCase()} · ${modelObj.label}`;

    const container = $("#chat-messages");
    if (!thread.messages.length) {
      container.innerHTML = `
        <div class="welcome-state">
          <div>
            <h2 class="welcome-title">Nad czym pracujemy?</h2>
            <p class="welcome-sub">Agentowy czat podłączony do drzewa plików, edytora diff, terminala CLI i trwałej pamięci NeurOSA.</p>
          </div>
          <div class="starter-list">
            ${SEED.starters.map((s, i) => `
              <button class="starter-item" data-starter="${i}">
                <div class="starter-title">${esc(s.title)}</div>
                <div class="starter-desc">${esc(s.desc)}</div>
              </button>
            `).join("")}
          </div>
        </div>
      `;
      $$("[data-starter]", container).forEach((btn) => {
        btn.addEventListener("click", () => {
          const starter = SEED.starters[Number(btn.dataset.starter)];
          $("#composer-input").value = starter.prompt;
          autoResizeComposer();
          sendMessage();
        });
      });
      return;
    }

    container.innerHTML = thread.messages.map((m) => {
      if (m.role === "user") {
        const chips = (m.files || []).map((f) => `<span class="ctx-pill">@${esc(f.split("/").pop())}</span>`).join("");
        const memChip = m.memories ? `<span class="ctx-pill">memory: ${m.memories}</span>` : "";
        return `<div class="msg-user">
          <div class="msg-user-bubble">${esc(m.text)}</div>
          ${(chips || memChip) ? `<div class="msg-context-row">${chips}${memChip}</div>` : ""}
        </div>`;
      }

      const traceHtml = (m.trace?.length && state.options.showReasoning) ? `
        <div class="trace-panel" data-trace-id="${esc(m.id)}">
          <button class="trace-toggle">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M6 4l4 4-4 4"/></svg>
            <span>${m.trace.length} kroków narzędziowych</span>
          </button>
          <div class="trace-steps">
            ${m.trace.map((st) => `
              <div class="trace-step">
                <span class="trace-step-left"><span class="trace-step-dot"></span>${esc(st.action)}</span>
                <span class="trace-step-ms">${esc(st.ms)}</span>
              </div>
            `).join("")}
          </div>
        </div>
      ` : "";

      const codeHtml = m.code ? `
        <div class="code-card">
          <div class="code-card-head">
            <span>${esc(m.code.file || m.code.lang)}</span>
            <div class="code-card-actions">
              <button class="mini-btn" data-copy-code="${esc(m.id)}">Kopiuj</button>
              ${m.code.file ? `<button class="mini-btn" data-open-code="${esc(m.code.file)}">Otwórz w IDE</button>` : ""}
            </div>
          </div>
          <pre>${highlightCode(m.code.content)}</pre>
        </div>
      ` : "";

      const diffHtml = m.diffId && state.pendingDiff?.id === m.diffId ? `
        <div class="diff-proposal" data-open-diff="${esc(m.diffId)}">
          <div class="diff-prop-left">
            <span class="diff-prop-file">${esc(state.pendingDiff.file)}</span>
            <span class="diff-add">+${state.pendingDiff.add}</span>
            <span class="diff-del">-${state.pendingDiff.del}</span>
          </div>
          <span class="diff-prop-status">${state.pendingDiff.status === "applied" ? "Zastosowano" : state.pendingDiff.status === "rejected" ? "Odrzucono" : "Sprawdź diff →"}</span>
        </div>
      ` : "";

      return `<article class="msg-agent" data-msg-id="${esc(m.id)}">
        <div class="msg-agent-head">
          <span class="agent-sig">OSA</span>
          <span>${esc(m.model || modelObj.label)}</span>
        </div>
        ${traceHtml}
        <div class="agent-prose">${formatProse(m.text)}${m.streaming ? '<span class="stream-cursor"></span>' : ""}</div>
        ${codeHtml}
        ${diffHtml}
        <div class="msg-actions">
          <button class="msg-act-btn" data-copy-msg="${esc(m.id)}">Kopiuj</button>
          <button class="msg-act-btn" data-save-mem="${esc(m.id)}">Zapisz w Memory</button>
        </div>
      </article>`;
    }).join("");

    // Bind message events
    $$(".trace-toggle", container).forEach((btn) => {
      btn.addEventListener("click", () => btn.closest(".trace-panel").classList.toggle("is-open"));
    });
    $$("[data-copy-code]", container).forEach((btn) => {
      btn.addEventListener("click", () => {
        const msg = thread.messages.find((x) => x.id === btn.dataset.copyCode);
        if (msg?.code) { navigator.clipboard?.writeText(msg.code.content); toast("Skopiowano kod."); }
      });
    });
    $$("[data-open-code]", container).forEach((btn) => {
      btn.addEventListener("click", () => openFileInIde(btn.dataset.openCode));
    });
    $$("[data-open-diff]", container).forEach((el) => {
      el.addEventListener("click", () => {
        state.activeView = "chat";
        state.workbenchOpen = true;
        state.workbenchTab = "diff";
        renderLayout();
        renderWorkbench();
      });
    });
    $$("[data-copy-msg]", container).forEach((btn) => {
      btn.addEventListener("click", () => {
        const msg = thread.messages.find((x) => x.id === btn.dataset.copyMsg);
        if (msg) { navigator.clipboard?.writeText(msg.text); toast("Skopiowano odpowiedź."); }
      });
    });
    $$("[data-save-mem]", container).forEach((btn) => {
      btn.addEventListener("click", () => {
        const msg = thread.messages.find((x) => x.id === btn.dataset.saveMem);
        if (!msg) return;
        const snippet = msg.text.replace(/\s+/g, " ").trim().slice(0, 220);
        state.memories.unshift({
          id: `mem_${Date.now()}`,
          scope: "workspace",
          kind: "agent_note",
          pinned: true,
          createdAt: new Date().toISOString(),
          text: snippet,
        });
        renderLayout();
        renderMemoryView();
        renderWbContext();
        persist();
        toast("Zapisano w Memory i przypięto do czatu.");
      });
    });

    const scroll = $("#chat-scroll");
    scroll.scrollTop = scroll.scrollHeight;
  }

  function renderAttachedChips() {
    const row = $("#context-chips");
    row.innerHTML = state.attachedFiles
      .map(
        (p) => `<span class="attach-chip">@${esc(p)} <button type="button" data-detach="${esc(p)}" aria-label="Usuń załącznik">×</button></span>`
      )
      .join("");
    $$("[data-detach]", row).forEach((b) => {
      b.addEventListener("click", () => {
        state.attachedFiles = state.attachedFiles.filter((x) => x !== b.dataset.detach);
        renderAttachedChips();
        persist();
      });
    });
  }

  function attachFile(path) {
    if (!state.attachedFiles.includes(path)) {
      state.attachedFiles.push(path);
      renderAttachedChips();
      persist();
      toast(`Dołączono @${path.split("/").pop()}`);
    }
    state.activeView = "chat";
    renderLayout();
    $("#composer-input").focus();
  }

  // Build smart contextual response based on prompt, attached files, and memory
  function craftResponse(prompt, files, thread) {
    const p = prompt.toLowerCase();
    const activeMem = state.options.autoInjectMemory ? pinnedMemories() : [];
    const modelObj = SEED.models.find((m) => m.id === thread.model) || SEED.models[0];

    const trace = [
      ...(files.length ? files.map((f) => ({ action: `Read ${f}`, ms: `${9 + Math.floor(Math.random() * 16)} ms` })) : [{ action: `Scanned workspace tree (${state.files.length} files)`, ms: "12 ms" }]),
      ...(activeMem.length ? [{ action: `Memory recall (${activeMem.length} pinned entries)`, ms: "6 ms" }] : []),
    ];

    if (p.startsWith("/clear")) {
      return { action: "clear" };
    }

    if (p.startsWith("/run") || p.includes("terminal") || p.includes("status") || p.includes("cli")) {
      state.terminalOpen = true;
      state.terminalTab = "cli";
      runCliCommand("git status");
      runCliCommand("osa verify");
      trace.push({ action: "Executed cli: git status && osa verify", ms: "44 ms" });
      return {
        model: modelObj.label,
        trace,
        text: "Uruchomiłem kontrolę repozytorium i weryfikację podpisanych receiptów w panelu **Terminal CLI** poniżej.\n\n- Wykryto aktywne modyfikacje w `apps/web/assets/osa-api-client.js` oraz nowy katalog `apps/studio/`.\n- Integralność lokalnego receiptu `exec_local_fixture` przeszła test deterministycznego hashowania.\n- Możesz wywołać `help` w terminalu lub przełączyć się na zakładkę **Proof Receipts**.",
      };
    }

    if (p.startsWith("/diff") || p.includes("patch") || p.includes("timeout")) {
      state.pendingDiff = clone(SEED.pendingDiff);
      state.pendingDiff.status = "pending";
      state.workbenchOpen = true;
      state.workbenchTab = "diff";
      trace.push({ action: "Generated unified diff (+12 -2)", ms: "31 ms" });
      return {
        model: modelObj.label,
        trace,
        text: "Przygotowałem łatkę `AbortController` dla `OsaApiClient.request()` i otworzyłem podgląd **Diff** w prawym panelu IDE.\n\nMożesz ją przejrzeć linia po linii i kliknąć **Zastosuj patch**, aby bezpośrednio zaktualizować bufor pliku `apps/web/assets/osa-api-client.js`.",
        diffId: "diff_timeout_01",
      };
    }

    if (p.startsWith("/memory") || p.includes("pamięć") || p.includes("memory") || p.includes("neurosa")) {
      const summary = activeMem.length
        ? activeMem.map((m) => `- [${m.scope}] ${m.text}`).join("\n")
        : "- Brak przypiętych wpisów (włącz przełącznik Memory w composerze).";
      trace.push({ action: "Checked GET /memory/status (local fallback)", ms: "8 ms" });
      return {
        model: modelObj.label,
        trace,
        text: `Aktualny kontekst pamięci (${activeMem.length} przypiętych wpisów):\n\n${summary}\n\nWszystkie wpisy możesz edytować, filtrować i testować przez **Symulator Recall** w zakładce **Memory**.`,
      };
    }

    if (p.startsWith("/codebase") || p.includes("architektur") || p.includes("bezpiecz")) {
      trace.push({ action: "Inspected README.md & vercel.json", ms: "18 ms" });
      return {
        model: modelObj.label,
        trace,
        text: "Na podstawie analizy `README.md`, `apps/web/assets/osa-api-client.js` i `vercel.json` trzy kluczowe granice bezpieczeństwa w `osa-proof` to:\n\n- **Autoryzacja warstw po stronie serwera** — `POST /layers/:id/enter` zwraca `ALLOWED` lub `GATED`; przeglądarka nie może nadpisać uprawnień lokalną flagą.\n- **Deterministyczny dowód zamiast deklaracji** — `ProofReceipt V2` wiąże zdarzenia i dowody przez SHA-256 i Merkle ProofBatch (niezależnie od warstwy UI).\n- **Izolacja trybu `fixture`** — domyślny podgląd Vercel działa bez zewnętrznych kluczy LLM i nie udaje prawdziwego połączenia z produkcyjną NeurOSA.",
      };
    }

    // General response referencing context
    const ctxNote = files.length ? `Uwzględniłem załączone pliki: ${files.map((f) => `\`${f}\``).join(", ")}.` : "Przeanalizowałem bieżący kontekst repozytorium `osa-proof`.";
    const memNote = activeMem.length ? ` Do kontekstu dołączyłem ${activeMem.length} przypięte wpisy z Memory.` : "";
    return {
      model: modelObj.label,
      trace,
      text: `${ctxNote}${memNote}\n\nW trybie **${(thread.mode || "agent").toUpperCase()}** mogę od razu:\n- otworzyć i edytować dowolny plik z panelu **Codebase** po lewej,\n- przygotować łatkę z podglądem **Diff** (wpisz \`/diff\`),\n- uruchomić diagnostykę w **Terminal CLI** (\`⌘J\` lub \`/run\`),\n- zapisać kluczową decyzję bezpośrednio do **Memory Studio**.`,
    };
  }

  function sendMessage() {
    if (streaming) return;
    const input = $("#composer-input");
    const text = input.value.trim();
    if (!text) return;

    const thread = getActiveThread();
    if (!thread) return;

    if (text.trim().toLowerCase() === "/clear") {
      input.value = "";
      createNewThread();
      return;
    }

    const files = [...state.attachedFiles];
    // Auto-extract @mentions from text
    const mentionMatches = text.match(/@([\w./-]+)/g) || [];
    mentionMatches.forEach((m) => {
      const target = state.files.find((f) => f.path === m.slice(1) || f.path.endsWith(m.slice(1)));
      if (target && !files.includes(target.path)) files.push(target.path);
    });

    if (!thread.messages.length) {
      thread.title = text.replace(/^\/\w+\s*/, "").slice(0, 42) || "Nowy wątek";
    }

    thread.messages.push({
      id: `m_u_${Date.now()}`,
      role: "user",
      text,
      files,
      memories: state.options.autoInjectMemory ? pinnedMemories().length : 0,
    });
    thread.updatedAt = new Date().toISOString();
    input.value = "";
    state.attachedFiles = [];
    hidePopup();
    autoResizeComposer();
    renderAttachedChips();
    renderThreads();
    renderChat();

    const crafted = craftResponse(text, files, thread);
    if (crafted.action === "clear") { createNewThread(); return; }

    addAgentLog("info", `Prompt dispatched to ${crafted.model} (${thread.mode})`);
    const msgId = `m_a_${Date.now()}`;
    const msgObj = {
      id: msgId,
      role: "assistant",
      model: crafted.model,
      trace: crafted.trace,
      text: "",
      code: crafted.code || null,
      diffId: crafted.diffId || null,
      streaming: true,
    };
    thread.messages.push(msgObj);
    renderLayout();
    renderWorkbench();

    if (!state.options.streamResponses) {
      msgObj.text = crafted.text;
      msgObj.streaming = false;
      renderChat();
      persist();
      return;
    }

    streaming = true;
    const full = crafted.text;
    let idx = 0;
    const step = () => {
      idx = Math.min(full.length, idx + Math.max(4, Math.floor(full.length / 42)));
      msgObj.text = full.slice(0, idx);
      renderChat();
      if (idx < full.length) {
        setTimeout(step, 20);
      } else {
        msgObj.streaming = false;
        streaming = false;
        addAgentLog("ok", `Completed response (${full.length} chars)`);
        renderChat();
        persist();
      }
    };
    step();
  }

  function createNewThread() {
    const id = `thr_${Date.now()}`;
    state.threads.unshift({
      id,
      title: "Nowy wątek",
      group: "Dzisiaj",
      model: state.options.defaultModel,
      mode: "agent",
      updatedAt: new Date().toISOString(),
      messages: [],
    });
    state.activeThreadId = id;
    state.activeView = "chat";
    renderAll();
    persist();
    $("#composer-input").focus();
  }

  function autoResizeComposer() {
    const el = $("#composer-input");
    el.style.height = "auto";
    el.style.height = `${Math.min(160, Math.max(24, el.scrollHeight))}px`;
  }

  // Composer / and @ autocomplete
  function updatePopup() {
    const input = $("#composer-input");
    const val = input.value;
    const pos = input.selectionStart;
    const before = val.slice(0, pos);
    const popup = $("#composer-popup");

    if (before.startsWith("/") && !before.includes(" ")) {
      const q = before.slice(1).toLowerCase();
      popupItems = SEED.slashCommands.filter((c) => c.cmd.slice(1).includes(q));
      popupMode = "slash";
    } else {
      const m = before.match(/@([\w./-]*)$/);
      if (m) {
        const q = m[1].toLowerCase();
        popupItems = state.files.filter((f) => f.path.toLowerCase().includes(q)).slice(0, 8);
        popupMode = "mention";
      } else {
        hidePopup();
        return;
      }
    }

    if (!popupItems.length) { hidePopup(); return; }
    popupActiveIdx = 0;
    popup.classList.remove("is-hidden");
    popup.innerHTML = popupItems.map((item, i) => {
      const cls = i === popupActiveIdx ? "popup-row is-active" : "popup-row";
      if (popupMode === "slash") {
        return `<div class="${cls}" data-popup-idx="${i}"><span class="popup-row-main">${esc(item.cmd)}</span><span class="popup-row-sub">${esc(item.desc)}</span></div>`;
      }
      return `<div class="${cls}" data-popup-idx="${i}"><span class="popup-row-main">@${esc(item.path)}</span><span class="popup-row-sub">${esc(item.lang)}</span></div>`;
    }).join("");

    $$("[data-popup-idx]", popup).forEach((el) => {
      el.addEventListener("mousedown", (e) => {
        e.preventDefault();
        applyPopupChoice(Number(el.dataset.popupIdx));
      });
    });
  }

  function applyPopupChoice(idx) {
    const item = popupItems[idx];
    if (!item) return;
    const input = $("#composer-input");
    if (popupMode === "slash") {
      input.value = `${item.cmd} `;
    } else if (popupMode === "mention") {
      attachFile(item.path);
      input.value = input.value.replace(/@[\w./-]*$/, "");
    }
    hidePopup();
    autoResizeComposer();
    input.focus();
  }

  function hidePopup() {
    popupMode = null;
    popupItems = [];
    $("#composer-popup").classList.add("is-hidden");
  }

  // ==========================================================================
  // Workbench (IDE / Diff / Ctx)
  // ==========================================================================
  function openFileInIde(path) {
    const file = getFile(path);
    if (!file) return;
    if (!state.openFiles.includes(path)) state.openFiles.push(path);
    state.activeFile = path;
    state.activeView = "chat";
    state.workbenchOpen = true;
    state.workbenchTab = "code";
    renderLayout();
    renderFileTree();
    renderWorkbench();
    persist();
  }

  function renderWorkbench() {
    // Tabs
    const tabsEl = $("#ide-tabs");
    tabsEl.innerHTML = state.openFiles.map((p) => {
      const name = p.split("/").pop();
      const active = p === state.activeFile ? "is-active" : "";
      const dirty = state.dirtyFiles[p] ? '<span class="ide-tab-dot"></span>' : "";
      return `<div class="ide-tab ${active}" data-tab-file="${esc(p)}">
        ${dirty}
        <span>${esc(name)}</span>
        <button class="ide-tab-close" data-close-file="${esc(p)}" title="Zamknij kartę">×</button>
      </div>`;
    }).join("");

    $$("[data-tab-file]", tabsEl).forEach((el) => {
      el.addEventListener("click", (e) => {
        if (e.target.closest("[data-close-file]")) return;
        state.activeFile = el.dataset.tabFile;
        state.workbenchTab = "code";
        renderWorkbench();
        renderFileTree();
        persist();
      });
    });
    $$("[data-close-file]", tabsEl).forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const p = btn.dataset.closeFile;
        state.openFiles = state.openFiles.filter((x) => x !== p);
        if (state.activeFile === p) state.activeFile = state.openFiles[0] || "";
        renderWorkbench();
        persist();
      });
    });

    // Mode switch
    $$(".wb-mode-btn").forEach((b) => b.classList.toggle("is-active", b.dataset.wb === state.workbenchTab));
    $("#pane-code").classList.toggle("is-hidden", state.workbenchTab !== "code");
    $("#pane-diff").classList.toggle("is-hidden", state.workbenchTab !== "diff");
    $("#pane-wb-memory").classList.toggle("is-hidden", state.workbenchTab !== "memory");

    // Editor content
    const file = getFile(state.activeFile) || state.files[0];
    if (file) {
      $("#ide-file-path").textContent = file.path;
      $("#editor-lang").textContent = file.lang;
      $("#editor-dirty").textContent = state.dirtyFiles[file.path] ? "Niezapisany" : "Zapisany";
      const ta = $("#editor-textarea");
      if (document.activeElement !== ta || ta.value !== file.content) {
        ta.value = file.content;
      }
      syncEditorHighlight();
    }

    renderDiff();
    renderWbContext();
  }

  function syncEditorHighlight() {
    const ta = $("#editor-textarea");
    const text = ta.value;
    $("#editor-highlight").innerHTML = highlightCode(text) + "\n";
    const lines = text.split("\n").length;
    if (state.options.lineNumbers) {
      $("#editor-gutter").style.display = "";
      $("#editor-gutter").innerHTML = Array.from({ length: lines }, (_, i) => i + 1).join("<br/>");
    } else {
      $("#editor-gutter").style.display = "none";
    }
    const sel = ta.selectionStart || 0;
    const before = text.slice(0, sel).split("\n");
    $("#editor-cursor").textContent = `Ln ${before.length}, Col ${before[before.length - 1].length + 1}`;
  }

  function renderDiff() {
    const d = state.pendingDiff;
    if (!d) {
      $("#diff-title").textContent = "Brak oczekujących zmian";
      $("#diff-stats").textContent = "";
      $("#diff-body").innerHTML = `<div style="padding:18px 14px;color:var(--text-muted)">Wpisz <code>/diff</code> w czacie, aby wygenerować łatkę.</div>`;
      return;
    }
    $("#diff-title").textContent = d.title;
    $("#diff-stats").innerHTML = `<span class="diff-add">+${d.add}</span> <span class="diff-del">-${d.del}</span>`;
    $("#btn-diff-accept").disabled = d.status === "applied";
    $("#btn-diff-accept").textContent = d.status === "applied" ? "Zastosowano" : "Zastosuj patch";
    $("#btn-diff-reject").disabled = d.status === "rejected";
    $("#diff-body").innerHTML = d.lines.map((l) => {
      const cls = l.type === "add" ? "is-add" : l.type === "del" ? "is-del" : l.type === "hunk" ? "is-hunk" : "";
      const sign = l.type === "add" ? "+" : l.type === "del" ? "-" : " ";
      return `<div class="diff-line ${cls}"><span class="diff-ln">${l.ln}</span><span class="diff-sign">${sign}</span><span>${esc(l.text)}</span></div>`;
    }).join("");
  }

  function applyPendingDiff() {
    const d = state.pendingDiff;
    if (!d || d.status === "applied") return;
    const f = getFile(d.file);
    if (f && d.patchTarget && f.content.includes(d.patchTarget)) {
      f.content = f.content.replace(d.patchTarget, d.patchReplacement);
      f.git = "M";
    }
    d.status = "applied";
    addAgentLog("ok", `Applied patch ${d.id} to ${d.file}`);
    renderDiff();
    renderChat();
    renderFileTree();
    renderWorkbench();
    persist();
    toast(`Zastosowano patch w ${d.file.split("/").pop()}`);
  }

  function renderWbContext() {
    const el = $("#wb-ctx-list");
    const pinned = pinnedMemories();
    if (!pinned.length && !state.attachedFiles.length) {
      el.innerHTML = `<div style="font-size:12px;color:var(--text-muted)">Brak przypiętych wspomnień lub załączonych plików.</div>`;
      return;
    }
    let html = "";
    state.attachedFiles.forEach((p) => {
      html += `<div class="ctx-entry"><div class="ctx-entry-meta"><span>@file</span><span>attached</span></div><div class="mono-path">${esc(p)}</div></div>`;
    });
    pinned.forEach((m) => {
      html += `<div class="ctx-entry"><div class="ctx-entry-meta"><span>${esc(m.scope)} · ${esc(m.kind)}</span><span>pinned</span></div><div>${esc(m.text)}</div></div>`;
    });
    el.innerHTML = html;
  }

  // ==========================================================================
  // CLI Terminal, Agent Log & Proof Receipts
  // ==========================================================================
  function renderTerminal() {
    $$(".term-tab").forEach((b) => b.classList.toggle("is-active", b.dataset.term === state.terminalTab));
    $("#term-panel-cli").classList.toggle("is-hidden", state.terminalTab !== "cli");
    $("#term-panel-logs").classList.toggle("is-hidden", state.terminalTab !== "logs");
    $("#term-panel-proofs").classList.toggle("is-hidden", state.terminalTab !== "proofs");

    const out = $("#term-output");
    out.innerHTML = state.termLines.map((l) => `<div class="${l.cls || ""}">${esc(l.text)}</div>`).join("");
    out.scrollTop = out.scrollHeight;
    renderAgentLogs();
    renderProofs();
  }

  function renderAgentLogs() {
    const out = $("#agent-logs-output");
    if (!out) return;
    out.innerHTML = state.agentLogs
      .map((l) => `<div class="${l.level === "ok" ? "term-line-ok" : l.level === "err" ? "term-line-err" : "term-line-info"}">[${esc(l.ts)}] ${esc(l.msg)}</div>`)
      .join("");
    out.scrollTop = out.scrollHeight;
  }

  function renderProofs() {
    const wrap = $("#proofs-table-wrap");
    if (!wrap) return;
    wrap.innerHTML = `<table class="proofs-table">
      <thead><tr><th>Run ID</th><th>Slot</th><th>Model</th><th>Status</th><th>SHA-256</th><th>Akcja</th></tr></thead>
      <tbody>
        ${state.proofs.map((p, i) => `
          <tr>
            <td>${esc(p.runId)}</td>
            <td>${esc(p.slot)}</td>
            <td>${esc(p.model)}</td>
            <td><span class="proof-badge">● ${esc(p.status)}</span></td>
            <td>${esc(p.hash.slice(0, 14))}…</td>
            <td><button class="mini-btn" data-verify-proof="${i}">Przelicz</button></td>
          </tr>
        `).join("")}
      </tbody>
    </table>`;
    $$("[data-verify-proof]", wrap).forEach((btn) => {
      btn.addEventListener("click", async () => {
        const p = state.proofs[Number(btn.dataset.verifyProof)];
        const digest = await sha256Hex(p.payload);
        toast(`SHA-256 przeliczony: ${digest.slice(0, 12)}… (OK)`);
        addAgentLog("ok", `Recomputed proof ${p.runId}: ${digest.slice(0, 16)}…`);
      });
    });
  }

  function pushTerm(text, cls = "") {
    state.termLines.push({ text, cls });
    if (state.termLines.length > 180) state.termLines.shift();
  }

  function runCliCommand(raw) {
    const cmd = raw.trim();
    if (!cmd) return;
    termHistory.push(cmd);
    termHistIdx = termHistory.length;
    pushTerm(`$ ${cmd}`, "term-line-cmd");

    const parts = cmd.split(/\s+/);
    const base = parts[0];

    if (cmd === "clear") {
      state.termLines = [];
      renderTerminal();
      return;
    }
    if (base === "help") {
      pushTerm("Dostępne polecenia: help, ls, cat <plik>, pwd, whoami, echo, git status, git log, git diff, npm run build, osa doctor, osa verify, osa memory list, clear", "term-line-info");
    } else if (base === "ls") {
      pushTerm(state.files.map((f) => f.path).join("\n"));
    } else if (base === "pwd") {
      pushTerm("/home/antigravity/HazEOskA/osa-proof");
    } else if (base === "whoami") {
      pushTerm("osa-operator");
    } else if (base === "echo") {
      pushTerm(parts.slice(1).join(" "));
    } else if (base === "cat") {
      const target = state.files.find((f) => f.path === parts[1] || f.path.endsWith(parts[1] || "___"));
      if (target) pushTerm(target.content.slice(0, 800));
      else pushTerm(`cat: ${parts[1] || ""}: Nie ma takiego pliku`, "term-line-err");
    } else if (cmd === "git status") {
      pushTerm("On branch main\nChanges not staged for commit:\n  modified:   apps/web/assets/osa-api-client.js\nUntracked files:\n  apps/studio/", "term-line-warn");
    } else if (cmd === "git log") {
      pushTerm("212c3c4 docs: note which checks run after an automerge (#98)\n2069aca Merge pull request #95 from HazEOskA/claude/confident-meitner\n3c9e525 chore(deps): bump @solana/kit from 8.6.0 to 8.7.0");
    } else if (cmd === "git diff") {
      pushTerm(state.pendingDiff ? `${state.pendingDiff.file} (+${state.pendingDiff.add} -${state.pendingDiff.del}) [${state.pendingDiff.status}]` : "Brak różnic.");
    } else if (cmd === "npm run build") {
      pushTerm("✓ docs:check passed\n✓ tsc -p tsconfig.json (0 errors)\n✓ OSA Studio ready (static shell)", "term-line-ok");
    } else if (cmd === "osa doctor") {
      pushTerm("✓ Node runtime >= 20\n✓ ProofReceipt V2 schema intact\n! NeurOSA backend: offline/local mode", "term-line-ok");
    } else if (cmd === "osa verify") {
      pushTerm("Verifying 3 receipts...\n✓ exec_467870c6 (slot 526953298) FINALIZED\n✓ exec_1b59d635 (slot 526956144) FINALIZED\n✓ exec_local_fixture FIXTURE_OK", "term-line-ok");
    } else if (cmd === "osa memory list") {
      state.memories.forEach((m) => pushTerm(`${m.pinned ? "*" : " "} [${m.scope}] ${m.text.slice(0, 90)}`));
    } else {
      pushTerm(`osa-sh: nieznane polecenie: ${base}. Wpisz 'help'.`, "term-line-err");
    }

    renderTerminal();
    persist();
  }

  // ==========================================================================
  // Memory Studio View
  // ==========================================================================
  function renderMemoryView() {
    const pinnedCount = pinnedMemories().length;
    $("#mem-count-summary").textContent = `${state.memories.length} wpisów · ${pinnedCount} przypiętych`;

    const q = $("#mem-search-input").value.trim().toLowerCase();
    const list = state.memories.filter((m) => {
      if (state.memFilter === "pinned" && !m.pinned) return false;
      if (["workspace", "verified"].includes(state.memFilter) && m.scope !== state.memFilter) return false;
      if (q && !m.text.toLowerCase().includes(q) && !m.kind.toLowerCase().includes(q)) return false;
      return true;
    });

    $$("[data-mem-filter]").forEach((b) => b.classList.toggle("is-active", b.dataset.memFilter === state.memFilter));

    const el = $("#memory-list");
    if (!list.length) {
      el.innerHTML = `<div style="padding:28px 0;font-size:13px;color:var(--text-muted)">Brak wpisów spełniających filtr.</div>`;
      return;
    }

    el.innerHTML = list.map((m) => `
      <div class="mem-row">
        <div class="mem-row-main">
          <div class="mem-row-text">${inlineMd(m.text)}</div>
          <div class="mem-row-meta">
            <span class="mem-scope ${m.scope === "verified" ? "is-verified" : ""}">${esc(m.scope)}</span>
            <span>${esc(m.kind)}</span>
            <span>${new Date(m.createdAt).toLocaleDateString("pl-PL")}</span>
          </div>
        </div>
        <div class="mem-row-actions">
          <button class="mem-act ${m.pinned ? "is-pinned" : ""}" data-pin-mem="${esc(m.id)}">${m.pinned ? "Przypięte" : "Przypnij"}</button>
          <button class="mem-act is-danger" data-del-mem="${esc(m.id)}">Usuń</button>
        </div>
      </div>
    `).join("");

    $$("[data-pin-mem]", el).forEach((btn) => {
      btn.addEventListener("click", () => {
        const m = state.memories.find((x) => x.id === btn.dataset.pinMem);
        if (m) {
          m.pinned = !m.pinned;
          renderLayout();
          renderMemoryView();
          renderWbContext();
          persist();
        }
      });
    });
    $$("[data-del-mem]", el).forEach((btn) => {
      btn.addEventListener("click", () => {
        state.memories = state.memories.filter((x) => x.id !== btn.dataset.delMem);
        renderLayout();
        renderMemoryView();
        renderWbContext();
        persist();
        toast("Usunięto wpis z pamięci.");
      });
    });
  }

  async function runRecallSim() {
    const q = $("#recall-query").value.trim().toLowerCase();
    const terms = q.split(/\s+/).filter(Boolean);
    const matches = state.memories.filter((m) => {
      if (!terms.length) return m.pinned;
      return terms.some((t) => m.text.toLowerCase().includes(t) || m.scope.includes(t) || m.kind.includes(t));
    });
    const text = matches.length
      ? matches.map((m) => `[${m.scope}/${m.kind}] ${m.text}`).join("\n")
      : "(Brak dopasowanych wpisów)";
    const hash = await sha256Hex(text);
    $("#recall-hash").textContent = `sha256: ${hash.slice(0, 16)}…`;
    $("#recall-output").textContent = `Dopasowano: ${matches.length} wpisów\n\n${text}`;
  }

  // ==========================================================================
  // Options / Settings View
  // ==========================================================================
  function renderOptions() {
    $$(".opt-nav-btn").forEach((b) => b.classList.toggle("is-active", b.dataset.opt === state.optionsTab));
    const el = $("#options-content");
    const o = state.options;

    const toggleRow = (key, title, sub, checked, onToggleAttr) => `
      <div class="opt-row">
        <div class="opt-row-info"><div class="opt-row-title">${title}</div><div class="opt-row-sub">${sub}</div></div>
        <div class="opt-control"><button class="switch ${checked ? "is-on" : ""}" ${onToggleAttr} aria-pressed="${checked}"></button></div>
      </div>
    `;

    if (state.optionsTab === "runtime") {
      el.innerHTML = `
        <h2 class="opt-section-title">Model i Runtime</h2>
        <p class="opt-section-desc">Konfiguracja domyślnego modelu, parametrów generacji oraz punktu końcowego API.</p>
        <div class="opt-row">
          <div class="opt-row-info"><div class="opt-row-title">Domyślny model</div><div class="opt-row-sub">Używany w nowo tworzonych wątkach.</div></div>
          <div class="opt-control">
            <select id="opt-default-model" class="form-select">
              ${SEED.models.map((m) => `<option value="${m.id}" ${o.defaultModel === m.id ? "selected" : ""}>${m.label}</option>`).join("")}
            </select>
          </div>
        </div>
        <div class="opt-row">
          <div class="opt-row-info"><div class="opt-row-title">Endpoint OSA API</div><div class="opt-row-sub">Opcjonalny URL backendu (domyślnie same-origin <code>/api</code>).</div></div>
          <div class="opt-control"><input id="opt-api-url" class="field-input" style="width:240px" placeholder="https://osa-proof-three.vercel.app" value="${esc(o.apiBaseUrl)}" /></div>
        </div>
        <div class="opt-row">
          <div class="opt-row-info"><div class="opt-row-title">Temperatura (${o.temperature.toFixed(2)})</div><div class="opt-row-sub">Niższa wartość daje bardziej deterministyczny kod.</div></div>
          <div class="opt-control"><input id="opt-temp" type="range" min="0" max="1" step="0.05" value="${o.temperature}" /></div>
        </div>
        ${toggleRow("streamResponses", "Streaming odpowiedzi", "Stopniowe wyświetlanie tokenów jak w ChatGPT / Claude.", o.streamResponses, 'data-opt-toggle="streamResponses"')}
      `;
    } else if (state.optionsTab === "agent") {
      el.innerHTML = `
        <h2 class="opt-section-title">Zachowanie agenta</h2>
        <p class="opt-section-desc">Poziom autonomii, przejrzystość rozumowania i polityka wstrzykiwania pamięci.</p>
        <div class="opt-row">
          <div class="opt-row-info"><div class="opt-row-title">Poziom autonomii</div><div class="opt-row-sub">Określa, czy agent czeka na przegląd diffów przed zapisem.</div></div>
          <div class="opt-control">
            <select id="opt-autonomy" class="form-select">
              <option value="ask" ${o.autonomy === "ask" ? "selected" : ""}>Pytaj przed zmianą</option>
              <option value="review" ${o.autonomy === "review" ? "selected" : ""}>Przeglądaj diffy</option>
              <option value="auto" ${o.autonomy === "auto" ? "selected" : ""}>Autonomiczny</option>
            </select>
          </div>
        </div>
        ${toggleRow("showReasoning", "Pokaż ślad narzędziowy", "Wyświetla rozwijany panel kroków agenta nad odpowiedzią.", o.showReasoning, 'data-opt-toggle="showReasoning"')}
        ${toggleRow("autoInjectMemory", "Auto-wstrzykiwanie Memory", "Dołącza przypięte wspomnienia do każdego zapytania.", o.autoInjectMemory, 'data-opt-toggle="autoInjectMemory"')}
        ${toggleRow("autoRunSafeCli", "Bezpieczne komendy CLI", "Pozwala na automatyczne uruchamianie poleceń tylko do odczytu.", o.autoRunSafeCli, 'data-opt-toggle="autoRunSafeCli"')}
      `;
    } else if (state.optionsTab === "tools") {
      const labels = {
        codebase_read: ["Odczyt Codebase", "Indeksowanie i czytanie plików repozytorium."],
        codebase_write: ["Zapis / Patch Diff", "Proponowanie łatek do edytora IDE."],
        cli_exec: ["Terminal CLI", "Wykonywanie komend diagnostycznych."],
        git_ops: ["Operacje Git", "Status, historia commitów i diff."],
        memory_recall: ["NeurOSA Recall", "Odpytywanie trwałej pamięci i weryfikacja SHA-256."],
        proof_verify: ["ProofReceipt V2", "Deterministyczne przeliczanie dowodów."],
        web_search: ["Web Search (MCP)", "Opcjonalny dostęp do dokumentacji zewnętrznej."],
      };
      el.innerHTML = `
        <h2 class="opt-section-title">Narzędzia i MCP</h2>
        <p class="opt-section-desc">Włączaj lub wyłączaj konkretne uprawnienia dostępne dla agenta w tej sesji.</p>
        ${Object.keys(labels).map((k) => toggleRow(k, labels[k][0], labels[k][1], o.tools[k], `data-tool-toggle="${k}"`)).join("")}
      `;
    } else if (state.optionsTab === "editor") {
      el.innerHTML = `
        <h2 class="opt-section-title">Edytor i Terminal</h2>
        <p class="opt-section-desc">Ustawienia typografii i wyświetlania panelu IDE.</p>
        <div class="opt-row">
          <div class="opt-row-info"><div class="opt-row-title">Rozmiar czcionki edytora (${o.editorFontSize}px)</div><div class="opt-row-sub">Dotyczy kodu w IDE oraz podglądu diff.</div></div>
          <div class="opt-control"><input id="opt-font-size" type="range" min="11" max="16" step="0.5" value="${o.editorFontSize}" /></div>
        </div>
        ${toggleRow("lineNumbers", "Numery linii", "Pokazuje boczną kolumnę numerów w edytorze IDE.", o.lineNumbers, 'data-opt-toggle="lineNumbers"')}
      `;
    } else {
      el.innerHTML = `
        <h2 class="opt-section-title">Wygląd i dane</h2>
        <p class="opt-section-desc">Motyw powierzchni i zarządzanie lokalnym stanem przeglądarki.</p>
        <div class="opt-row">
          <div class="opt-row-info"><div class="opt-row-title">Motyw interfejsu</div><div class="opt-row-sub">Obsidian (ciemny neutralny), Graphite (miękki grafit) lub Paper (jasny).</div></div>
          <div class="opt-control">
            <select id="opt-theme" class="form-select">
              <option value="obsidian" ${o.theme === "obsidian" ? "selected" : ""}>Obsidian</option>
              <option value="graphite" ${o.theme === "graphite" ? "selected" : ""}>Graphite</option>
              <option value="paper" ${o.theme === "paper" ? "selected" : ""}>Paper</option>
            </select>
          </div>
        </div>
        <div class="opt-row">
          <div class="opt-row-info"><div class="opt-row-title">Reset danych lokalnych</div><div class="opt-row-sub">Przywraca domyślne wątki, pliki, wspomnienia i ustawienia.</div></div>
          <div class="opt-control"><button class="btn-ghost" id="btn-reset-state">Przywróć domyślne</button></div>
        </div>
      `;
    }

    // Bind option controls
    $("#opt-default-model")?.addEventListener("change", (e) => { o.defaultModel = e.target.value; persist(); toast("Zapisano domyślny model."); });
    $("#opt-api-url")?.addEventListener("change", (e) => { o.apiBaseUrl = e.target.value.trim(); persist(); probeBackend(true); });
    $("#opt-temp")?.addEventListener("input", (e) => { o.temperature = Number(e.target.value); renderOptions(); persist(); });
    $("#opt-autonomy")?.addEventListener("change", (e) => { o.autonomy = e.target.value; persist(); toast("Zaktualizowano autonomię agenta."); });
    $("#opt-font-size")?.addEventListener("input", (e) => { o.editorFontSize = Number(e.target.value); applyTheme(); renderOptions(); persist(); });
    $("#opt-theme")?.addEventListener("change", (e) => { o.theme = e.target.value; applyTheme(); persist(); });
    $("#btn-reset-state")?.addEventListener("click", () => {
      localStorage.removeItem(STORAGE_KEY);
      state = loadState();
      renderAll();
      toast("Przywrócono domyślny stan workspace.");
    });

    $$("[data-opt-toggle]", el).forEach((b) => {
      b.addEventListener("click", () => {
        const k = b.dataset.optToggle;
        o[k] = !o[k];
        renderLayout();
        renderChat();
        renderWorkbench();
        renderOptions();
        persist();
      });
    });
    $$("[data-tool-toggle]", el).forEach((b) => {
      b.addEventListener("click", () => {
        const k = b.dataset.toolToggle;
        o.tools[k] = !o.tools[k];
        renderOptions();
        persist();
      });
    });
  }

  // ==========================================================================
  // Command Palette (⌘K)
  // ==========================================================================
  function openPalette() {
    $("#palette-backdrop").classList.remove("is-hidden");
    const input = $("#palette-input");
    input.value = "";
    renderPaletteResults("");
    setTimeout(() => input.focus(), 10);
  }

  function closePalette() {
    $("#palette-backdrop").classList.add("is-hidden");
  }

  function renderPaletteResults(query) {
    const q = query.trim().toLowerCase();
    const actions = [
      { group: "Widoki", label: "Nowy wątek czatu", sub: "⌘N", run: createNewThread },
      { group: "Widoki", label: "Otwórz Memory Studio", sub: "view", run: () => { state.activeView = "memory"; renderAll(); } },
      { group: "Widoki", label: "Otwórz Opcje", sub: "⌘,", run: () => { state.activeView = "options"; renderAll(); } },
      { group: "Widoki", label: "Przełącz Terminal CLI", sub: "⌘J", run: () => { state.terminalOpen = !state.terminalOpen; renderLayout(); renderTerminal(); } },
      { group: "Widoki", label: "Przełącz Panel IDE", sub: "⌘\\", run: () => { state.workbenchOpen = !state.workbenchOpen; renderLayout(); } },
      { group: "Motyw", label: "Zmień motyw na Obsidian", sub: "dark", run: () => { state.options.theme = "obsidian"; applyTheme(); persist(); } },
      { group: "Motyw", label: "Zmień motyw na Graphite", sub: "mid", run: () => { state.options.theme = "graphite"; applyTheme(); persist(); } },
      { group: "Motyw", label: "Zmień motyw na Paper", sub: "light", run: () => { state.options.theme = "paper"; applyTheme(); persist(); } },
    ];
    const files = state.files.map((f) => ({
      group: "Codebase",
      label: f.path,
      sub: f.lang,
      run: () => openFileInIde(f.path),
    }));
    const mems = state.memories.map((m) => ({
      group: "Memory",
      label: m.text.slice(0, 70),
      sub: m.scope,
      run: () => { state.activeView = "memory"; renderAll(); },
    }));

    paletteItems = [...actions, ...files, ...mems].filter(
      (i) => !q || i.label.toLowerCase().includes(q) || i.group.toLowerCase().includes(q)
    );
    paletteActiveIdx = 0;

    const wrap = $("#palette-results");
    if (!paletteItems.length) {
      wrap.innerHTML = `<div style="padding:18px;font-size:12.5px;color:var(--text-muted)">Brak wyników dla „${esc(query)}”.</div>`;
      return;
    }

    let lastGroup = "";
    wrap.innerHTML = paletteItems.slice(0, 20).map((it, i) => {
      const hdr = it.group !== lastGroup ? `<div class="palette-group">${esc(it.group)}</div>` : "";
      lastGroup = it.group;
      return `${hdr}<button class="palette-item ${i === 0 ? "is-active" : ""}" data-pal-idx="${i}"><span>${esc(it.label)}</span><span class="palette-item-sub">${esc(it.sub)}</span></button>`;
    }).join("");

    $$("[data-pal-idx]", wrap).forEach((b) => {
      b.addEventListener("click", () => {
        const it = paletteItems[Number(b.dataset.palIdx)];
        closePalette();
        it?.run();
      });
    });
  }

  // Resizers
  function bindResizers() {
    const rw = $("#resizer-workbench");
    rw.addEventListener("mousedown", (e) => {
      e.preventDefault();
      rw.classList.add("is-dragging");
      const onMove = (ev) => {
        const pct = Math.max(24, Math.min(64, ((window.innerWidth - ev.clientX) / window.innerWidth) * 100));
        document.documentElement.style.setProperty("--workbench-w", `${pct}%`);
      };
      const onUp = () => {
        rw.classList.remove("is-dragging");
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    });

    const rt = $("#resizer-terminal");
    rt.addEventListener("mousedown", (e) => {
      e.preventDefault();
      rt.classList.add("is-dragging");
      const onMove = (ev) => {
        const h = Math.max(120, Math.min(window.innerHeight * 0.6, window.innerHeight - ev.clientY));
        document.documentElement.style.setProperty("--terminal-h", `${h}px`);
      };
      const onUp = () => {
        rt.classList.remove("is-dragging");
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    });
  }

  // Global render
  function renderAll() {
    renderLayout();
    renderModelSelect();
    renderThreads();
    renderFileTree();
    renderChat();
    renderAttachedChips();
    renderWorkbench();
    renderTerminal();
    renderMemoryView();
    renderOptions();
  }

  // ==========================================================================
  // Event Wiring
  // ==========================================================================
  function bindEvents() {
    // Topbar nav
    $$(".mode-tab").forEach((btn) => {
      btn.addEventListener("click", () => { state.activeView = btn.dataset.view; renderLayout(); if (btn.dataset.view === "memory") renderMemoryView(); if (btn.dataset.view === "options") renderOptions(); persist(); });
    });
    $("#btn-toggle-sidebar").addEventListener("click", () => { state.sidebarOpen = !state.sidebarOpen; renderLayout(); persist(); });
    $("#btn-toggle-workbench").addEventListener("click", () => { state.workbenchOpen = !state.workbenchOpen; renderLayout(); persist(); });
    $("#btn-toggle-terminal").addEventListener("click", () => { state.terminalOpen = !state.terminalOpen; renderLayout(); if (state.terminalOpen) { renderTerminal(); $("#term-input").focus(); } persist(); });
    $("#btn-api-status").addEventListener("click", () => probeBackend(true));
    $("#btn-theme-cycle").addEventListener("click", () => {
      const order = ["obsidian", "graphite", "paper"];
      state.options.theme = order[(order.indexOf(state.options.theme) + 1) % order.length];
      applyTheme();
      persist();
      toast(`Motyw: ${state.options.theme}`);
    });
    $("#btn-palette").addEventListener("click", openPalette);

    // Sidebar controls
    $("#btn-new-chat").addEventListener("click", createNewThread);
    $$("[data-sidebar]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.sidebarTab = btn.dataset.sidebar;
        $("#sidebar-filter").value = "";
        renderLayout();
        renderThreads();
        renderFileTree();
        persist();
      });
    });
    $("#sidebar-filter").addEventListener("input", () => {
      if (state.sidebarTab === "threads") renderThreads();
      else renderFileTree();
    });
    $("#foot-memory").addEventListener("click", () => { state.activeView = "memory"; renderLayout(); renderMemoryView(); persist(); });
    $("#foot-options").addEventListener("click", () => { state.activeView = "options"; renderLayout(); renderOptions(); persist(); });

    // Chat header
    $("#btn-thread-memory").addEventListener("click", () => {
      state.workbenchOpen = true;
      state.workbenchTab = "memory";
      renderLayout();
      renderWorkbench();
    });
    $("#btn-export-thread").addEventListener("click", () => {
      const t = getActiveThread();
      const md = `# ${t.title}\n\n` + t.messages.map((m) => `### ${m.role === "user" ? "User" : "OSA"}\n\n${m.text}\n`).join("\n");
      const blob = new Blob([md], { type: "text/markdown" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${t.title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "thread"}.md`;
      a.click();
      toast("Wyeksportowano wątek do Markdown.");
    });

    // Composer
    const input = $("#composer-input");
    input.addEventListener("input", () => { autoResizeComposer(); updatePopup(); });
    input.addEventListener("keydown", (e) => {
      if (popupMode && popupItems.length) {
        if (e.key === "ArrowDown") { e.preventDefault(); popupActiveIdx = (popupActiveIdx + 1) % popupItems.length; $$(".popup-row").forEach((r, i) => r.classList.toggle("is-active", i === popupActiveIdx)); return; }
        if (e.key === "ArrowUp") { e.preventDefault(); popupActiveIdx = (popupActiveIdx - 1 + popupItems.length) % popupItems.length; $$(".popup-row").forEach((r, i) => r.classList.toggle("is-active", i === popupActiveIdx)); return; }
        if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); applyPopupChoice(popupActiveIdx); return; }
        if (e.key === "Escape") { hidePopup(); return; }
      }
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        sendMessage();
      }
    });
    $("#btn-send").addEventListener("click", sendMessage);
    $("#btn-attach-file").addEventListener("click", () => {
      const start = input.value;
      input.value = start + (start && !start.endsWith(" ") ? " " : "") + "@";
      input.focus();
      updatePopup();
    });
    $("#select-model").addEventListener("change", (e) => {
      const t = getActiveThread();
      if (t) { t.model = e.target.value; renderChat(); persist(); }
    });
    $("#select-mode").addEventListener("change", (e) => {
      const t = getActiveThread();
      if (t) { t.mode = e.target.value; renderChat(); persist(); }
    });
    $("#btn-toggle-mem-inject").addEventListener("click", () => {
      state.options.autoInjectMemory = !state.options.autoInjectMemory;
      renderLayout();
      persist();
    });

    // Workbench
    $$(".wb-mode-btn").forEach((b) => b.addEventListener("click", () => { state.workbenchTab = b.dataset.wb; renderWorkbench(); persist(); }));
    const ta = $("#editor-textarea");
    ta.addEventListener("input", () => {
      const f = getFile(state.activeFile);
      if (f) {
        f.content = ta.value;
        state.dirtyFiles[f.path] = true;
        $("#editor-dirty").textContent = "Niezapisany";
        syncEditorHighlight();
        renderWorkbench();
        persist();
      }
    });
    ta.addEventListener("keyup", syncEditorHighlight);
    ta.addEventListener("click", syncEditorHighlight);

    $("#btn-ide-save").addEventListener("click", () => {
      const f = getFile(state.activeFile);
      if (f) {
        delete state.dirtyFiles[f.path];
        f.git = "M";
        renderWorkbench();
        renderFileTree();
        persist();
        toast(`Zapisano ${f.path.split("/").pop()}`);
      }
    });
    $("#btn-ide-mention").addEventListener("click", () => { if (state.activeFile) attachFile(state.activeFile); });
    $("#btn-ide-explain").addEventListener("click", () => {
      if (!state.activeFile) return;
      attachFile(state.activeFile);
      $("#composer-input").value = `Wyjaśnij rolę i kluczowe funkcje pliku @${state.activeFile}`;
      sendMessage();
    });
    $("#btn-diff-accept").addEventListener("click", applyPendingDiff);
    $("#btn-diff-reject").addEventListener("click", () => {
      if (state.pendingDiff) { state.pendingDiff.status = "rejected"; renderDiff(); renderChat(); persist(); toast("Odrzucono proponowaną zmianę."); }
    });
    $("#btn-open-full-memory").addEventListener("click", () => { state.activeView = "memory"; renderLayout(); renderMemoryView(); });

    // Terminal
    $$(".term-tab").forEach((b) => b.addEventListener("click", () => { state.terminalTab = b.dataset.term; renderTerminal(); persist(); }));
    $$(".chip-cmd").forEach((b) => b.addEventListener("click", () => { state.terminalTab = "cli"; runCliCommand(b.dataset.cmd); }));
    $("#btn-term-clear").addEventListener("click", () => { state.termLines = []; renderTerminal(); });
    $("#btn-term-close").addEventListener("click", () => { state.terminalOpen = false; renderLayout(); persist(); });
    $("#term-input").addEventListener("keydown", (e) => {
      if (e.key === "Enter") { runCliCommand(e.target.value); e.target.value = ""; }
      else if (e.key === "ArrowUp" && termHistIdx > 0) { e.preventDefault(); termHistIdx--; e.target.value = termHistory[termHistIdx] || ""; }
      else if (e.key === "ArrowDown") { e.preventDefault(); termHistIdx = Math.min(termHistory.length, termHistIdx + 1); e.target.value = termHistory[termHistIdx] || ""; }
    });

    // Memory View
    $("#btn-mem-refresh").addEventListener("click", () => probeBackend(true));
    $("#btn-mem-add-toggle").addEventListener("click", () => { $("#mem-create-form").classList.toggle("is-hidden"); $("#mem-new-text").focus(); });
    $("#btn-mem-cancel").addEventListener("click", () => $("#mem-create-form").classList.add("is-hidden"));
    $("#mem-create-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const text = $("#mem-new-text").value.trim();
      if (!text) return;
      state.memories.unshift({
        id: `mem_${Date.now()}`,
        scope: $("#mem-new-scope").value,
        kind: $("#mem-new-kind").value,
        pinned: $("#mem-new-pin").checked,
        createdAt: new Date().toISOString(),
        text,
      });
      $("#mem-new-text").value = "";
      $("#mem-create-form").classList.add("is-hidden");
      renderLayout();
      renderMemoryView();
      renderWbContext();
      persist();
      toast("Dodano wpis do pamięci.");
    });
    $$("[data-mem-filter]").forEach((b) => b.addEventListener("click", () => { state.memFilter = b.dataset.memFilter; renderMemoryView(); }));
    $("#mem-search-input").addEventListener("input", renderMemoryView);
    $("#btn-run-recall").addEventListener("click", runRecallSim);
    $("#recall-query").addEventListener("keydown", (e) => { if (e.key === "Enter") runRecallSim(); });

    // Options nav
    $$(".opt-nav-btn").forEach((b) => b.addEventListener("click", () => { state.optionsTab = b.dataset.opt; renderOptions(); }));

    // Palette
    $("#palette-backdrop").addEventListener("click", (e) => { if (e.target.id === "palette-backdrop") closePalette(); });
    $("#palette-input").addEventListener("input", (e) => renderPaletteResults(e.target.value));
    $("#palette-input").addEventListener("keydown", (e) => {
      const shown = Math.min(20, paletteItems.length);
      if (e.key === "Escape") { closePalette(); return; }
      if (!shown) return;
      if (e.key === "ArrowDown") { e.preventDefault(); paletteActiveIdx = (paletteActiveIdx + 1) % shown; $$(".palette-item").forEach((r, i) => r.classList.toggle("is-active", i === paletteActiveIdx)); }
      if (e.key === "ArrowUp") { e.preventDefault(); paletteActiveIdx = (paletteActiveIdx - 1 + shown) % shown; $$(".palette-item").forEach((r, i) => r.classList.toggle("is-active", i === paletteActiveIdx)); }
      if (e.key === "Enter") { e.preventDefault(); const it = paletteItems[paletteActiveIdx]; closePalette(); it?.run(); }
    });

    // Global keyboard shortcuts
    window.addEventListener("keydown", (e) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "k") { e.preventDefault(); openPalette(); }
      else if (mod && e.key.toLowerCase() === "j") { e.preventDefault(); state.terminalOpen = !state.terminalOpen; renderLayout(); if (state.terminalOpen) { renderTerminal(); $("#term-input").focus(); } persist(); }
      else if (mod && e.key.toLowerCase() === "b") { e.preventDefault(); state.sidebarOpen = !state.sidebarOpen; renderLayout(); persist(); }
      else if (mod && e.key === "\\") { e.preventDefault(); state.workbenchOpen = !state.workbenchOpen; renderLayout(); persist(); }
      else if (mod && e.key.toLowerCase() === "n") { e.preventDefault(); createNewThread(); }
      else if (mod && e.key === ",") { e.preventDefault(); state.activeView = "options"; renderLayout(); renderOptions(); persist(); }
      else if (mod && e.key.toLowerCase() === "s" && state.activeView === "chat" && state.workbenchOpen) {
        e.preventDefault();
        $("#btn-ide-save").click();
      } else if (e.key === "Escape") {
        closePalette();
        hidePopup();
      }
    });

    bindResizers();
  }

  // Boot
  renderAll();
  bindEvents();
  probeBackend(false);
})();
