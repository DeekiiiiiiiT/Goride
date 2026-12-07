/**
 * B4 screen 1 (docs/stitch/manuals-choose-figure-dominion-prompt.txt): the book's "N tables to decide" card, and the
 * quieter "Already on the cars" card under it. Not drawn while the book has no unclear table; a failed read never blocks
 * the book's page (it says so in one line).
 */
import type { BookTablesAnswer } from "./manualsApi";
import { pagesText, tableItemName } from "./chooseFigureModel";
import { HEAD, LIcon } from "./library/libraryUi";

const PILL_TINT = ["bg-[#ede9fe] text-[#4500d8]", "bg-[#cffafe] text-[#1d1b3a]", "bg-[#ffe4e6] text-[#1d1b3a]", "bg-[#fff3d6] text-[#92400e]"];
const BOX = ["bg-[#ede9fe] border-[#6d4aff]", "bg-[#cffafe] border-[#0891b2]", "bg-[#ffe4e6] border-[#f43f5e]", "bg-[#fff3d6] border-[#d97706]"];

type Props = {
  answer: BookTablesAnswer | null;
  error: string;
  onDecide: (tableId: string) => void;
  onSeeThem: () => void;
};

export function ManualTablesToDecideCard({ answer, error, onDecide, onSeeThem }: Props) {
  if (error) {
    return (
      <p className="flex items-start gap-2 rounded-[20px] bg-[#ffffff]/75 px-6 py-4 text-[13px] text-[#5e5b7a]" data-testid="mlib-tables-error">
        <LIcon name="info" className="mt-0.5 text-[18px] text-[#6d4aff]" />
        The tables to decide could not be read ({error}). The rest of the page works.
      </p>
    );
  }
  if (!answer || !answer.tables.length) return null;
  const n = answer.tables.length;
  const offset = answer.page_offset ?? 0;
  const carCount = answer.cars.length;

  return (
    <>
      <section
        className="flex flex-col gap-6 rounded-[32px] border border-[#ffffff]/60 bg-[#ffffff]/75 p-6 shadow-[0_30px_80px_-20px_rgba(255,176,32,0.28)] backdrop-blur-xl lg:p-8"
        data-testid="mlib-tables-to-decide"
      >
        <div className="flex items-start gap-4">
          <div className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#fff3d6] shadow-[0_4px_16px_rgba(255,176,32,0.28)]">
            <LIcon name="wb_sunny" fill className="text-[24px] text-[#ffb020]" />
          </div>
          <div className="flex flex-col gap-1">
            <h3 className={`${HEAD} text-[22px] font-bold text-[#1d1b3a]`}>
              {n} table{n === 1 ? "" : "s"} to decide
            </h3>
            <p className="max-w-prose text-[15px] text-[#5e5b7a]">
              Roam put every other figure from this book on its cars. {n === 1 ? "This table prints" : "These tables print"} more than one
              figure for the same cars, so a person chooses.
            </p>
          </div>
        </div>

        {answer.tables.map((table) => {
          const f = table.figures.length;
          return (
            <article
              key={table.id}
              className="flex flex-col justify-between gap-6 rounded-[20px] border-l-[6px] border-[#ffb020] bg-[#ffffff] p-6 shadow-sm lg:flex-row lg:items-center"
              data-testid="mlib-table-line"
            >
              <div className="flex items-center gap-6">
                <div className="flex h-[88px] w-[68px] shrink-0 flex-col justify-between rounded-[8px] border border-[#e2ddf8] bg-[#ffffff] p-1 shadow-sm" aria-hidden="true">
                  <div className="h-1.5 w-8 rounded-full bg-[#e2ddf8]" />
                  <div className="grid grid-cols-2 gap-1">
                    {table.figures.slice(0, 4).map((fig, i) => (
                      <div key={fig.id} className={`${f > 2 ? "h-4" : "h-6"} rounded-[4px] border ${BOX[i % 4]}`} />
                    ))}
                  </div>
                  <div className="h-1.5 w-10 rounded-full bg-[#e2ddf8]" />
                </div>
                <div className="flex flex-col gap-2">
                  <h4 className={`${HEAD} text-[18px] font-bold text-[#1d1b3a]`}>
                    {tableItemName(table)} · {pagesText(table.pages, offset)}
                  </h4>
                  <div className="flex flex-wrap items-center gap-2">
                    {table.figures.map((fig, i) => (
                      <span key={fig.id} className={`rounded-full px-4 py-1 text-[13px] font-semibold tabular-nums ${PILL_TINT[i % 4]}`}>
                        {fig.value_text || "—"}
                      </span>
                    ))}
                  </div>
                  <p className="text-[13px] text-[#5e5b7a]">
                    {f} figure{f === 1 ? "" : "s"} for {carCount} car version{carCount === 1 ? "" : "s"}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-4">
                <span className="inline-flex items-center gap-1 rounded-full bg-[#fff3d6] px-4 py-1 text-[13px] font-semibold text-[#92400e] shadow-[0_4px_14px_rgba(255,176,32,0.28)]">
                  <LIcon name="wb_sunny" fill className="text-[16px] text-[#ffb020]" />
                  To decide
                </span>
                <button
                  type="button"
                  className="inline-flex min-h-[48px] items-center justify-center rounded-[14px] bg-gradient-to-r from-[#4500d8] to-[#6d4aff] px-6 text-[15px] font-semibold text-[#ffffff] shadow-[0_12px_28px_-8px_rgba(109,74,255,0.45)] transition-transform duration-150 hover:-translate-y-0.5"
                  onClick={() => onDecide(table.id)}
                  data-testid="mlib-table-decide"
                >
                  Decide →
                </button>
              </div>
            </article>
          );
        })}
      </section>

      {answer.on_cars > 0 ? (
        <section className="flex flex-col justify-between gap-4 rounded-[32px] border border-[#ffffff]/60 bg-[#ffffff]/65 px-8 py-6 backdrop-blur-xl sm:flex-row sm:items-center">
          <div className="flex items-center gap-4">
            <div className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#dcfce7] text-[#059669]">
              <LIcon name="check_circle" fill className="text-[22px]" />
            </div>
            <div>
              <h3 className={`${HEAD} text-[18px] font-bold text-[#1d1b3a]`}>Already on the cars</h3>
              <p className="text-[15px] text-[#5e5b7a]">
                {answer.on_cars} figure{answer.on_cars === 1 ? "" : "s"} from this book {answer.on_cars === 1 ? "is" : "are"} on their cars.
              </p>
            </div>
          </div>
          <button
            type="button"
            className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-[14px] border border-[#6d4aff]/25 bg-[#ffffff]/80 px-4 text-[15px] font-semibold text-[#4500d8] backdrop-blur-md hover:bg-[#ede9fe]/60"
            onClick={onSeeThem}
          >
            See them
          </button>
        </section>
      ) : null}
    </>
  );
}
