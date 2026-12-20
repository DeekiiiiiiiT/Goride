// Stitch: Add parts screen 17 (Bulk upload: how to fix the file).
import { PIcon } from "../kit/pdbKit";

export function ImportRemediationGuide({ messages }: { messages: string[] }) {
  if (!messages.length) return null;
  return (
    <div className="flex flex-col gap-2 rounded-[24px] bg-[var(--pdb-raised)] p-4 md:p-5">
      <h4 className="pdb-head flex items-center gap-2 text-[15px] font-bold text-[var(--pdb-text)]">
        <PIcon name="build" className="text-[18px] text-[var(--pdb-accent)]" />
        How to fix it
      </h4>
      {messages.map((msg) => (
        <p key={msg} className="text-[14px] text-[var(--pdb-muted)]">{msg}</p>
      ))}
    </div>
  );
}
