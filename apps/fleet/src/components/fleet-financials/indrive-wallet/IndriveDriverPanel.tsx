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
  PotBar,
  PotTiles,
  StatusChip,
  WalletPanel,
  cx,
  firstName,
  headingFont,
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
  return v === null ? <span className={w.quiet}>—</span> : wj(v);
}

/** Rose below zero; money in shows indigo (InDrive balance) or teal (bonus). */
function tone(v: number | null, pot: 'main' | 'bonus') {
  if (v === null || Math.abs(v) < 0.005) return undefined;
  if (v < 0) return w.rose;
  return pot === 'bonus' ? w.teal : w.indigo;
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
  const short = total < -0.005;

  return (
    <WalletPanel
      onClose={onClose}
      label={driver.name}
      testId="indrive-wallet-driver-panel"
      footer={
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          <button type="button" className={cx(w.btnPrimary, 'col-span-2 w-full lg:col-span-1')} disabled={!canEdit} onClick={onTopUp}>
            Top up
          </button>
          <button type="button" className={cx(w.btnTeal, 'w-full px-3')} disabled={!canEdit} onClick={onBonus}>
            Add bonus
          </button>
          <button type="button" className={cx(w.btn, 'w-full px-3')} disabled={!canEdit} onClick={onCheck}>
            Check balance
          </button>
        </div>
      }
    >
      <div className="flex items-center gap-4">
        <Avatar name={driver.name} size={56} short={short} />
        <div className="min-w-0">
          <h2 className="hidden text-[24px] font-bold leading-[32px] tracking-[-0.01em] lg:block" style={headingFont}>
            {driver.name}
          </h2>
          <div className="mt-1 flex flex-wrap gap-2">
            <CheckChip day={s.lastCheck?.day} />
            <StatusChip total={total} />
          </div>
        </div>
      </div>

      <p className={cx('mt-6 text-[14px]', w.slate)}>Total in InDrive</p>
      <p
        className={cx('text-[36px] font-extrabold leading-[44px] tracking-[-0.02em] tabular-nums', short ? w.rose : 'text-[#3525cd] dark:text-[#a5b4fc]')}
        style={headingFont}
      >
        {wj(total)}
      </p>
      <div className="mt-4 space-y-3">
        <PotTiles balance={nowMain} bonus={nowBonus} big />
        <PotBar balance={nowMain} bonus={nowBonus} />
      </div>

      <section className={cx(w.card, 'mt-6 p-5')}>
        <h3 className="text-[17px] font-bold leading-6" style={headingFont}>How Roam got here</h3>
        <table className="mt-3 w-full">
          <thead>
            <tr>
              <th className="pb-2 text-left text-[13px] font-semibold" />
              <th className={cx('whitespace-nowrap pb-2 pl-3 text-right text-[13px] font-semibold', w.quiet)}>InDrive balance</th>
              <th className={cx('pb-2 pl-3 text-right text-[13px] font-semibold', w.quiet)}>Bonus</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.label} className="border-t border-[#eef0f6] dark:border-slate-800">
                <td className="py-3 pr-2 align-top">
                  <p className="text-[15px] leading-[22px]">{l.label}</p>
                  {l.sub ? <p className={cx('text-[13px] leading-[18px]', w.quiet)}>{l.sub}</p> : null}
                </td>
                <td className={cx('whitespace-nowrap py-3 pl-3 text-right align-top text-[14px] tabular-nums', tone(l.main, 'main'))}>{cell(l.main)}</td>
                <td className={cx('whitespace-nowrap py-3 pl-3 text-right align-top text-[14px] tabular-nums', tone(l.bonus, 'bonus'))}>{cell(l.bonus)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-1 flex items-center rounded-2xl bg-[#f3f2ff] px-4 py-3 dark:bg-[#1e1b4b]/60">
          <span className={cx('flex-1 font-semibold', w.indigo)}>Now</span>
          <span className="pl-3 text-[17px] font-bold tabular-nums" data-testid="indrive-panel-now-main">{wj(nowMain)}</span>
          <span className="pl-6 text-[17px] font-bold tabular-nums" data-testid="indrive-panel-now-bonus">{wj(nowBonus)}</span>
        </div>
      </section>
      <p className={cx(w.help, 'mt-3')}>
        If the bonus runs out while paying a fee, the rest comes off the InDrive balance, the same as InDrive does.
      </p>

      <section className={cx(w.card, 'mt-4 p-5')}>
        <h3 className="text-[17px] font-bold leading-6" style={headingFont}>{periodLabel}</h3>
        <dl className="mt-2">
          {[
            ['Top-ups', s.periodLoads],
            ['Bonuses', s.periodBonuses],
            ['InDrive fees', feesFromBalance],
            ['Fees paid by bonus', feesFromBonus],
          ].map(([k, v], i) => (
            <div key={String(k)} className={cx('flex min-h-[44px] items-center justify-between py-2.5', i > 0 && 'border-t border-[#eef0f6] dark:border-slate-800')}>
              <dt className={cx('text-[15px]', w.slate)}>{k}</dt>
              <dd className="text-[15px] font-semibold tabular-nums">{wj(Number(v))}</dd>
            </div>
          ))}
        </dl>
      </section>
    </WalletPanel>
  );
}
