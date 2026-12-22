// Rejestr kontraktu v0 (OSA-CONTRACT-REGISTRY/0.1): publiczne paszporty
// Osmana/Researchera/Reviewera, łańcuch receiptów prev_receipt_hash,
// evidence i polityka READ_ONLY. Dane i walidacja żyją server-side —
// każdy odczyt przelicza hashe i podpisy Ed25519; import podmienionego
// bundle kończy się FAIL bez zapisu. Backup/recovery, NeurOSA i anchor
// tego kontraktu: GATED.
import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import {
  ArrowDown,
  ArrowLeft,
  Check,
  Copy,
  Fingerprint,
  Lock,
  RefreshCw,
  ShieldCheck,
  Upload,
  X,
} from "lucide-react";
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";
import { MascotActivityRow } from "./Mascot";

const FIELDS = actionFields<typeof Actions>();

type Registry = ApiResponse<typeof api, "getContractRegistry">;
type Check = Registry["checks"][number];

function Chip({ label, tone }: { label: string; tone: "ok" | "warn" | "bad" }) {
  const color =
    tone === "ok" ? "var(--working)" : tone === "warn" ? "var(--soon)" : "var(--broken)";
  return (
    <span
      className="mono shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide"
      style={{ color, border: `1px solid ${color}` }}
    >
      {label}
    </span>
  );
}

function Card({ children }: { children: ReactNode }) {
  return (
    <div
      className="overflow-hidden rounded-[28px] px-5 py-4"
      style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
    >
      {children}
    </div>
  );
}

function SectionLabel({ children }: { children: ReactNode }) {
  return <h2 className="px-2 pt-6 pb-2 text-[15px] font-extrabold text-[var(--dim)]">{children}</h2>;
}

function shortHash(h: string): string {
  return h.length > 22 ? `${h.slice(0, 10)}…${h.slice(-6)}` : h;
}

function fmtTime(iso: string): string {
  return new Date(iso).toLocaleString("pl-PL", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function CopyBtn({ label, text, onCopied }: { label: string; text: string; onCopied: (msg: string) => void }) {
  return (
    <button
      type="button"
      aria-label={`Kopiuj ${label}`}
      onClick={() => {
        void navigator.clipboard
          .writeText(text)
          .then(() => onCopied(`Skopiowano ${label}.`))
          .catch(() => onCopied("Kopiowanie niedostępne w tej przeglądarce."));
      }}
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
      style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
    >
      <Copy size={15} />
    </button>
  );
}

function HashRow({
  label,
  value,
  onCopied,
}: {
  label: string;
  value: string;
  onCopied: (msg: string) => void;
}) {
  return (
    <div className="flex items-center gap-2 py-1">
      <span className="w-24 shrink-0 text-[12px] font-bold text-[var(--dim)]">{label}</span>
      <span className="mono min-w-0 flex-1 truncate text-[12px]">{shortHash(value)}</span>
      <CopyBtn label={label} text={value} onCopied={onCopied} />
    </div>
  );
}

function CheckList({ checks }: { checks: Check[] }) {
  return (
    <div>
      {checks.map((c) => (
        <div
          key={c.name}
          className="flex items-start gap-3 py-2"
          style={{ borderBottom: "1px solid var(--border)" }}
        >
          <span
            className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
            style={{
              color: c.ok ? "var(--working)" : "var(--broken)",
              border: `1px solid ${c.ok ? "var(--working)" : "var(--broken)"}`,
            }}
            aria-hidden
          >
            {c.ok ? <Check size={14} /> : <X size={14} />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] leading-snug font-extrabold">
              {c.ok ? "PASS" : "FAIL"} · {c.name}
            </span>
            <span className="mono block text-[12px] break-all text-[var(--dim)]">{c.detail}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

export function ContractRegistryScreen({ onBack }: { onBack: () => void }) {
  const queryClient = useQueryClient();
  const registry = useQuery({
    queryKey: ["contract-registry"],
    queryFn: () => api.getContractRegistry({}),
  });
  const [bundleJson, setBundleJson] = useState("");
  const [gate, setGate] = useState(false);
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const [importResult, setImportResult] = useState<{ ok: boolean; detail: string; checks: Check[] } | null>(null);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);

  const importBundle = useMutation({
    mutationFn: () => api.importContractRegistry({ json: bundleJson.trim(), gateApproved: true }),
    onSuccess: (r) => {
      setImportResult({ ok: r.ok, detail: r.detail, checks: r.checks });
      setNotice(r.detail);
      if (r.ok) {
        setBundleJson("");
        setGate(false);
      }
      void queryClient.invalidateQueries({ queryKey: ["contract-registry"] });
    },
    onError: (e) => setNotice(e instanceof Error ? e.message : "Import nie wyszedł. Spróbuj jeszcze raz."),
  });

  const data = registry.data;
  const statusChip =
    data?.status === "working" ? (
      <Chip label="WORKING" tone="ok" />
    ) : data?.status === "fail" ? (
      <Chip label="FAIL" tone="bad" />
    ) : (
      <Chip label="PUSTY" tone="warn" />
    );
  const nameOf = (agentId: string) =>
    data?.passports.find((p) => p.agentId === agentId)?.name ?? agentId;

  return (
    <div className="pb-4">
      <div className="flex items-center gap-4 pt-2 pb-4">
        <button
          type="button"
          aria-label="Wróć"
          onClick={onBack}
          className="flex h-12 w-12 items-center justify-center rounded-full"
          style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
        >
          <ArrowLeft size={22} />
        </button>
        <h1 className="flex-1 text-2xl font-extrabold">Rejestr kontraktu v0</h1>
        {statusChip}
      </div>

      {(registry.isFetching || importBundle.isPending) && (
        <MascotActivityRow
          state="verifying"
          activity={importBundle.isPending ? "Waliduję bundle kontraktu…" : "Przeliczam hashe i podpisy rejestru…"}
        />
      )}

      {notice && (
        <p role="status" className="px-2 pb-3 text-[15px] font-bold break-words">
          {notice}
        </p>
      )}

      {registry.isPending ? (
        <p className="px-2 pt-6 text-[var(--dim)]">Ładuję rejestr kontraktu…</p>
      ) : registry.error || !data ? (
        <Card>
          <p className="font-extrabold">Nie udało się wczytać rejestru.</p>
          <p className="pt-1 text-sm text-[var(--dim)]">
            {registry.error ? String(registry.error) : "Brak danych."}
          </p>
          <button
            type="button"
            onClick={() => void registry.refetch()}
            className="mt-4 rounded-full px-5 py-2.5 font-extrabold text-[var(--on-accent)]"
            style={{ background: "var(--accent)" }}
          >
            Spróbuj jeszcze raz
          </button>
        </Card>
      ) : (
        <>
          <Card>
            <div className="flex items-start gap-3">
              <span className="flex w-8 shrink-0 justify-center pt-0.5" aria-hidden>
                <Fingerprint size={26} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[16px] leading-snug font-extrabold">
                  OSA-CONTRACT-REGISTRY/0.1
                  {data.ownerId ? ` · właściciel ${data.ownerId}` : ""}
                </p>
                <p className="pt-1 text-sm leading-snug font-semibold text-[var(--dim)]">{data.detail}</p>
                <p className="pt-2 text-[13px] font-bold text-[var(--dim)]">
                  {data.generatedAt ? `Bundle wygenerowany ${fmtTime(data.generatedAt)}` : "Brak bundle"}
                  {data.importedAt ? ` · zaimportowany ${fmtTime(data.importedAt)}` : ""}
                  {checkedAt ? ` · rewalidacja ${checkedAt}` : ""}
                </p>
              </div>
            </div>
            <button
              type="button"
              aria-label="Zweryfikuj rejestr jeszcze raz"
              onClick={() => {
                void registry.refetch().then(() =>
                  setCheckedAt(new Date().toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit", second: "2-digit" })),
                );
              }}
              className="mt-4 flex items-center gap-2 rounded-full px-5 py-2.5 font-extrabold"
              style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
            >
              <RefreshCw size={17} /> Zweryfikuj jeszcze raz
            </button>
          </Card>

          {data.passports.length > 0 && (
            <>
              <SectionLabel>Paszporty agentów · tożsamość Ed25519</SectionLabel>
              <div className="flex flex-col gap-3">
                {data.passports.map((p) => (
                  <Card key={p.agentId}>
                    <div className="flex items-center gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[17px] font-extrabold">{p.name}</p>
                        <p className="text-sm font-semibold text-[var(--dim)]">
                          {p.role} · {p.agentId}
                        </p>
                      </div>
                      <Chip label={p.status} tone={p.status === "ACTIVE" ? "ok" : "warn"} />
                    </div>
                    <div className="pt-2">
                      <HashRow label="key_id" value={p.keyId} onCopied={setNotice} />
                      <HashRow label="klucz publ." value={p.publicKey} onCopied={setNotice} />
                    </div>
                    <p className="pt-1 text-[13px] font-semibold text-[var(--dim)]">
                      Tożsamość od {fmtTime(p.identityCreatedAt)} · polityka {p.policyRef}
                    </p>
                    <div className="flex flex-wrap gap-1.5 pt-3">
                      {p.capabilities.map((c) => (
                        <span
                          key={c}
                          className="mono rounded-full px-2.5 py-1 text-[11px] font-bold"
                          style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
                        >
                          {c}
                        </span>
                      ))}
                      {p.limitations.map((c) => (
                        <span
                          key={c}
                          className="mono rounded-full px-2.5 py-1 text-[11px] font-bold text-[var(--dim)]"
                          style={{ border: "1px solid var(--border)" }}
                        >
                          {c}
                        </span>
                      ))}
                    </div>
                    {p.previousKeys.length > 0 ? (
                      <div className="pt-3">
                        <p className="text-[13px] font-extrabold text-[var(--dim)]">Klucze wycofane</p>
                        {p.previousKeys.map((k) => (
                          <div key={k.keyId} className="flex items-center gap-2 py-1">
                            <span className="mono min-w-0 flex-1 truncate text-[13px]">{k.keyId}</span>
                            <Chip label={k.status} tone="warn" />
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="pt-3 text-[13px] font-semibold text-[var(--dim)]">
                        Brak rotacji — zero kluczy RETIRED.
                      </p>
                    )}
                  </Card>
                ))}
              </div>
            </>
          )}

          {data.receipts.length > 0 && (
            <>
              <SectionLabel>Łańcuch receiptów kontraktu</SectionLabel>
              <div className="flex flex-col items-stretch">
                {data.receipts.map((r, i) => (
                  <div key={r.receiptId} className="flex flex-col items-stretch">
                    {i > 0 && (
                      <div className="flex flex-col items-center py-1.5" aria-hidden>
                        <ArrowDown size={20} className="text-[var(--dim)]" />
                        <span className="mono text-[11px] font-bold text-[var(--dim)]">
                          prev_receipt_hash {r.prevReceiptHash ? shortHash(r.prevReceiptHash) : "—"}
                        </span>
                      </div>
                    )}
                    <Card>
                      <div className="flex items-center gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="mono truncate text-[17px] font-extrabold">{r.receiptId}</p>
                          <p className="text-sm font-semibold text-[var(--dim)]">
                            task {r.taskId} · {nameOf(r.orchestratorAgentId)} →{" "}
                            {r.workerAgentIds.map(nameOf).join(", ")}
                          </p>
                        </div>
                        <Chip
                          label={r.verification}
                          tone={r.verification === "PASS" ? "ok" : "bad"}
                        />
                      </div>
                      <p className="flex items-center gap-2 pt-2 text-sm font-bold">
                        <ShieldCheck
                          size={17}
                          style={{ color: r.signatureValid ? "var(--working)" : "var(--broken)" }}
                          aria-hidden
                        />
                        {r.signatureValid
                          ? `Podpis Ed25519 zweryfikowany (${r.signerKeyId ?? ""})`
                          : "Podpis Ed25519 NIE przechodzi weryfikacji"}
                      </p>
                      <div className="pt-1">
                        <HashRow label="receipt hash" value={r.receiptHash} onCopied={setNotice} />
                        <HashRow label="policy_hash" value={r.policyHash} onCopied={setNotice} />
                        <HashRow label="output_hash" value={r.outputHash} onCopied={setNotice} />
                        <HashRow label="Merkle root" value={r.merkleRoot} onCopied={setNotice} />
                        {r.prevReceiptId && (
                          <HashRow
                            label={`prev ${r.prevReceiptId}`}
                            value={r.prevReceiptHash ?? ""}
                            onCopied={setNotice}
                          />
                        )}
                      </div>
                      <p className="pt-1 text-[13px] font-semibold text-[var(--dim)]">
                        {fmtTime(r.finishedAt)} · koszt {r.costUsd} USD · human gate: {r.humanDecision} ·
                        evidence {r.evidenceIds.join(", ")}
                      </p>
                      {r.unknowns.length > 0 && (
                        <ul className="pt-2">
                          {r.unknowns.map((u) => (
                            <li key={u} className="text-[13px] leading-snug font-semibold text-[var(--dim)]">
                              UNKNOWN/GATED: {u}
                            </li>
                          ))}
                        </ul>
                      )}
                    </Card>
                  </div>
                ))}
              </div>
            </>
          )}

          {data.evidence.length > 0 && (
            <>
              <SectionLabel>Evidence w bundle</SectionLabel>
              <div className="flex flex-col gap-3">
                {data.evidence.map((e) => {
                  const passed = e.checks.filter((c) => c.result === "PASS").length;
                  return (
                    <Card key={e.evidenceId}>
                      <div className="flex items-center gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="mono truncate text-[16px] font-extrabold">{e.evidenceId}</p>
                          <p className="text-sm font-semibold text-[var(--dim)]">
                            {nameOf(e.createdBy)} · {e.type} · task {e.taskId}
                          </p>
                        </div>
                        <Chip
                          label={`${passed}/${e.checks.length} PASS`}
                          tone={passed === e.checks.length ? "ok" : "bad"}
                        />
                      </div>
                      <p className="flex items-center gap-2 pt-2 text-sm font-bold">
                        <ShieldCheck
                          size={17}
                          style={{ color: e.signatureValid ? "var(--working)" : "var(--broken)" }}
                          aria-hidden
                        />
                        {e.signatureValid
                          ? `Podpis autora zweryfikowany (${e.signerKeyId ?? ""})`
                          : "Podpis autora NIE przechodzi weryfikacji"}
                      </p>
                      <HashRow label="evidence hash" value={e.hash} onCopied={setNotice} />
                      <details className="pt-2">
                        <summary className="cursor-pointer text-sm font-extrabold">
                          Checki i twierdzenia evidence
                        </summary>
                        <div className="pt-2">
                          {e.checks.map((c) => (
                            <p key={c.name} className="py-1 text-[13px] leading-snug font-semibold">
                              <span style={{ color: c.result === "PASS" ? "var(--working)" : "var(--broken)" }}>
                                {c.result}
                              </span>{" "}
                              {c.name}
                              {c.detail ? <span className="mono block break-all text-[var(--dim)]">{c.detail}</span> : null}
                            </p>
                          ))}
                          {e.claims.map((c) => (
                            <p key={c} className="py-1 text-[13px] leading-snug font-semibold text-[var(--dim)]">
                              {c}
                            </p>
                          ))}
                        </div>
                      </details>
                    </Card>
                  );
                })}
              </div>
              <p className="px-2 pt-2 text-[13px] font-semibold text-[var(--dim)]">
                Evidence pierwszego receiptu nie ma w bundle — dla niego rejestr weryfikuje format
                hashy zapisanych w receipcie, nie treść evidence.
              </p>
            </>
          )}

          {data.policy && (
            <>
              <SectionLabel>Polityka kontraktu</SectionLabel>
              <Card>
                <p className="mono text-[16px] font-extrabold">
                  {data.policy.policyId} · v{data.policy.version}
                </p>
                <HashRow label="policy hash" value={data.policy.hash} onCopied={setNotice} />
                <p className="pt-1 text-sm leading-snug font-semibold text-[var(--dim)]">
                  Dozwolone: {data.policy.allowedTools.join(", ")}. Zakazane:{" "}
                  {data.policy.deniedTools.join(", ")}. Budżet maks. {data.policy.maxCostUsd} USD,
                  human gate: {data.policy.humanGate.join(", ")}, zapis pamięci: {data.policy.memoryWrite}.
                </p>
              </Card>
            </>
          )}

          {data.checks.length > 0 && (
            <>
              <SectionLabel>Walidacja serwerowa przy odczycie</SectionLabel>
              <Card>
                <CheckList checks={data.checks} />
              </Card>
            </>
          )}

          <SectionLabel>Bramki kontraktu</SectionLabel>
          <Card>
            {data.gated.map((g) => (
              <p key={g} className="flex items-start gap-2.5 py-1.5 text-sm leading-snug font-semibold">
                <Lock size={16} className="mt-0.5 shrink-0 text-[var(--soon)]" aria-hidden />
                <span>{g}</span>
              </p>
            ))}
          </Card>
        </>
      )}

      <SectionLabel>Import publicznego bundle</SectionLabel>
      <Card>
        <p className="text-sm leading-snug font-semibold text-[var(--dim)]">
          Wklej bundle OSA-CONTRACT-REGISTRY/0.1 (paszporty publiczne, receipti, evidence, polityka).
          Serwer przeliczy hashe i podpisy przed zapisem — podmieniony receipt kończy się FAIL
          i poprzedni rejestr zostaje bez zmian. Kluczy prywatnych tu nie wklejaj; bundle z kluczem
          prywatnym jest odrzucany.
        </p>
        <label className="block pt-4 text-sm font-extrabold" htmlFor="contract-bundle-json">
          Bundle JSON rejestru kontraktu
        </label>
        <textarea
          id="contract-bundle-json"
          {...FIELDS.importContractRegistry.json}
          value={bundleJson}
          onChange={(e) => setBundleJson(e.target.value)}
          rows={7}
          placeholder='{"contract":"OSA-CONTRACT-REGISTRY/0.1", …}'
          className="mono mt-2 w-full rounded-3xl px-4 py-3 text-[13px]"
          style={{ background: "var(--surface-2)", border: "1px solid var(--border)", color: "var(--text)" }}
        />
        <label className="flex items-start gap-3 pt-4 text-sm leading-snug font-bold">
          <input
            type="checkbox"
            checked={gate}
            onChange={(e) => setGate(e.target.checked)}
            className="mt-0.5 h-5 w-5 shrink-0"
          />
          <span>
            Gate człowieka: zatwierdzam import tego bundle do rejestru kontraktu. Rozumiem, że zapis
            nastąpi tylko po walidacji PASS.
          </span>
        </label>
        {formError && (
          <p role="alert" className="pt-3 text-sm font-extrabold" style={{ color: "var(--broken)" }}>
            {formError}
          </p>
        )}
        <button
          type="button"
          aria-label="Importuj bundle rejestru kontraktu"
          disabled={importBundle.isPending}
          onClick={() => {
            if (!bundleJson.trim()) {
              setFormError("Wklej najpierw bundle JSON rejestru kontraktu.");
              return;
            }
            if (!gate) {
              setFormError("Zaznacz gate człowieka, żeby zaimportować bundle.");
              return;
            }
            setFormError("");
            importBundle.mutate();
          }}
          className="mt-4 flex items-center gap-2 rounded-full px-6 py-3 font-extrabold text-[var(--on-accent)] disabled:opacity-50"
          style={{ background: "var(--accent)" }}
        >
          <Upload size={18} /> {importBundle.isPending ? "Waliduję…" : "Importuj po walidacji"}
        </button>
        {importResult && (
          <div className="pt-4">
            <p className="flex items-center gap-2 font-extrabold">
              {importResult.ok ? (
                <Check size={18} style={{ color: "var(--working)" }} aria-hidden />
              ) : (
                <X size={18} style={{ color: "var(--broken)" }} aria-hidden />
              )}
              {importResult.detail}
            </p>
            <CheckList checks={importResult.checks} />
          </div>
        )}
      </Card>
    </div>
  );
}
