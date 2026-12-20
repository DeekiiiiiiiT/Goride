import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchPartDrawingUrl, listPartDrawings, type PartDrawing } from "../../part-pictures/partPicturesApi";
import { Blob, Btn, Card, Dialog, PIcon } from "../kit/pdbKit";

/**
 * The part page's picture spot: the catalogue drawing kept from the saved page this part came from (Dominion only).
 * No drawing yet → the area's icon, as before. Several drawings → step through them. Tap → large view.
 */
export function PartDrawingCard({
  partIds,
  world,
  areaName,
}: {
  partIds: string[];
  world: { from: string; to: string; icon: string };
  areaName?: string | null;
}) {
  const ids = [...new Set(partIds)].sort();
  const list = useQuery({
    queryKey: ["part-drawings", ids.join(",")],
    queryFn: () => listPartDrawings(ids),
    enabled: ids.length > 0,
    staleTime: 10 * 60_000,
  });
  const items = list.data?.items ?? [];
  const [index, setIndex] = useState(0);
  const [large, setLarge] = useState(false);
  useEffect(() => setIndex(0), [ids.join(",")]);
  const current: PartDrawing | undefined = items[Math.min(index, Math.max(0, items.length - 1))];

  const image = useQuery({
    queryKey: ["part-drawing", current?.kind, current?.id],
    queryFn: () => fetchPartDrawingUrl(current!),
    enabled: Boolean(current),
    staleTime: Infinity,
    gcTime: 0,
  });
  // gcTime 0: the blob URL is freed as soon as this drawing is off screen, so it is never reused after revoke.
  useEffect(() => {
    const url = image.data;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [image.data]);

  const placeholder = (
    <div className="flex aspect-[4/3] w-full items-center justify-center rounded-[16px] border border-[var(--pdb-border)] bg-[var(--pdb-raised)]">
      <Blob from={world.from} to={world.to} icon={world.icon} size={72} />
    </div>
  );

  const loading = list.isLoading || (Boolean(current) && image.isLoading);
  const failed = list.isError || image.isError;

  return (
    <Card className="flex flex-col items-center gap-3" testId="fp-drawing">
      {loading ? (
        <div className="aspect-[4/3] w-full animate-pulse rounded-[16px] bg-[var(--pdb-raised)]" data-testid="fp-drawing-loading" />
      ) : current && image.data ? (
        <button
          type="button"
          onClick={() => setLarge(true)}
          aria-label="Open the drawing large"
          className="flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-[16px] border border-[var(--pdb-border)] bg-[#ffffff]"
          data-testid="fp-drawing-image"
        >
          <img src={image.data} alt={`Catalogue drawing${current.label ? `, part ${current.label}` : ""}`} className="h-full w-full object-contain" />
        </button>
      ) : (
        placeholder
      )}

      {failed ? (
        <div className="flex flex-wrap items-center justify-center gap-2 text-[13px] text-[var(--pdb-muted)]" data-testid="fp-drawing-error">
          Couldn't load the drawing
          <Btn icon="refresh" onClick={() => { void list.refetch(); if (current) void image.refetch(); }}>Try again</Btn>
        </div>
      ) : null}

      {current?.label ? (
        <p className="inline-flex items-center gap-1 rounded-full bg-[var(--pdb-raised)] px-3 py-1 text-[13px] font-semibold">
          <PIcon name="push_pin" size={16} /> On the drawing: {current.label}
        </p>
      ) : areaName ? (
        <p className="text-[13px] text-[var(--pdb-muted)]">{areaName}</p>
      ) : null}

      {items.length > 1 ? (
        <div className="flex items-center gap-2" data-testid="fp-drawing-pager">
          <Btn icon="chevron_left" onClick={() => setIndex((i) => (i - 1 + items.length) % items.length)} aria-label="Previous drawing" />
          <span className="pdb-num min-w-[56px] text-center text-[13px] font-semibold">{Math.min(index, items.length - 1) + 1} of {items.length}</span>
          <Btn icon="chevron_right" onClick={() => setIndex((i) => (i + 1) % items.length)} aria-label="Next drawing" />
        </div>
      ) : null}

      {large && image.data ? (
        <Dialog title={current?.label ? `Drawing · ${current.label}` : "Drawing"} onClose={() => setLarge(false)} width={1100} testId="fp-drawing-large">
          <div className="flex max-h-[75vh] items-center justify-center overflow-auto rounded-[16px] bg-[#ffffff]">
            <img src={image.data} alt="Catalogue drawing, large" className="max-w-full object-contain" />
          </div>
        </Dialog>
      ) : null}
    </Card>
  );
}
