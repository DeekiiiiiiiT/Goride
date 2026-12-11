import { describe, expect, it, vi } from 'vitest';
import { RECON_STEP_ORDER } from '@roam/finance-core';
import { ReconApiError, type ReconRunPayload } from '../../../services/reconApi';
import { completeTollsAfterSeal } from './completeTollsAfterSeal';

function run(tolls: string, pendingUnits: number, version = 1, paused = false): ReconRunPayload {
  return {
    run: { version },
    evaluation: { steps: RECON_STEP_ORDER.map((id) => ({ id, status: id === 'tolls' ? tolls : 'locked' })) },
    calculator: { paused, pausedSince: null, pendingUnits, oldestPendingAgeSeconds: null, lastComputedAt: null },
  } as unknown as ReconRunPayload;
}

const refused = () => new ReconApiError('Cannot complete step while actionable items remain', 409);

describe('completeTollsAfterSeal', () => {
  it('waits for the recheck after the seal, then completes (the 23 Nov case)', async () => {
    const runs = [run('in_progress', 4), run('in_progress', 1), run('in_progress', 0, 2)];
    const fetchRun = vi.fn(async () => runs.shift() ?? run('in_progress', 0, 2));
    const completeTolls = vi.fn(async () => run('complete', 0, 3));
    const onWaiting = vi.fn();
    const out = await completeTollsAfterSeal({ fetchRun, completeTolls, onWaiting, sleep: async () => {} });
    expect(out.run.version).toBe(3);
    expect(completeTolls).toHaveBeenCalledTimes(1);
    expect(completeTolls).toHaveBeenCalledWith(2);
    expect(onWaiting).toHaveBeenCalledTimes(1);
  });

  it('finishes the Fuel step after Finalize once the recheck is done (11 Dec case)', async () => {
    const fuelRun = (status: string, pendingUnits: number, version = 1) =>
      ({
        run: { version },
        evaluation: { steps: RECON_STEP_ORDER.map((id) => ({ id, status: id === 'fuel' ? status : 'complete' })) },
        calculator: { paused: false, pausedSince: null, pendingUnits, oldestPendingAgeSeconds: null, lastComputedAt: null },
      }) as unknown as ReconRunPayload;
    const runs = [fuelRun('in_progress', 2), fuelRun('in_progress', 0, 5)];
    const fetchRun = vi.fn(async () => runs.shift() ?? fuelRun('in_progress', 0, 5));
    const completeTolls = vi.fn(async () => fuelRun('complete', 0, 6));
    const out = await completeTollsAfterSeal({ stepId: 'fuel', fetchRun, completeTolls, sleep: async () => {} });
    expect(completeTolls).toHaveBeenCalledTimes(1);
    expect(completeTolls).toHaveBeenCalledWith(5);
    expect(out.evaluation.steps.find((s) => s.id === 'fuel')?.status).toBe('complete');
  });
  it('tries again when the saved checks lag just behind the queue', async () => {
    const fetchRun = vi.fn(async () => run('in_progress', 0));
    const completeTolls = vi
      .fn<(v: number) => Promise<ReconRunPayload>>()
      .mockRejectedValueOnce(refused())
      .mockResolvedValueOnce(run('complete', 0));
    const out = await completeTollsAfterSeal({ fetchRun, completeTolls, sleep: async () => {} });
    expect(out.evaluation.steps.find((s) => s.id === 'tolls')?.status).toBe('complete');
    expect(completeTolls).toHaveBeenCalledTimes(2);
  });

  it('gives up when the recheck is done and a toll problem is really still open', async () => {
    const fetchRun = vi.fn(async () => run('in_progress', 0));
    const completeTolls = vi.fn(async () => {
      throw refused();
    });
    await expect(completeTollsAfterSeal({ fetchRun, completeTolls, sleep: async () => {} })).rejects.toThrow(
      /actionable/,
    );
    expect(completeTolls).toHaveBeenCalledTimes(2);
  });

  it('does nothing when the step is already complete', async () => {
    const completeTolls = vi.fn();
    await completeTollsAfterSeal({ fetchRun: async () => run('complete', 3), completeTolls, sleep: async () => {} });
    expect(completeTolls).not.toHaveBeenCalled();
  });

  it('does not wait on a paused calculator', async () => {
    const completeTolls = vi.fn(async () => run('complete', 5, 2, true));
    const sleep = vi.fn(async () => {});
    await completeTollsAfterSeal({ fetchRun: async () => run('in_progress', 5, 1, true), completeTolls, sleep });
    expect(sleep).not.toHaveBeenCalled();
    expect(completeTolls).toHaveBeenCalledTimes(1);
  });

  it('stops waiting after the time limit', async () => {
    let t = 0;
    const out = completeTollsAfterSeal({
      fetchRun: async () => run('in_progress', 2),
      completeTolls: vi.fn(),
      sleep: async (ms) => {
        t += ms;
      },
      now: () => t,
    });
    await expect(out).rejects.toThrow(/Still checking/);
  });

  it('passes other errors straight through', async () => {
    await expect(
      completeTollsAfterSeal({
        fetchRun: async () => run('in_progress', 0),
        completeTolls: async () => {
          throw new ReconApiError('Forbidden', 403);
        },
        sleep: async () => {},
      }),
    ).rejects.toThrow('Forbidden');
  });
});
