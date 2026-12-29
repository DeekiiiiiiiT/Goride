type Field = { type?: string; title?: string; items?: { type?: string } };
type Schema = { properties?: Record<string, Field> } | null | undefined;

/** The extra facts a kind asks for (Categories says which). What is already saved under other names is kept. */
export function AttributeFields({ schema, value, onChange }: { schema: Schema; value: Record<string, unknown>; onChange: (next: Record<string, unknown>) => void }) {
  const set = (key: string, next: unknown) => { const { [key]: _gone, ...rest } = value; onChange(next === "" || next === false || (Array.isArray(next) && !next.length) ? rest : { ...rest, [key]: next }); };
  return (
    <>
      {Object.entries(schema?.properties || {}).map(([key, field]) => {
        const now = value[key], title = field.title || key, numeric = field.type === "integer" || field.type === "number";
        if (field.type === "boolean") return <label key={key} className="pm-field"><span>{title}</span><select value={now === true ? "yes" : ""} onChange={(event) => set(key, event.target.value === "yes")}><option value="">Not said</option><option value="yes">Yes</option></select></label>;
        if (field.type === "array") return <label key={key} className="pm-field"><span>{title}</span><input defaultValue={Array.isArray(now) ? now.join(", ") : ""} placeholder="With commas between" onChange={(event) => set(key, event.target.value.split(",").map((one) => one.trim()).filter(Boolean))} /></label>;
        return <label key={key} className="pm-field"><span>{title}</span><input inputMode={numeric ? "decimal" : undefined} onBlur={() => { if (numeric && typeof now === "string") set(key, Number(now) || ""); }} value={now == null ? "" : String(now)} onChange={(event) => { const typed = event.target.value; if (!numeric) set(key, typed); else if (/^\d*\.?\d*$/.test(typed)) set(key, typed === "" ? "" : typed.endsWith(".") ? typed : Number(typed)); }} /></label>;
      })}
    </>
  );
}
