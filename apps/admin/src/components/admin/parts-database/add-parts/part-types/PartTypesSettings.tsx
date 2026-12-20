import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, useEffect } from "react";
import { Btn, Dialog, FIELD, NotAllowed } from "../../kit/pdbKit";
import { toast } from "sonner";
import { fetchSpecKeys } from "../../partsDatabaseApi";
import {
  decidePartTypeRequest,
  fetchPartTypeRequests,
  fetchSelfServePartTypes,
  upsertPartType,
} from "../addPartsApi";
import type { FitMode } from "../addPartsTypes";
import { groupPartTypesByArea, fitModeLabel, positionSchemeLabel } from "../addPartsShared";
import { PartsButton } from "../../PartsButton";
import { listTemplates } from "../../../part-pictures/partPicturesApi";
import { SortedByRoam } from "../../../research-engine/SortedByRoam";
import { LearnedFromYou } from "../../../research-engine/LearnedFromYou";
import { useAuth } from "../../../../auth/AuthContext";

/** S2 (docs/part-type-learning-audit.md): every part type sits in a part group — required, no default. */
function PartGroupPicker({ value, onChange, groups, testId }: { value: string; onChange: (id: string) => void; groups: Array<{ id: string; name: string; pictures: boolean }>; testId: string }) {
  return (
    <label className="flex flex-col gap-1 text-[13px] font-semibold">
      Part group
      <select className="min-h-[44px] px-3 rounded-lg bg-[var(--pdb-solid)] border border-[var(--pdb-border)]" value={value} onChange={(e) => onChange(e.target.value)} data-testid={testId}>
        <option value="">Choose a part group</option>
        {groups.map((g) => (
          <option key={g.id} value={g.id}>{g.pictures ? g.name : `${g.name} — no picture`}</option>
        ))}
      </select>
      <span className="text-[14px] text-[var(--pdb-muted)]">Every part type sits in a part group. Its pictures use that group&apos;s materials.</span>
    </label>
  );
}

type SpecFieldDraft = {
  specKey: string;
  label: string;
  unit: string;
  dataType: string;
  required: boolean;
  example: string;
};

const emptySpecField = (): SpecFieldDraft => ({
  specKey: "",
  label: "",
  unit: "",
  dataType: "text",
  required: false,
  example: "",
});

export function PartTypesSettings({ owner, onClose, fullPage }: { owner: boolean; onClose: () => void; fullPage?: boolean }) {
  const qc = useQueryClient();
  const { session } = useAuth();
  const types = useQuery({ queryKey: ["self-serve-part-types-owner"], queryFn: fetchSelfServePartTypes });
  const requests = useQuery({ queryKey: ["part-type-requests"], queryFn: () => fetchPartTypeRequests("pending"), enabled: owner });
  const specKeys = useQuery({ queryKey: ["spec-keys"], queryFn: fetchSpecKeys, enabled: owner });
  const partGroups = useQuery({
    queryKey: ["part-picture-templates", "groups"],
    queryFn: async () => (await listTemplates()).map((t) => ({ id: t.catalogGroupId, name: t.name, pictures: t.enabled })).sort((a, b) => a.name.localeCompare(b.name)),
    enabled: owner,
  });
  const [reqCreateAreaId, setReqCreateAreaId] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [name, setName] = useState("");
  const [opCode, setOpCode] = useState("");
  const [areaId, setAreaId] = useState("");
  const [defaultFitMode, setDefaultFitMode] = useState<FitMode>("specific");
  const [specFields, setSpecFields] = useState<SpecFieldDraft[]>([]);
  const [selectedTypeId, setSelectedTypeId] = useState<string | null>(null);
  const selectedType = (types.data ?? []).find((t) => t.id === selectedTypeId) ?? null;
  const [editName, setEditName] = useState("");
  const [editOpCode, setEditOpCode] = useState("");
  const [editFitMode, setEditFitMode] = useState<FitMode>("specific");
  const [editPositionScheme, setEditPositionScheme] = useState("axle");
  const [editHint, setEditHint] = useState("");
  const [editSpecFields, setEditSpecFields] = useState<SpecFieldDraft[]>([]);
  const [requestCreateId, setRequestCreateId] = useState<string | null>(null);
  const [reqCreateName, setReqCreateName] = useState("");
  const [reqCreateOpCode, setReqCreateOpCode] = useState("");
  const [reqCreateFitMode, setReqCreateFitMode] = useState<FitMode>("specific");
  const [reqCreateSpecFields, setReqCreateSpecFields] = useState<SpecFieldDraft[]>([]);
  const [declineTarget, setDeclineTarget] = useState<{ id: string; name: string } | null>(null);
  const [declineReason, setDeclineReason] = useState("");
  const [declineBusy, setDeclineBusy] = useState(false);

  async function confirmDecline() {
    if (!declineTarget || !declineReason.trim() || declineBusy) return;
    setDeclineBusy(true);
    try {
      await decidePartTypeRequest(declineTarget.id, { action: "decline", declineReason: declineReason.trim() });
      toast.success("Request declined");
      setDeclineTarget(null);
      void requests.refetch();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't decline. Try again.");
    } finally {
      setDeclineBusy(false);
    }
  }

  function loadTypeIntoEditor(t: NonNullable<typeof selectedType>) {
    setEditName(t.name);
    setEditOpCode(t.opCode ?? "");
    setEditFitMode(t.defaultFitMode as FitMode);
    setEditPositionScheme(t.positionScheme ?? "none");
    setEditHint(t.editorHint ?? "");
    setEditSpecFields(
      (t.specFields ?? []).map((f) => ({
        specKey: f.specKey,
        label: f.label ?? "",
        unit: f.unit ?? "",
        dataType: f.dataType ?? "text",
        required: Boolean(f.required),
        example: f.example ?? "",
      })),
    );
  }

  function updateEditSpecField(index: number, patch: Partial<SpecFieldDraft>) {
    setEditSpecFields((rows) => rows.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  }

  // F-16: every hook runs before the owner-only early return.
  useEffect(() => {
    const t = (types.data ?? []).find((x) => x.id === selectedTypeId);
    if (t) loadTypeIntoEditor(t);
  }, [selectedTypeId, types.data]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!owner) {
    return (
      <div className="pdb fixed inset-0 z-40 flex items-center justify-center bg-[var(--pdb-overlay)] p-6">
        <div className="max-w-md rounded-[24px] bg-[var(--pdb-solid)] p-6"><NotAllowed onBack={onClose} /></div>
      </div>
    );
  }

  function updateSpecField(index: number, patch: Partial<SpecFieldDraft>) {
    setSpecFields((rows) => rows.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  }

  const POSITION_SCHEMES = [
    "none",
    "axle",
    "axle_inner_outer",
    "four_corners",
    "driver_passenger_rear",
    "low_high_beam",
    "front_rear_side",
    "before_after_catalyst",
  ] as const;

  return (
    <div className={fullPage ? "  w-full max-w-[1520px] mx-auto py-6 " : "fixed inset-0 z-40 flex items-start justify-center bg-[var(--pdb-overlay)] p-6 overflow-y-auto  "}>
      <div className={fullPage ? "flex flex-col gap-6" : "w-full max-w-4xl bg-[var(--pdb-solid)] rounded-2xl border border-[var(--pdb-border)] shadow-xl p-6 my-8"}>
        {fullPage ? (
          <div className="col-span-full flex flex-col gap-2 mb-4">
            <h1 className="pdb-head text-[26px] font-bold  text-[var(--pdb-text)]">Part types</h1>
            <p className="text-[14px] text-[var(--pdb-muted)]">The kinds of parts Roam knows, where each one goes on the car, and the sizes to record.</p>
          </div>
        ) : null}
        <div className={fullPage ? "grid lg:grid-cols-[1fr_1.1fr] gap-8" : ""}>
        <div className="flex items-center justify-between mb-4 col-span-full">
          {!fullPage ? <h2 className="pdb-head text-[24px] font-bold  text-[var(--pdb-text)]">Part types</h2> : null}
          <div className="flex gap-2">
            <button
              type="button"
              className="parts-btn parts-btn--primary"
              onClick={() => {
                setFormOpen(true);
                setSpecFields(defaultFitMode === "spec" ? [emptySpecField()] : []);
              }}
            >
              Create part type
            </button>
            <button type="button" className="parts-btn parts-btn--secondary" onClick={onClose}>Close</button>
          </div>
        </div>
        {formOpen ? (
          <div className="mb-4 p-4 rounded-xl border border-[var(--pdb-border)] flex flex-col gap-4 bg-[var(--pdb-raised)]">
            <input className="h-10 px-3 rounded-lg border border-[var(--pdb-border)] bg-[var(--pdb-solid)]" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
            <input className="h-10 px-3 rounded-lg border border-[var(--pdb-border)] bg-[var(--pdb-solid)]" placeholder="Op code e.g. BRK-PADS" value={opCode} onChange={(e) => setOpCode(e.target.value)} />
            <PartGroupPicker value={areaId} onChange={setAreaId} groups={partGroups.data ?? []} testId="create-part-group" />
            <label className="flex flex-col gap-1 text-[13px] font-semibold">
              How it usually fits
              <select
                className="h-10 px-3 rounded-lg bg-[var(--pdb-solid)] border border-[var(--pdb-border)]"
                value={defaultFitMode}
                onChange={(e) => {
                  const mode = e.target.value as FitMode;
                  setDefaultFitMode(mode);
                  if (mode === "spec" && specFields.length === 0) setSpecFields([emptySpecField()]);
                  if (mode !== "spec") setSpecFields([]);
                }}
              >
                <option value="specific">Specific cars</option>
                <option value="engine">By engine</option>
                <option value="spec">By size or spec</option>
              </select>
            </label>
            {defaultFitMode === "spec" ? (
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-semibold  font-semibold text-[var(--pdb-text)]">Size or spec fields</span>
                  <PartsButton variant="secondary" className="" onClick={() => setSpecFields((r) => [...r, emptySpecField()])}>
                    + Add field
                  </PartsButton>
                </div>
                <div className="rounded-lg bg-[var(--pdb-raised)] overflow-hidden divide-y divide-surface-container-high">
                  {specFields.map((field, idx) => (
                    <div key={idx} className="p-4 grid grid-cols-1 md:grid-cols-2 gap-2">
                      <label className="flex flex-col gap-1 text-[14px]">
                        Spec key
                        <select
                          className="h-9 px-2 rounded-lg bg-[var(--pdb-solid)] "
                          value={field.specKey}
                          onChange={(e) => {
                            const specKey = e.target.value;
                            const meta = specKeys.data?.items.find((k) => k.key === specKey);
                            updateSpecField(idx, {
                              specKey,
                              label: field.label || meta?.label || specKey,
                              unit: field.unit || meta?.unit || "",
                            });
                          }}
                        >
                          <option value="">Choose spec key…</option>
                          {(specKeys.data?.items ?? []).map((k) => (
                            <option key={k.key} value={k.key}>{k.key} — {k.label}</option>
                          ))}
                        </select>
                      </label>
                      <label className="flex flex-col gap-1 text-[14px]">
                        Label
                        <input className="h-9 px-2 rounded-lg bg-[var(--pdb-solid)]" value={field.label} onChange={(e) => updateSpecField(idx, { label: e.target.value })} />
                      </label>
                      <label className="flex flex-col gap-1 text-[14px]">
                        Unit
                        <input className="h-9 px-2 rounded-lg bg-[var(--pdb-solid)]" value={field.unit} onChange={(e) => updateSpecField(idx, { unit: e.target.value })} placeholder="mm, W, code…" />
                      </label>
                      <label className="flex flex-col gap-1 text-[14px]">
                        Data type
                        <select className="h-9 px-2 rounded-lg bg-[var(--pdb-solid)]" value={field.dataType} onChange={(e) => updateSpecField(idx, { dataType: e.target.value })}>
                          <option value="text">text</option>
                          <option value="number">number</option>
                          <option value="enum">enum</option>
                        </select>
                      </label>
                      <label className="flex flex-col gap-1 text-[14px] md:col-span-2">
                        Example
                        <input className="h-9 px-2 rounded-lg bg-[var(--pdb-solid)]" value={field.example} onChange={(e) => updateSpecField(idx, { example: e.target.value })} placeholder="H16, 525 mm…" />
                      </label>
                      <label className="flex items-center gap-2 text-[14px] md:col-span-2">
                        <input type="checkbox" checked={field.required} onChange={(e) => updateSpecField(idx, { required: e.target.checked })} />
                        Required for catalog editors
                      </label>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
            <button
              type="button"
              className="parts-btn parts-btn--primary"
              disabled={!areaId}
              data-testid="create-part-type-publish"
              onClick={() => {
                const payload: Record<string, unknown> = {
                  name,
                  opCode,
                  areaId,
                  defaultFitMode,
                  positionScheme: defaultFitMode === "spec" ? "none" : "axle",
                  status: "active",
                };
                if (defaultFitMode === "spec" && specFields.some((f) => f.specKey)) {
                  payload.specFields = specFields
                    .filter((f) => f.specKey)
                    .map((f, i) => ({
                      specKey: f.specKey,
                      label: f.label || f.specKey,
                      unit: f.unit || null,
                      dataType: f.dataType,
                      required: f.required,
                      example: f.example || null,
                      sortOrder: i + 1,
                    }));
                }
                void upsertPartType(payload).then(() => {
                  toast.success("Part type created");
                  setFormOpen(false);
                  setName("");
                  setOpCode("");
                  setAreaId("");
                  setSpecFields([]);
                  void types.refetch();
                  void qc.invalidateQueries({ queryKey: ["self-serve-part-types"] });
                }).catch((e) => toast.error(e instanceof Error ? e.message : "Failed"));
              }}
            >
              Publish
            </button>
          </div>
        ) : null}
        {(requests.data?.items?.length ?? 0) > 0 ? (
          <div className="mb-4 px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[14px]">
            {requests.data!.items.length} request(s) to add a part type — review below.
          </div>
        ) : null}
        <div className={fullPage ? "grid lg:grid-cols-[1fr_1.1fr] gap-8 col-span-full" : "grid md:grid-cols-2 gap-6"}>
          <div className="rounded-xl border border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-4">
            <h3 className="pdb-head text-[20px] font-bold  text-[var(--pdb-text)] mb-2">Catalog types</h3>
            <div className="max-h-[520px] overflow-y-auto flex flex-col gap-4">
              {groupPartTypesByArea(types.data ?? []).map(({ area, types: areaTypes }) => (
                <div key={area ? String(area.num) : "other"}>
                  <p className="text-[13px] font-semibold text-[var(--pdb-muted)] mb-1">
                    {area ? `${area.num}. ${area.label}` : "Other"}
                  </p>
                  <ul className="divide-y divide-[var(--pdb-border)]">
                    {areaTypes.map((t) => (
                      <li key={t.id}>
                        <button
                          type="button"
                          className={`w-full min-h-[44px] py-2 text-[14px] flex flex-wrap items-center gap-2 text-left rounded-lg px-2 ${selectedTypeId === t.id ? "bg-[var(--pdb-tint)] ring-1 ring-[var(--pdb-primary)]" : "hover:bg-[var(--pdb-raised)]"}`}
                          onClick={() => setSelectedTypeId(t.id)}
                        >
                        <span className=" text-[var(--pdb-muted)] text-xs">{t.opCode}</span>
                        <span className="font-semibold">{t.name}</span>
                        <span className=" text-[12px] px-1.5 py-0.5 rounded bg-[var(--pdb-raised)] text-[var(--pdb-muted)]">{fitModeLabel(t.defaultFitMode)}</span>
                        <span className=" text-[12px] text-[var(--pdb-faint)]">{positionSchemeLabel(t.positionScheme)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
          <div className="rounded-xl border border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-4 flex flex-col gap-4">
            <h3 className="pdb-head text-[20px] font-bold  text-[var(--pdb-text)]">Edit part type</h3>
            {selectedType ? (
              <div className="flex flex-col gap-4 text-[14px]">
                <label className="flex flex-col gap-1 text-[13px] font-semibold">
                  Name
                  <input className="h-10 px-3 rounded-lg border border-[var(--pdb-border)] bg-[var(--pdb-solid)]" value={editName} onChange={(e) => setEditName(e.target.value)} />
                </label>
                <label className="flex flex-col gap-1 text-[13px] font-semibold">
                  Op code
                  <input className="h-10 px-3 rounded-lg border border-[var(--pdb-border)] bg-[var(--pdb-solid)]" value={editOpCode} onChange={(e) => setEditOpCode(e.target.value)} />
                </label>
                <label className="flex flex-col gap-1 text-[13px] font-semibold">
                  How it fits
                  <select className="h-10 px-3 rounded-lg bg-[var(--pdb-solid)] border border-[var(--pdb-border)]" value={editFitMode} onChange={(e) => setEditFitMode(e.target.value as FitMode)}>
                    <option value="specific">Specific cars</option>
                    <option value="engine">By engine</option>
                    <option value="spec">By size or spec</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-[13px] font-semibold">
                  Position scheme
                  <select className="h-10 px-3 rounded-lg bg-[var(--pdb-solid)] border border-[var(--pdb-border)]" value={editPositionScheme} onChange={(e) => setEditPositionScheme(e.target.value)}>
                    {POSITION_SCHEMES.map((s) => (
                      <option key={s} value={s}>{positionSchemeLabel(s)}</option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-[13px] font-semibold">
                  Editor hint
                  <textarea className="min-h-[60px] px-3 py-2 rounded-lg border border-[var(--pdb-border)] bg-[var(--pdb-solid)]" value={editHint} onChange={(e) => setEditHint(e.target.value)} />
                </label>
                {editFitMode === "spec" ? (
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[13px] font-semibold">Spec fields</span>
                      <PartsButton variant="secondary" className="" onClick={() => setEditSpecFields((r) => [...r, emptySpecField()])}>
                        + Add field
                      </PartsButton>
                    </div>
                    <div className="rounded-lg bg-[var(--pdb-raised)] overflow-hidden divide-y divide-surface-container-high">
                      {editSpecFields.map((field, idx) => (
                        <div key={idx} className="p-4 grid grid-cols-1 md:grid-cols-2 gap-2">
                          <label className="flex flex-col gap-1">
                            Spec key
                            <input className="h-9 px-2 rounded-lg bg-[var(--pdb-solid)]" value={field.specKey} onChange={(e) => updateEditSpecField(idx, { specKey: e.target.value })} />
                          </label>
                          <label className="flex flex-col gap-1">
                            Label
                            <input className="h-9 px-2 rounded-lg bg-[var(--pdb-solid)]" value={field.label} onChange={(e) => updateEditSpecField(idx, { label: e.target.value })} />
                          </label>
                          <label className="flex flex-col gap-1">
                            Unit
                            <input className="h-9 px-2 rounded-lg bg-[var(--pdb-solid)]" value={field.unit} onChange={(e) => updateEditSpecField(idx, { unit: e.target.value })} />
                          </label>
                          <label className="flex flex-col gap-1">
                            Data type
                            <select className="h-9 px-2 rounded-lg bg-[var(--pdb-solid)]" value={field.dataType} onChange={(e) => updateEditSpecField(idx, { dataType: e.target.value })}>
                              <option value="text">text</option>
                              <option value="number">number</option>
                              <option value="enum">enum</option>
                            </select>
                          </label>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
                <button
                  type="button"
                  className="parts-btn parts-btn--primary"
                  onClick={() => {
                    const payload: Record<string, unknown> = {
                      name: editName,
                      opCode: editOpCode,
                      defaultFitMode: editFitMode,
                      positionScheme: editPositionScheme,
                      editorHint: editHint,
                      status: "active",
                    };
                    if (editFitMode === "spec" && editSpecFields.some((f) => f.specKey)) {
                      payload.specFields = editSpecFields.filter((f) => f.specKey).map((f, i) => ({
                        specKey: f.specKey,
                        label: f.label || f.specKey,
                        unit: f.unit || null,
                        dataType: f.dataType,
                        required: f.required,
                        example: f.example || null,
                        sortOrder: i + 1,
                      }));
                    }
                    void upsertPartType(payload, selectedType.id).then(() => {
                      toast.success("Part type saved");
                      void types.refetch();
                      void qc.invalidateQueries({ queryKey: ["self-serve-part-types"] });
                    }).catch((e) => toast.error(e instanceof Error ? e.message : "Failed"));
                  }}
                >
                  Save part type
                </button>
              </div>
            ) : (
              <p className="text-[14px] text-[var(--pdb-muted)]">Select a type from the catalog list to edit fit mode, position, and spec fields.</p>
            )}
            <h3 className="pdb-head text-[20px] font-bold  text-[var(--pdb-text)] pt-2 border-t border-[var(--pdb-border)]">Requests queue</h3>
            <ul className="divide-y divide-[var(--pdb-border)] max-h-96 overflow-y-auto">
              {(requests.data?.items ?? []).map((r) => (
                <li key={String(r.id)} className="py-2 text-[14px] flex flex-col gap-2">
                  <span className="font-semibold">{String(r.name)}</span>
                  <span className="block text-[var(--pdb-muted)]">{String(r.reason)}</span>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="parts-btn parts-btn--primary"
                      onClick={() => {
                        setRequestCreateId(String(r.id));
                        setReqCreateName(String(r.name));
                        setReqCreateOpCode(String(r.example_number ?? "NEW-PART").toUpperCase());
                        setReqCreateFitMode("specific");
                        setReqCreateAreaId("");
                        setReqCreateSpecFields([]);
                      }}
                    >
                      Create part type
                    </button>
                    <button
                      type="button"
                      className="parts-btn parts-btn--secondary"
                      onClick={() => { setDeclineTarget({ id: String(r.id), name: String(r.name) }); setDeclineReason(""); }}
                    >
                      Decline
                    </button>
                  </div>
                </li>
              ))}
              {(requests.data?.items?.length ?? 0) === 0 ? (
                <li className="py-4 text-[var(--pdb-muted)] ">No pending requests.</li>
              ) : null}
            </ul>
            {fullPage && requestCreateId ? (
              <div className="border-t border-[var(--pdb-border)] pt-4 flex flex-col gap-4">
                <h4 className="text-[13px] font-semibold">Create from request</h4>
                <input className="h-10 px-3 rounded-lg border bg-[var(--pdb-solid)]" value={reqCreateName} onChange={(e) => setReqCreateName(e.target.value)} placeholder="Name" />
                <input className="h-10 px-3 rounded-lg border bg-[var(--pdb-solid)]" value={reqCreateOpCode} onChange={(e) => setReqCreateOpCode(e.target.value)} placeholder="Op code" />
                <PartGroupPicker value={reqCreateAreaId} onChange={setReqCreateAreaId} groups={partGroups.data ?? []} testId="request-part-group" />
                <select className="h-10 px-3 rounded-lg border bg-[var(--pdb-solid)]" value={reqCreateFitMode} onChange={(e) => setReqCreateFitMode(e.target.value as FitMode)}>
                  <option value="specific">Specific cars</option>
                  <option value="engine">By engine</option>
                  <option value="spec">By size or spec</option>
                </select>
                {reqCreateFitMode === "spec" ? (
                  <div className="rounded-lg bg-[var(--pdb-raised)] divide-y">
                    {reqCreateSpecFields.map((field, idx) => (
                      <div key={idx} className="p-2 grid grid-cols-2 gap-2">
                        <input className="h-9 px-2 rounded bg-[var(--pdb-solid)]" placeholder="spec_key" value={field.specKey} onChange={(e) => setReqCreateSpecFields((rows) => rows.map((r, i) => (i === idx ? { ...r, specKey: e.target.value } : r)))} />
                        <input className="h-9 px-2 rounded bg-[var(--pdb-solid)]" placeholder="Label" value={field.label} onChange={(e) => setReqCreateSpecFields((rows) => rows.map((r, i) => (i === idx ? { ...r, label: e.target.value } : r)))} />
                        <input className="h-9 px-2 rounded bg-[var(--pdb-solid)]" placeholder="Unit" value={field.unit} onChange={(e) => setReqCreateSpecFields((rows) => rows.map((r, i) => (i === idx ? { ...r, unit: e.target.value } : r)))} />
                        <select className="h-9 px-2 rounded bg-[var(--pdb-solid)]" value={field.dataType} onChange={(e) => setReqCreateSpecFields((rows) => rows.map((r, i) => (i === idx ? { ...r, dataType: e.target.value } : r)))}>
                          <option value="text">text</option>
                          <option value="number">number</option>
                        </select>
                      </div>
                    ))}
                    <PartsButton variant="secondary" className="w-full justify-start rounded-none border-0 border-t border-[var(--pdb-border)]" onClick={() => setReqCreateSpecFields((r) => [...r, emptySpecField()])}>+ Add field</PartsButton>
                  </div>
                ) : null}
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="parts-btn parts-btn--primary"
                    disabled={!reqCreateAreaId}
                    onClick={() => {
                      void decidePartTypeRequest(requestCreateId, {
                        action: "create_part_type",
                        newType: {
                          name: reqCreateName,
                          opCode: reqCreateOpCode,
                          areaId: reqCreateAreaId,
                          defaultFitMode: reqCreateFitMode,
                          positionScheme: reqCreateFitMode === "spec" ? "driver_passenger_rear" : "none",
                          status: "active",
                          specFields: reqCreateFitMode === "spec" ? reqCreateSpecFields.filter((f) => f.specKey) : undefined,
                        },
                      }).then(() => {
                        toast.success("Part type created from request");
                        setRequestCreateId(null);
                        void requests.refetch();
                        void types.refetch();
                      }).catch((e) => toast.error(e instanceof Error ? e.message : "Failed"));
                    }}
                  >
                    Publish from request
                  </button>
                  <button type="button" className="parts-btn parts-btn--secondary" onClick={() => setRequestCreateId(null)}>Cancel</button>
                </div>
              </div>
            ) : fullPage ? (
              <div className="border-t border-[var(--pdb-border)] pt-4">
                <h4 className="text-[13px] font-semibold mb-2">Create from request</h4>
                <p className="text-[14px] text-[var(--pdb-muted)]">Choose Create part type on a pending row to open the form.</p>
              </div>
            ) : null}
            <SortedByRoam token={session?.access_token ?? ""} owner={owner} />
            {/* Answers teach Roam §5.3: what Roam remembers from the owner's answers, with Undo. */}
            <LearnedFromYou token={session?.access_token ?? ""} />
          </div>
        </div>
        </div>
      </div>
      {declineTarget ? (
        <Dialog
          title={`Decline "${declineTarget.name}"?`}
          onClose={() => { if (!declineBusy) setDeclineTarget(null); }}
          busy={declineBusy}
          width={480}
          testId="decline-request"
          footer={<>
            <Btn onClick={() => setDeclineTarget(null)} disabled={declineBusy}>Keep it</Btn>
            <Btn kind="dangerSolid" busy={declineBusy} disabled={!declineReason.trim()} onClick={() => { void confirmDecline(); }}>Decline</Btn>
          </>}
        >
          <label className="flex flex-col gap-2">
            <span className="text-[13px] font-semibold text-[var(--pdb-muted)]">Reason (the person who asked sees this)</span>
            <textarea className={`${FIELD} min-h-[96px] py-3`} value={declineReason} onChange={(e) => setDeclineReason(e.target.value)} />
          </label>
        </Dialog>
      ) : null}
    </div>
  );
}
