/**
 * InDrive Wallet — one driver opened (Stitch Screen 2).
 * Two pots, then "How Roam got here": the last check plus everything since, laid out like a short
 * bank statement, so the owner can see exactly where each number comes from.
 */
import React from 'react';
import type { IndriveWalletSummary } from '../../../types/data';
import {
  Avatar,
  CheckChip,
  PotTiles,
  StatusChip,
  WalletPanel,
  cx,
  firstName,
  r,
  w,
  wDay,
  wj,
} from './walletUi';

export type PanelDriver = { driverId: string; name: string; summary: IndriveWalletSummary };

type Line = { label: string; sub?: string; main: number | null; bonus: number | null };

/** The statement lines; the last two numbers always equal the pots the card shows. */
export function howRoamGotHere(s: IndriveWalletSummary, name: string): { lines: Line[]; nowMain: number; nowBonus: number } {
  const check = s.lastCheck ?? null;
  const startMain = check ? Number(check.balance) || 0 : 0;
  const startBonus = check ? Number(check.bonusBalance) || 0 : 0;
  const loads = s.lifetimeLoads || 0;
  const bonuses = s.lifetimeBonuses || 0;
  const feesBonus = s.sinceFeesFromBonus ?? 0;
  const bonusRaw = startBonus + bonuses - feesBonus;
  // Older server without the split: the shown balance already includes any bonus overflow, so leave it out here.
  const feesMain = s.sinceFeesFromBalance ?? Math.max(0, loads + startMain + Math.min(bonusRaw, 0) - (s.balance ?? 0));
  const lines: Line[] = [
    check
      ? { label: `Your check · ${wDay(check.day, true)}`, sub: `What ${firstName(name)}'s InDrive app showed`, main: startMain, bonus: startBonus }
      : {
          label: `Starting point · ${wDay(s.countingFrom, true) || '52 weeks back'}`,
          sub: 'Never checked — Roam counts everything from here',
          main: 0,
          bonus: 0,
        },
    { label: 'Top-ups since then', main: loads, bonus: null },
    { label: 'Bonuses since then', main: null, bonus: bonuses },
    { label: "InDrive's fee on cash trips", main: -feesMain, bonus: null },
    { label: 'Fees paid by bonus', main: null, bonus: -feesBonus },
  ];
  if (bonusRaw < -0.005) {
    lines.push({
      label: 'Bonus ran out',
      sub: 'The rest of the fee came off the InDrive balance',
      main: bonusRaw,
      bonus: -bonusRaw,
    });
  }
  return { lines, nowMain: s.balance ?? s.estimatedBalance, nowBonus: s.bonusBalance ?? 0 };
}

function cell(v: number | null) {
  return v === null ? <span className={r.faint}>—</span> : wj(v);
}

export function IndriveDriverPanel({
  driver,
  periodLabel,
  canEdit,
  onClose,
  onTopUp,
  onBonus,
  onCheck,
}: {
  driver: PanelDriver;
  periodLabel: string;
  canEdit: boolean;
  onClose: () => void;
  onTopUp: () => void;
  onBonus: () => void;
  onCheck: () => void;
}) {
  const s = driver.summary;
  const total = s.estimatedBalance;
  const { lines, nowMain, nowBonus } = howRoamGotHere(s, driver.name);
  const feesFromBonus = s.periodFeesFromBonus ?? 0;
  const feesFromBalance = Math.max(0, (s.periodFees || 0) - feesFromBonus);

  return (
    <WalletPanel
      onClose={onClose}
      label={driver.name}
      testId="indrive-wallet-driver-panel"
      footer={
        <div className="grid grid-cols-3 gap-3">
          <button type="button" className={cx(w.btnPrimary, 'min-h-[48px]')} disabled={!canEdit} onClick={onTopUp}>
            Top up
          </button>
          <button type="button" className={cx(w.btnTeal, 'min-h-[48px]')} disabled={!canEdit} onClick={onBonus}>
            Add bonus
          </button>
          <button type="button" className={cx(w.btn, 'min-h-[48px] px-2')} disabled={!canEdit} onClick={onCheck}>
            Check balance
          </button>
        </div>
      }
    >
      <div className="flex items-center gap-4">
        <Avatar name={driver.name} size={56} short={total < -0.005} />
        <div className="min-w-0">
          <h2 className="text-[24px] leading-[32px] font-semibold tracking-[-0.01em]">{driver.name}</h2>
          <div className="flex flex-wrap gap-2 mt-1">
            <CheckChip day={s.lastCheck?.day} />
            <StatusChip total={total} />
          </div>
        </div>
      </div>

      <p className={cx(r.body, r.muted, 'mt-6')}>Total in InDrive</p>
      <p className={cx('text-[36px] leading-[44px] font-semibold tabular-nums tracking-[-0.02em]', total < -0.005 && r.red)}>{wj(total)}</p>
      <div className="mt-4">
        <PotTiles balance={nowMain} bonus={nowBonus} big />
      </div>

      <section className={cx(r.card, 'p-5 mt-6')}>
        <h3 className="text-[18px] leading-[26px] font-semibold">How Roam got here</h3>
        <table className="w-full mt-3">
          <thead>
            <tr>
              <th className={cx(r.small, r.muted, 'text-left font-medium pb-2')} />
              <th className={cx(r.small, r.muted, 'text-right font-medium pb-2 pl-3 whitespace-nowrap')}>InDrive balance</th>
              <th className={cx(r.small, r.muted, 'text-right font-medium pb-2 pl-3')}>Bonus</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.label} className={r.row}>
                <td className="py-3 pr-2 align-top">
                  <p className={r.body}>{l.label}</p>
                  {l.sub ? <p className={cx(r.small, r.muted)}>{l.sub}</p> : null}
                </td>
                <td className={cx(r.body, 'py-3 pl-3 text-right tabular-nums align-top whitespace-nowrap')}>{cell(l.main)}</td>
                <td className={cx(r.body, 'py-3 pl-3 text-right tabular-nums align-top whitespace-nowrap')}>{cell(l.bonus)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="flex items-center rounded-xl bg-[#eef2ff] dark:bg-[#1e1b4b] px-4 py-3 mt-1">
          <span className={cx('flex-1 font-medium', r.indigo)}>Now</span>
          <span className="text-[17px] font-semibold tabular-nums pl-3" data-testid="indrive-panel-now-main">{wj(nowMain)}</span>
          <span className="text-[17px] font-semibold tabular-nums pl-6" data-testid="indrive-panel-now-bonus">{wj(nowBonus)}</span>
        </div>
        <p className={cx(r.small, r.muted, 'mt-3')}>
          If the bonus runs out while paying a fee, the rest comes off the InDrive balance, the same as InDrive does.
        </p>
      </section>

      <section className={cx(r.card, 'p-5 mt-4')}>
        <h3 className="text-[18px] leading-[26px] font-semibold">{periodLabel}</h3>
        <dl className="mt-2">
          {[
            ['Top-ups', s.periodLoads],
            ['Bonuses', s.periodBonuses],
            ['InDrive fees', feesFromBalance],
            ['Fees paid by bonus', feesFromBonus],
          ].map(([k, v], i) => (
            <div key={String(k)} className={cx('flex justify-between py-2.5', i > 0 && r.row)}>
              <dt className={cx(r.body, r.muted)}>{k}</dt>
              <dd className={cx(r.body, 'tabular-nums')}>{wj(Number(v))}</dd>
            </div>
          ))}
        </dl>
      </section>
    </WalletPanel>
  );
}
