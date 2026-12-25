import { useEffect, useRef } from 'react';
import { onPlugClick } from '../../shell/actions';
import { bindScreen } from '../../shell/bind';


export function EmptyInboxScreen() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (ref.current) bindScreen("50b-empty-inbox.html", ref.current); }, []);
  return (
    <div ref={ref} data-plug-screen={"50b-empty-inbox.html"} className={"bg-background text-on-surface font-body-md antialiased min-h-screen flex justify-center selection:bg-secondary-fixed selection:text-on-secondary-fixed"}>
      <div className={"w-full max-w-[390px] min-h-screen bg-background flex flex-col relative shadow-2xl overflow-hidden"}>
        <header className={"sticky top-0 z-40 bg-surface-container-lowest/90 backdrop-blur-md transition-colors shadow-sm"}>
          <div className={"h-2 w-full pt-safe"} />
          <div className={"flex items-center justify-between px-4 h-14"}>
            <button onClick={onPlugClick} aria-label={"Go back"} className={"flex items-center justify-center w-10 h-10 -ml-1 rounded-full text-on-surface hover:bg-surface-container-high/50 active:scale-95 transition-all"} type={"button"} data-act={"arrow-back"} data-way-out={"back"}>
              <span className={"material-symbols-outlined text-[24px]"}>
                arrow_back
              </span>
            </button>
            <h1 className={"font-headline-sm text-headline-sm font-bold text-on-surface tracking-tight"}>
              Inbox
            </h1>
            <button onClick={onPlugClick} aria-label={"Inbox options"} className={"flex items-center justify-center w-10 h-10 -mr-1 rounded-full text-on-surface hover:bg-surface-container-high/50 active:scale-95 transition-all"} type={"button"} data-act={"tune"}>
              <span className={"material-symbols-outlined text-[22px]"}>
                tune
              </span>
            </button>
          </div>
          <div className={"flex px-4 pt-1 pb-2.5 gap-2 border-b border-outline-variant/30"}>
            <button onClick={onPlugClick} className={"px-3.5 py-1.5 rounded-full bg-secondary text-on-secondary font-label-md text-label-md font-semibold transition-all shadow-sm"} data-act={"all-updates"}>
              All Updates
            </button>
            <button onClick={onPlugClick} className={"px-3.5 py-1.5 rounded-full bg-surface-container-low text-on-surface-variant font-label-md text-label-md font-semibold hover:bg-surface-container hover:text-on-surface transition-all"} data-act={"parish-alerts"}>
              Parish Alerts
            </button>
            <button onClick={onPlugClick} className={"px-3.5 py-1.5 rounded-full bg-surface-container-low text-on-surface-variant font-label-md text-label-md font-semibold hover:bg-surface-container hover:text-on-surface transition-all"} data-act={"receipts"}>
              Receipts
            </button>
          </div>
        </header>
        <main className={"flex-1 flex flex-col items-center justify-center px-6 py-8 relative z-10 text-center"}>
          <div className={"absolute w-64 h-64 bg-secondary-fixed-dim/20 rounded-full blur-3xl pointer-events-none -translate-y-6"} />
          <div className={"relative z-10 mb-2 flex items-center justify-center"}>
            <div className={"relative p-2 rounded-full transition-transform active:scale-95 duration-300"}>
              <span aria-hidden="true" className={"flex h-28 w-28 items-center justify-center rounded-full bg-primary/10 text-primary"}>
                <span className={"material-symbols-outlined text-[56px]"}>
                  inbox
                </span>
              </span>
            </div>
          </div>
          <h2 className={"font-headline-md text-headline-md text-on-surface font-extrabold tracking-tight mt-3"}>
            Nothing waiting
          </h2>
          <p className={"font-body-md text-body-md text-on-surface-variant max-w-[270px] mt-2 leading-relaxed"}>
            Approvals and place updates will show up here.
          </p>
          <div className={"inline-flex items-center gap-1.5 mt-5 px-3 py-1 bg-surface-container-low border border-outline-variant/40 rounded-full text-on-surface-variant font-label-sm text-label-sm"}>
            <span className={"w-1.5 h-1.5 rounded-full bg-green-600 animate-pulse"} />
            <span>
              Synced with Road Network
            </span>
          </div>
          <div className={"w-full mt-7 flex flex-col gap-3 max-w-[280px]"}>
            <button onClick={onPlugClick} className={"w-full min-h-[48px] px-5 py-2.5 rounded-xl border-[1.5px] border-secondary text-secondary font-label-lg text-label-lg font-bold flex items-center justify-center gap-2 hover:bg-secondary-fixed/30 active:scale-[0.98] transition-all bg-surface-container-lowest/60 backdrop-blur-sm shadow-sm"} type={"button"} data-act={"explore-recent-activity"}>
              <span className={"material-symbols-outlined text-[20px]"}>
                history
              </span>
              <span>
                Explore recent activity
              </span>
            </button>
            <button onClick={onPlugClick} className={"w-full py-2.5 text-on-surface-variant hover:text-on-surface font-label-md text-label-md font-semibold transition-colors flex items-center justify-center gap-1"} type={"button"} data-act={"check-your-contributions"}>
              <span>
                Check your contributions
              </span>
              <span className={"material-symbols-outlined text-[16px]"}>
                chevron_right
              </span>
            </button>
          </div>
        </main>
      </div>
    </div>
  );
}
