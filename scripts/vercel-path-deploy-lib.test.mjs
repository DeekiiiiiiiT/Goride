import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  APPS,
  appShouldBuild,
  hookResult,
  liveCommit,
  selectSecretsToFire,
  skipOnSchedule,
} from "./vercel-path-deploy-lib.mjs";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

function labelsFor(secrets) {
  return APPS.filter((a) => secrets.has(a.secret)).map((a) => a.label).sort();
}

describe("selectSecretsToFire", () => {
  it("fleet-only app path → roam-fleet only", () => {
    const { secrets } = selectSecretsToFire(
      ["apps/fleet/src/App.tsx", "apps/fleet/src/pages/FuelManagement.tsx"],
      { repoRoot: REPO_ROOT },
    );
    assert.deepEqual(labelsFor(secrets), ["roam-fleet"]);
  });

  it("docs-only → nobody", () => {
    const { secrets } = selectSecretsToFire(["docs/vercel-path-deploy-setup.md"], {
      repoRoot: REPO_ROOT,
    });
    assert.equal(secrets.size, 0);
  });

  it("lockfile-only → nobody", () => {
    const { secrets } = selectSecretsToFire(["pnpm-lock.yaml"], {
      repoRoot: REPO_ROOT,
    });
    assert.equal(secrets.size, 0);
  });

  it("root package.json alone → nobody", () => {
    const { secrets } = selectSecretsToFire(["package.json"], {
      repoRoot: REPO_ROOT,
    });
    assert.equal(secrets.size, 0);
  });

  it("packages/fuel-core → fleet, driver, dominion and plug only", () => {
    const { secrets } = selectSecretsToFire(
      ["packages/fuel-core/src/index.ts"],
      { repoRoot: REPO_ROOT },
    );
    assert.deepEqual(labelsFor(secrets), [
      "roam-dominion",
      "roam-driver",
      "roam-fleet",
      "roam-plug",
    ]);
  });

  it("packages/ui → every app that depends on @roam/ui (not all 10 if some lack it)", () => {
    const { secrets } = selectSecretsToFire(["packages/ui/src/button.tsx"], {
      repoRoot: REPO_ROOT,
    });
    // Every app that is not paused and uses @roam/ui is selected; paused apps never are.
    const expected = APPS.filter((a) => !a.paused).map((a) => a.secret);
    for (const s of ["VERCEL_DEPLOY_HOOK_FLEET", "VERCEL_DEPLOY_HOOK_DRIVER", "VERCEL_DEPLOY_HOOK_DOMINION"]) {
      assert.ok(secrets.has(s), s);
    }
    for (const s of secrets) assert.ok(expected.includes(s), `${s} is paused or unknown`);
    assert.ok(!secrets.has("VERCEL_DEPLOY_HOOK_MISSING"));
  });

  it("paused apps never deploy, even when their own folder changes", () => {
    const { secrets, reasons } = selectSecretsToFire(
      ["apps/dash-customer/src/main.tsx", "packages/types/src/index.ts"],
      { repoRoot: REPO_ROOT },
    );
    for (const app of APPS.filter((a) => a.paused)) assert.ok(!secrets.has(app.secret), app.label);
    assert.ok(reasons.some((r) => r.startsWith("paused:")));
  });
});

describe("appShouldBuild", () => {
  it("skips driver when only fleet files changed", () => {
    assert.equal(
      appShouldBuild(
        "apps/driver",
        ["apps/fleet/src/App.tsx"],
        REPO_ROOT,
      ),
      false,
    );
  });

  it("builds fleet when fleet files changed", () => {
    assert.equal(
      appShouldBuild("apps/fleet", ["apps/fleet/src/App.tsx"], REPO_ROOT),
      true,
    );
  });

  it("builds driver when fuel-core package changes", () => {
    assert.equal(
      appShouldBuild(
        "apps/driver",
        ["packages/fuel-core/src/index.ts"],
        REPO_ROOT,
      ),
      true,
    );
  });

  it("skips haul when fuel-core package changes", () => {
    assert.equal(
      appShouldBuild(
        "apps/haul",
        ["packages/fuel-core/src/index.ts"],
        REPO_ROOT,
      ),
      false,
    );
  });
});

describe("no app makes a deployment on every push", () => {
  const workflow = readFileSync(join(REPO_ROOT, ".github/workflows/vercel-path-deploy.yml"), "utf8");
  for (const app of APPS) {
    it(`${app.label}: Git deploys are off and its Deploy Hook reaches the job`, () => {
      const settings = JSON.parse(readFileSync(join(REPO_ROOT, app.appDir, "vercel.json"), "utf8"));
      assert.equal(settings.git?.deploymentEnabled, false);
      assert.ok(workflow.includes(`${app.secret}: \${{ secrets.${app.secret} }}`), app.secret);
    });
  }
});

describe("what is live, from Vercel's own commit statuses", () => {
  const now = Date.parse("2027-01-01T16:00:00Z");
  const status = (state, description, createdAt = "2027-01-01T15:00:00Z", context = "Vercel – roam-plug") => ({
    context,
    state,
    description,
    createdAt,
  });
  const limited = status("FAILURE", "Deployment rate limited — retry in 24 hours.");
  const done = status("SUCCESS", "Deployment has completed");

  it("a held-back or cancelled version is not live", () => {
    const commits = [
      { sha: "c4", statuses: [limited] },
      { sha: "c3", statuses: [status("SUCCESS", "Canceled by Ignored Build Step")] },
      { sha: "c2", statuses: [status("SUCCESS", "Deployment has completed", undefined, "Vercel – roam-plug-partners")] },
      { sha: "c1", statuses: [done] },
    ];
    assert.equal(liveCommit(commits, "roam-plug", now), "c1");
    assert.equal(liveCommit(commits, "roam-nexus", now), null);
  });

  it("a build under way counts, one stuck for long does not", () => {
    const pending = (at) => [{ sha: "c2", statuses: [status("PENDING", "", at)] }, { sha: "c1", statuses: [done] }];
    assert.equal(liveCommit(pending("2027-01-01T15:55:00Z"), "roam-plug", now), "c2");
    assert.equal(liveCommit(pending("2027-01-01T15:00:00Z"), "roam-plug", now), "c1");
  });

  it("the 3-hourly run retries held-back apps, not broken builds", () => {
    assert.equal(skipOnSchedule([limited], "roam-plug"), false);
    assert.equal(skipOnSchedule([status("FAILURE", "Deployment has failed")], "roam-plug"), true);
    assert.equal(skipOnSchedule([], "roam-plug"), false);
  });

  it("only an answer given after the hook fired counts", () => {
    assert.equal(hookResult([limited], "roam-plug", now), null);
    assert.equal(hookResult([limited], "roam-plug", Date.parse("2027-01-01T14:59:58Z")).ok, false);
    assert.equal(hookResult([status("PENDING", "")], "roam-plug", Date.parse("2027-01-01T14:59:58Z")).ok, true);
  });
});
