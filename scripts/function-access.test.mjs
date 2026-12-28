// node --test scripts/function-access.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { openDefinerFunctions, replayFunctionAccess } from './lib/functionAccess.mjs';

const open = (...sql) =>
  openDefinerFunctions(replayFunctionAccess(sql.map((s, i) => ({ name: `${i}.sql`, sql: s })), { schemas: ['fleet', 'delivery'] }))
    .map((f) => `${f.key} ${f.open.join('+')}`);
const make = (sig, more = '') => `CREATE OR REPLACE FUNCTION ${sig} RETURNS void LANGUAGE sql SECURITY DEFINER ${more} AS $$ SELECT 1; $$;`;
const lock = 'FROM PUBLIC, anon, authenticated;';

test('a new function starts open, and a revoke closes it', () => {
  assert.deepEqual(open(make('fleet.f(p_org text DEFAULT NULL)')), ['fleet.f(text) public']);
  assert.deepEqual(open(make('fleet.f(p_org text DEFAULT NULL)'), `REVOKE ALL ON FUNCTION fleet.f(text) ${lock}`), []);
});

test('a revoke from the wrong role does not close it', () => {
  assert.deepEqual(open(make('fleet.f()'), 'REVOKE ALL ON FUNCTION fleet.f() FROM anon, authenticated;'), ['fleet.f() public']);
});

test('replacing keeps permissions; dropping forgets them', () => {
  const locked = make('fleet.f()') + `REVOKE ALL ON FUNCTION fleet.f() ${lock}`;
  assert.deepEqual(open(locked, make('fleet.f()')), []);
  assert.deepEqual(open(locked, `DROP FUNCTION IF EXISTS fleet.f(); ${make('fleet.f()')}`), ['fleet.f() public']);
});

test('a second version with other parameters is its own function', () => {
  assert.deepEqual(open(make('fleet.f(a text)'), `REVOKE ALL ON FUNCTION fleet.f(text) ${lock}`, make('fleet.f(a text, b int)')), ['fleet.f(text,integer) public']);
});

test('type spellings, quotes and lists match up', () => {
  assert.deepEqual(
    open(make('"fleet"."f"("p_at" timestamp with time zone, "p_ids" "uuid"[], p_n numeric(10,2))'), make('fleet.g(double precision)'),
      `REVOKE EXECUTE ON FUNCTION fleet.f(timestamptz, uuid[], numeric), fleet.g(float8) ${lock}`), []);
});

test('default permissions hand new functions to anon as well', () => {
  assert.deepEqual(
    open('ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "delivery" GRANT ALL ON FUNCTIONS TO "anon";', make('delivery.f()'), 'REVOKE ALL ON FUNCTION delivery.f() FROM PUBLIC;'),
    ['delivery.f() anon']);
});

test('loops over functions are read, by signature and by name', () => {
  assert.deepEqual(open(make('fleet.f(a text)'), `DO $$ DECLARE f regprocedure; BEGIN FOREACH f IN ARRAY ARRAY['fleet.f(text)']::regprocedure[] LOOP
    EXECUTE format('revoke all on function %s from public, anon', f); END LOOP; END $$;`), []);
  assert.deepEqual(open(make('fleet.jaa_a()'), make('fleet.other()'), `DO $$ BEGIN FOR f IN SELECT 1 WHERE nspname = 'fleet' AND proname LIKE 'jaa\\_%' LOOP
    EXECUTE format('revoke all on function %s from public, anon', f.sig); END LOOP; END $$;`), ['fleet.other() public']);
});

test('comments and function bodies are not commands; triggers and plain functions are skipped', () => {
  assert.deepEqual(open(make('fleet.f()'), `-- REVOKE ALL ON FUNCTION fleet.f() ${lock}`), ['fleet.f() public']);
  assert.deepEqual(open('CREATE FUNCTION fleet.t() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $$ BEGIN RETURN NEW; END $$;'), []);
  assert.deepEqual(open('CREATE FUNCTION fleet.i() RETURNS int LANGUAGE sql AS $$ SELECT 1 $$;'), []);
});
