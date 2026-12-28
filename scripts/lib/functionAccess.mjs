/**
 * Replays CREATE / DROP / GRANT / REVOKE from migration files, in order, to work out who may run
 * each function at the end. Text only, no database (the same rule is checked on a real one by
 * supabase/tests/server_only_functions_checks.sql).
 *
 * Follows Postgres: a new function starts open to PUBLIC, CREATE OR REPLACE keeps permissions,
 * DROP forgets them, and each overload (same name, other parameters) has its own.
 */

/** Splits SQL into statements, ignoring ; inside comments, quotes and $$ bodies. Drops comments and
 *  empties function bodies, so words inside them are never read as commands. DO bodies are kept. */
export function splitSql(sql) {
  const out = [];
  let cur = '';
  let i = 0;
  while (i < sql.length) {
    const two = sql.slice(i, i + 2);
    if (two === '--') {
      const end = sql.indexOf('\n', i);
      i = end < 0 ? sql.length : end;
      continue;
    }
    if (two === '/*') {
      let depth = 1;
      i += 2;
      while (i < sql.length && depth > 0) {
        const t = sql.slice(i, i + 2);
        if (t === '/*') { depth += 1; i += 2; }
        else if (t === '*/') { depth -= 1; i += 2; }
        else i += 1;
      }
      cur += ' ';
      continue;
    }
    const ch = sql[i];
    if (ch === "'") {
      const escapes = /(^|[^a-z0-9_])e$/i.test(cur);
      let j = i + 1;
      while (j < sql.length) {
        if (escapes && sql[j] === '\\') j += 2;
        else if (sql[j] === "'" && sql[j + 1] === "'") j += 2;
        else if (sql[j] === "'") break;
        else j += 1;
      }
      cur += "''"; // the text itself never matters here
      i = j + 1;
      continue;
    }
    if (ch === '"') {
      const j = sql.indexOf('"', i + 1);
      const end = j < 0 ? sql.length : j + 1;
      cur += sql.slice(i, end);
      i = end;
      continue;
    }
    if (ch === '$' && !/[a-z0-9_]$/i.test(cur)) {
      const tag = /^\$([a-z_][a-z0-9_]*)?\$/i.exec(sql.slice(i, i + 80))?.[0];
      if (tag) {
        const end = sql.indexOf(tag, i + tag.length);
        const stop = end < 0 ? sql.length : end;
        cur += /^\s*DO\b/i.test(cur) ? ` ${sql.slice(i + tag.length, stop)} ` : ' $$ ';
        i = stop + tag.length;
        // A DO body holds its own ; so finish the whole block here.
        if (/^\s*DO\b/i.test(cur)) {
          const semi = sql.indexOf(';', i);
          i = semi < 0 ? sql.length : semi + 1;
          out.push(cur.trim());
          cur = '';
        }
        continue;
      }
    }
    if (ch === ';') {
      if (cur.trim()) out.push(cur.trim());
      cur = '';
      i += 1;
      continue;
    }
    cur += ch;
    i += 1;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** Splits on commas that are not inside brackets. */
function splitTop(text) {
  const parts = [];
  let depth = 0;
  let cur = '';
  for (const ch of text) {
    if (ch === '(' || ch === '[') depth += 1;
    if (ch === ')' || ch === ']') depth -= 1;
    if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
  }
  if (cur.trim()) parts.push(cur);
  return parts.map((p) => p.trim()).filter(Boolean);
}

const ALIAS = {
  int: 'integer', int4: 'integer', int8: 'bigint', int2: 'smallint', bool: 'boolean',
  float8: 'double precision', float4: 'real', decimal: 'numeric', varchar: 'character varying',
  timestamptz: 'timestamp with time zone', timestamp: 'timestamp without time zone',
  timetz: 'time with time zone', time: 'time without time zone', char: 'character',
};
const TWO_WORD_TYPE = /^(double precision|character varying|bit varying|timestamp with|timestamp without|time with|time without)\b/;

/** One parameter → its type only ("p_org text DEFAULT NULL" → "text"); null for OUT parameters. */
function paramType(raw) {
  let t = raw.replace(/\s+/g, ' ').trim().toLowerCase().replace(/\s*(\bdefault\b|:?=).*$/, '').replace(/"/g, '');
  if (/^out /.test(t)) return null;
  t = t.replace(/^(in|inout|variadic) /, '').replace(/\([^)]*\)/g, '').replace(/\s+\[/g, '[').trim();
  if (t.includes(' ') && !TWO_WORD_TYPE.test(t)) t = t.slice(t.indexOf(' ') + 1).trim();
  t = t.replace(/^(public|pg_catalog|extensions)\./, '');
  const [, base, arr] = /^(.*?)((?:\[\])*)$/.exec(t);
  return (ALIAS[base] ?? base) + arr;
}

/** Reads "schema.name(params)" at the start of text. params is null when there are no brackets. */
function readFunction(text) {
  const m = /^\s*"?([a-z_][\w$]*)"?\s*\.\s*"?([a-z_][\w$]*)"?\s*/i.exec(text);
  if (!m) return null;
  const rest = text.slice(m[0].length);
  const name = { schema: m[1].toLowerCase(), name: m[2].toLowerCase() };
  if (rest[0] !== '(') return { ...name, params: null, rest };
  let depth = 0;
  let i = 0;
  for (; i < rest.length; i += 1) {
    if (rest[i] === '(') depth += 1;
    if (rest[i] === ')') { depth -= 1; if (depth === 0) break; }
  }
  const params = splitTop(rest.slice(1, i)).map(paramType).filter((t) => t != null).join(',');
  return { ...name, params, rest: rest.slice(i + 1) };
}

const keyOf = (f) => `${f.schema}.${f.name}(${f.params})`;

/**
 * @param {{ name: string, sql: string }[]} files in replay order
 * @param {{ schemas: string[] }} opts schemas to follow; the rest are skipped
 * @returns {Map<string, { file: string, definer: boolean, trigger: boolean, open: Set<string> }>}
 */
export function replayFunctionAccess(files, { schemas }) {
  const watched = new Set(schemas);
  const anonByDefault = new Set(); // schemas whose default permissions hand new functions to anon
  const state = new Map();

  const targets = (list) => {
    const hits = [];
    for (const item of splitTop(list)) {
      const f = readFunction(item);
      if (!f || !watched.has(f.schema)) continue;
      if (f.params != null) hits.push(keyOf(f));
      else for (const k of state.keys()) if (k.startsWith(`${f.schema}.${f.name}(`)) hits.push(k);
    }
    return hits;
  };

  const apply = (keys, verb, roleText) => {
    const roles = roleText.toLowerCase().replace(/"/g, '').split(/[\s,]+/);
    for (const role of ['public', 'anon']) {
      if (!roles.includes(role)) continue;
      for (const k of keys) {
        const fn = state.get(k);
        if (!fn) continue;
        if (verb === 'GRANT') fn.open.add(role); else fn.open.delete(role);
      }
    }
  };

  const run = (stmt, file) => {
    let m = /^CREATE\s+(OR\s+REPLACE\s+)?FUNCTION\s+/i.exec(stmt);
    if (m) {
      const f = readFunction(stmt.slice(m[0].length));
      if (!f || !watched.has(f.schema)) return;
      const definer = /\bSECURITY\s+DEFINER\b/i.test(f.rest);
      const trigger = /^\s*RETURNS\s+"?(event_)?trigger"?/i.test(f.rest);
      const before = state.get(keyOf(f));
      const open = before?.open ?? new Set(anonByDefault.has(f.schema) ? ['public', 'anon'] : ['public']);
      state.set(keyOf(f), { file, definer, trigger, open });
      return;
    }
    m = /^DROP\s+FUNCTION\s+(?:IF\s+EXISTS\s+)?/i.exec(stmt);
    if (m) {
      for (const k of targets(stmt.slice(m[0].length))) state.delete(k);
      return;
    }
    m = /^ALTER\s+FUNCTION\s+/i.exec(stmt);
    if (m) {
      const f = readFunction(stmt.slice(m[0].length));
      const fn = f && f.params != null ? state.get(keyOf(f)) : null;
      if (fn && /\bSECURITY\s+(DEFINER|INVOKER)\b/i.test(f.rest)) fn.definer = /\bSECURITY\s+DEFINER\b/i.test(f.rest);
      return;
    }
    m = /^ALTER\s+DEFAULT\s+PRIVILEGES\b[\s\S]*?\bIN\s+SCHEMA\s+([\s\S]+?)\s+(GRANT|REVOKE)\s+(?:ALL(?:\s+PRIVILEGES)?|EXECUTE)\s+ON\s+(?:FUNCTIONS|ROUTINES)\s+(?:TO|FROM)\s+([\s\S]+)$/i.exec(stmt);
    if (m) {
      if (!/\banon\b/i.test(m[3])) return;
      for (const schema of m[1].toLowerCase().replace(/"/g, '').split(/[\s,]+/)) {
        if (/^GRANT$/i.test(m[2])) anonByDefault.add(schema); else anonByDefault.delete(schema);
      }
      return;
    }
    m = /^(GRANT|REVOKE)\s+(?:GRANT\s+OPTION\s+FOR\s+)?(?:ALL(?:\s+PRIVILEGES)?|EXECUTE)\s+ON\s+(ALL\s+FUNCTIONS\s+IN\s+SCHEMA|FUNCTION|ROUTINE)\s+([\s\S]+)\s+(?:TO|FROM)\s+([\s\S]+)$/i.exec(stmt);
    if (!m || /GRANT\s+OPTION\s+FOR/i.test(stmt)) return;
    const keys = /^ALL/i.test(m[2])
      ? [...state.keys()].filter((k) => m[3].toLowerCase().replace(/"/g, '').split(/[\s,]+/).includes(k.slice(0, k.indexOf('.'))))
      : targets(m[3]);
    apply(keys, m[1].toUpperCase(), m[4]);
  };

  // A DO block that loops over functions: format('revoke … on function %s from public, anon', f).
  // Which ones comes from the quoted text in the block: 'fleet.f(text)', or 'fleet' with 'f' or 'jaa\_%'.
  const runLoop = (body) => {
    const quoted = [...body.matchAll(/'((?:[^']|'')*)'/g)].map((q) => q[1]);
    const schemasNamed = quoted.filter((q) => watched.has(q));
    const keys = new Set();
    for (const q of quoted) {
      if (/^[a-z_]\w*\.[a-z_]\w*\s*\(.*\)$/i.test(q)) { for (const k of targets(q)) keys.add(k); continue; }
      if (!/^[a-z_][\w\\%]*$/i.test(q) || watched.has(q) || !/[a-z]/i.test(q.replace(/%/g, ''))) continue;
      const name = new RegExp(`^${q.replace(/\\_/g, '_').replace(/%/g, '.*')}$`, 'i');
      for (const k of state.keys()) {
        const dot = k.indexOf('.');
        if (schemasNamed.includes(k.slice(0, dot)) && name.test(k.slice(dot + 1, k.indexOf('(')))) keys.add(k);
      }
    }
    for (const g of body.matchAll(/\b(GRANT|REVOKE)\s+(?:ALL|EXECUTE)\s+ON\s+FUNCTION\s+%\w*(?:\.%\w*)?(?:\(%\w*\))?\s+(?:TO|FROM)\s+([^';]+)/gi)) {
      apply([...keys], g[1].toUpperCase(), g[2]);
    }
  };

  for (const file of files) {
    for (const stmt of splitSql(file.sql)) {
      if (!/^DO\b/i.test(stmt)) { run(stmt, file.name); continue; }
      // Plain GRANT / REVOKE lines inside a DO block count too.
      for (const g of stmt.matchAll(/\b(?:GRANT|REVOKE)\s+[^;]+/gi)) run(g[0].trim(), file.name);
      runLoop(stmt);
    }
  }
  return state;
}

/** Functions that run as their owner and that anyone, or a signed-out visitor, may run. */
export function openDefinerFunctions(state) {
  return [...state.entries()]
    .filter(([, f]) => f.definer && !f.trigger && f.open.size > 0)
    .map(([key, f]) => ({ key, file: f.file, open: [...f.open] }))
    .sort((a, b) => a.key.localeCompare(b.key));
}
