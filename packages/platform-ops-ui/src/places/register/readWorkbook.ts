/** The rows of an Excel or CSV file: the sheet by that name, else the first one with rows in it. */
export async function readWorkbook(file: File, sheet: string): Promise<Record<string, unknown>[]> {
  const { read, utils } = await import("xlsx");
  const book = read(await file.arrayBuffer(), { type: "array", raw: false });
  const names = [...book.SheetNames].sort((a, b) => Number(b.trim().toLowerCase() === sheet.toLowerCase()) - Number(a.trim().toLowerCase() === sheet.toLowerCase()));
  for (const name of names) {
    // The titles are not always on the first line: the line with the most filled boxes among the first ten is the header.
    const lines = utils.sheet_to_json<unknown[]>(book.Sheets[name], { header: 1, defval: "", blankrows: true });
    const full = (line: unknown[] = []) => line.filter((v) => String(v ?? "").trim()).length;
    const top = lines.slice(0, 10).reduce<number>((best, line, i) => (full(line) > full(lines[best] as unknown[]) ? i : best), 0);
    if (full(lines[top]) < 2) continue;
    const titles = (lines[top] as unknown[]).map((t) => String(t ?? "").trim());
    const rows = lines.slice(top + 1).map((line, i) => ({ ...Object.fromEntries(titles.map((t, c) => [t || `column ${c + 1}`, (line as unknown[])[c]])), "#": top + i + 2 })).filter((_, i) => full(lines[top + 1 + i]) > 0);
    if (rows.length) return rows;
  }
  return [];
}
