import React from 'react';
import { Lock } from 'lucide-react';
import { usePermissions } from '../../../../hooks/usePermissions';
import { TollV2DangerOutlineButton } from './TollV2Buttons';

export function TollV2SealedRibbon({
  onReopen,
}: {
  onReopen: () => void;
}) {
  const { can } = usePermissions();
  const canReopen = can('toll.manage');

  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#e0e7ff] bg-[#f5f6fe] px-4 py-3">
      <div className="flex items-center gap-2 text-[15px] font-medium text-[#0b1026]">
        <Lock className="h-4 w-4 text-[#475569]" aria-hidden />
        Sealed · Period locked and sealed
        {canReopen ? (
          <span className="text-[13px] font-normal text-[#475569]">· Owners and managers can reopen</span>
        ) : null}
      </div>
      {canReopen ? (
        <TollV2DangerOutlineButton type="button" onClick={onReopen}>
          Reopen tolls
        </TollV2DangerOutlineButton>
      ) : null}
      <p className="w-full text-[13px] text-[#475569] sm:w-auto">Reopen tolls to change it.</p>
    </div>
  );
}
