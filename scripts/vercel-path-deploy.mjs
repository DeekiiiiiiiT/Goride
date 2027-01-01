/**
 * Path → Vercel Deploy Hook router for the Goride monorepo.
 *
 * Runs in Actions on every push to main, and every 3 hours to catch up
 * (.github/workflows/vercel-path-deploy.yml). Each app is compared with the version of it that
 * is live, so an app that Vercel held back is fired again later. Only apps whose paths, or the
 * packages/ they depend on, changed since then get a Deploy Hook POST.
 *
 * One secret per app (GitHub → Settings → Secrets → Actions); the names are in APPS in
 * vercel-path-deploy-lib.mjs. A missing secret for an app in use (CRITICAL_SECRETS) fails the job.
 *
 * A hook answers HTTP 201 even when Vercel is at its daily limit and deploys nothing, so the
 * answer is read from the commit status that Vercel posts on GitHub.
 */
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  APPS,
  CRITICAL_SECRETS,
  hookResult,
  liveCommit,
  selectSecretsToFire,
  skipOnSchedule,
} from "./vercel-path-deploy-lib.mjs";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const COMMITS_TO_SEARCH = 80;
const WAIT_FOR_VERCEL_MS = 120_000;
const TAG = "[vercel-path-deploy]";

const git = (...args) =>
  execFileSync("git", args, { encoding: "utf8", cwd: REPO_ROOT });

const lines = (text) =>
  text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

/** Newest status per Vercel project for each commit, newest commit first. */
async function readStatuses(shas) {
  const [owner, name] = process.env.GITHUB_REPOSITORY.split("/");
  const fields = shas
    .map(
      (sha, i) =>
        `c${i}: object(oid: "${sha}") { ... on Commit { status { contexts { context state description createdAt } } } }`,
    )
    .join("\n");
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` },
    body: JSON.stringify({
      query: `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${fields} } }`,
      variables: { owner, name },
    }),
  });
  const body = await res.json();
  if (!res.ok || body.errors) {
    throw new Error(`GitHub statuses: HTTP ${res.status} ${JSON.stringify(body.errors ?? "")}`);
  }
  return shas.map((sha, i) => ({
    sha,
    statuses: body.data.repository[`c${i}`]?.status?.contexts ?? [],
  }));
}

async function main() {
  const head = git("rev-parse", process.env.GITHUB_SHA || "HEAD").trim();
  const onSchedule = process.env.GITHUB_EVENT_NAME === "schedule";
  const pushBase = process.env.GITHUB_EVENT_BEFORE || "";
  const fallbackBase = pushBase && !/^0+$/.test(pushBase) ? pushBase : `${head}^`;

  const commits = await readStatuses(
    lines(git("rev-list", "--first-parent", `-${COMMITS_TO_SEARCH}`, head)),
  );

  const toFire = [];
  for (const app of APPS) {
    if (app.paused) continue;
    const live = liveCommit(commits, app.label, Date.now());
    const base = live ?? fallbackBase;
    const files = lines(git("diff", "--name-only", base, head));
    const { secrets, reasons } = selectSecretsToFire(files, { repoRoot: REPO_ROOT });
    if (!secrets.has(app.secret)) continue;
    if (onSchedule && skipOnSchedule(commits[0].statuses, app.label)) {
      console.log(`${TAG} ${app.label}: its build failed on this version, not retried`);
      continue;
    }
    console.log(
      `${TAG} ${app.label}: changed since ${base.slice(0, 9)}${live ? "" : " (live version not found)"} (${reasons.length} reasons)`,
    );
    toFire.push(app);
  }
  if (toFire.length === 0) {
    console.log(`${TAG} every app is up to date`);
    return;
  }

  const waiting = [];
  for (const app of toFire) {
    const url = process.env[app.secret];
    if (!url) {
      console.error(`${TAG} ${app.label}: secret ${app.secret} not set`);
      if (CRITICAL_SECRETS.has(app.secret)) process.exitCode = 1;
      continue;
    }
    const firedAt = Date.now();
    const res = await fetch(url, { method: "POST" });
    console.log(`${TAG} ${app.label}: hook HTTP ${res.status}`);
    if (res.ok) waiting.push({ app, firedAt });
    else process.exitCode = 1;
  }

  const until = Date.now() + WAIT_FOR_VERCEL_MS;
  while (waiting.length > 0 && Date.now() < until) {
    await new Promise((done) => setTimeout(done, 8_000));
    // A hook builds the newest main, which may already be past this push.
    git("fetch", "-q", "origin", "main");
    const newest = lines(git("rev-list", "--first-parent", `${head}^..origin/main`)).slice(0, 20);
    const seen = (await readStatuses(newest)).flatMap((c) => c.statuses);
    for (const item of [...waiting]) {
      const result = hookResult(seen, item.app.label, item.firedAt);
      if (!result) continue;
      waiting.splice(waiting.indexOf(item), 1);
      if (result.ok) console.log(`${TAG} ${item.app.label}: Vercel started it`);
      else report(item.app, result.description, onSchedule);
    }
  }
  for (const { app } of waiting) report(app, "no answer from Vercel", onSchedule);
}

function report(app, why, onSchedule) {
  const text = `${app.label} was not deployed: ${why} It is tried again every 3 hours.`;
  console.log(`::${onSchedule ? "warning" : "error"}::${text}`);
  if (!onSchedule) process.exitCode = 1;
}

await main();
