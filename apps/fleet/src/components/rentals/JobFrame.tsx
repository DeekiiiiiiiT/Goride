/** One full-screen job done in steps: New booking, Hand over, Take back. */
import React, { useEffect, useRef } from 'react';
import { ArrowRight, Check, X } from 'lucide-react';
import { useIsMobile } from '../ui/use-mobile';
import { cn } from '../ui/utils';
import { NotOnPhone, PhoneFixed, PhoneFooter, PhoneTitle } from '../phone/PhoneFrame';
import { btn, cardCls, headingFont, roundBtn } from './rentalLook';

export function JobFrame({ title, steps, step, onStep, canOpen, onClose, back, next, extra, pass, under, children, testId, phonePass = true }: {
  title: string; steps: string[]; /** 1, 2, 3… */ step: number; onStep: (n: number) => void; /** Steps that can be opened from the list. */ canOpen?: (n: number) => boolean; onClose: () => void; back?: () => void; next?: React.ReactNode; /** Beside the main button: a total. */ extra?: React.ReactNode;
  pass: React.ReactNode; /** Under the step bar on phones. */ under?: React.ReactNode; children: React.ReactNode; testId?: string; phonePass?: boolean;
}) {
  const phone = useIsMobile();
  const top = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    top.current?.scrollIntoView({ block: 'start' });
    top.current?.focus({ preventScroll: true });
  }, [step]);
  const open = (n: number) => n < step || Boolean(canOpen?.(n));
  const head = <div ref={top} tabIndex={-1} className="scroll-mt-24 outline-none" aria-label={`${title}, step ${step} of ${steps.length}: ${steps[step - 1]}`} role="group" />;
  if (phone) {
    return (
      <div data-testid={testId} className="space-y-4">
        <PhoneTitle title={title} cross onBack={onClose} nav={false} />
        <PhoneFixed>
          <div aria-label={`Step ${step} of ${steps.length}`} role="progressbar" aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={step}>
            <div className="mb-2 flex justify-between text-[13px] text-[#475569]"><span className="font-semibold text-[#0b1026]">{steps[step - 1]}</span><span>Step {step} of {steps.length}</span></div>
            <div className="flex gap-1.5">{steps.map((s, i) => <i key={s} className={cn('h-1.5 flex-1 rounded-full', i < step ? 'bg-gradient-to-r from-[#4f46e5] to-[#0284c7]' : 'bg-[#dfe3f3]')} />)}</div>
          </div>
        </PhoneFixed>
        {head}
        {phonePass ? under : null}
        {children}
        <PhoneFooter>
          <div className="w-full">
            {extra ? <div className="mb-2.5">{extra}</div> : null}
            <div className="flex gap-3 [&>button:last-child]:flex-1">{back ? <button type="button" className={btn.secondary} onClick={back}>Back</button> : null}{next}</div>
          </div>
        </PhoneFooter>
      </div>
    );
  }
  return (
    <div data-testid={testId}>
      <NotOnPhone>
        <div className="mb-5 flex items-center gap-4">
          <button type="button" aria-label="Close" className={roundBtn} onClick={onClose}><X className="h-5 w-5" aria-hidden /></button>
          <h1 className="text-[32px] font-extrabold leading-10 tracking-[-0.02em] text-[#0b1026]" style={headingFont}>{title}</h1>
        </div>
      </NotOnPhone>
      <div className="grid items-start gap-6 md:grid-cols-[190px_minmax(0,1fr)] xl:grid-cols-[230px_minmax(0,1fr)_320px]">
        <ol className={cn(cardCls, 'space-y-1 !p-3 md:sticky md:top-24')}>
          {steps.map((s, i) => {
            const n = i + 1, on = n === step, done = n < step;
            return (
              <li key={s}>
                <button type="button" disabled={!open(n) || on} aria-current={on ? 'step' : undefined} onClick={() => onStep(n)}
                  className={cn('flex min-h-11 w-full items-center gap-3 rounded-[14px] px-3 text-left text-[15px] font-semibold', on ? 'bg-gradient-to-r from-[#4f46e5] to-[#0284c7] text-white' : open(n) ? 'text-[#0b1026] hover:bg-[#f5f6fe]' : 'text-[#64748b]')}>
                  <span aria-hidden className={cn('flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[13px]', on ? 'bg-white/20' : done ? 'bg-[#d1fae5] text-[#065f46]' : 'bg-[#eef1f6]')}>{done ? <Check className="h-4 w-4" /> : n}</span>
                  <span className="min-w-0 flex-1">{s}</span>{on ? <ArrowRight className="h-4 w-4" aria-hidden /> : null}
                </button>
              </li>
            );
          })}
        </ol>
        <section className={cn(cardCls, 'min-w-0')}>
          {head}
          <div className="space-y-5">{children}</div>
          <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-[#eef0f6] pt-5">
            {back ? <button type="button" className={btn.secondary} onClick={back}>Back</button> : null}
            <div className="min-w-0 flex-1">{extra}</div>
            {next}
          </div>
        </section>
        <aside className="min-w-0 md:col-span-2 xl:sticky xl:top-24 xl:col-span-1">{pass}</aside>
      </div>
    </div>
  );
}
