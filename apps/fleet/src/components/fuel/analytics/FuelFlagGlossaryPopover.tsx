import React from 'react';
import { HelpCircle } from 'lucide-react';
import { Button } from '../../ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover';
import { ScrollArea } from '../../ui/scroll-area';
import { FUEL_FLAG_GLOSSARY } from './fuelFlagGlossary';

/** Every fuel flag, what it means and what to check. */
export function FuelFlagGuide() {
  return (
    <>
      {FUEL_FLAG_GLOSSARY.map((group) => (
        <section key={group.heading}>
          <h4 className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-2 max-md:text-[13px] max-md:normal-case max-md:tracking-normal max-md:text-slate-500">
            {group.heading}
          </h4>
          <ul className="space-y-3">
            {group.items.map((item) => (
              <li key={item.title}>
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 max-md:text-[15px]">
                  {item.title}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed max-md:text-[14px]">
                  {item.meaning}
                </p>
                {item.checks && item.checks.length > 0 && (
                  <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-xs leading-relaxed text-slate-600 dark:text-slate-400 max-md:text-[14px]">
                    {item.checks.map((c) => (
                      <li key={c}>{c}</li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

/** Compact (?) glossary beside Flagged Events Feed — keeps the board uncluttered. */
export function FuelFlagGlossaryPopover() {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-7 w-7 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          aria-label="What do fuel flags mean?"
          title="What do fuel flags mean?"
        >
          <HelpCircle className="h-4 w-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="rfu w-[min(100vw-2rem,22rem)] p-0" sideOffset={8}>
        <div className="border-b px-4 py-3">
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Fuel flag guide</p>
          <p className="text-xs text-slate-500 mt-0.5">
            What each alert means and why it matters.
          </p>
        </div>
        <ScrollArea className="h-[min(70vh,28rem)]">
          <div className="space-y-5 px-4 py-3">
            <FuelFlagGuide />
          </div>
        </ScrollArea>
      </PopoverContent>
    </Popover>
  );
}
