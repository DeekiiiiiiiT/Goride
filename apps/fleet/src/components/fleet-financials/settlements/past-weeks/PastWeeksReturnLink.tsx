import { peekPastWeeksReturn } from '../../../../utils/pastWeeksCleanupSession';
import { btn } from '../settlementsLook';

export function PastWeeksReturnLink({ onReturn }: { onReturn: () => void }) {
  if (peekPastWeeksReturn() == null) return null;
  return (
    <button type="button" className={btn.secondary} onClick={onReturn}>
      Back to clean-up
    </button>
  );
}
