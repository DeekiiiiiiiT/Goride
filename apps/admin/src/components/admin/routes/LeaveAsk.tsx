import { Popup } from "@roam/platform-ops-ui";
import { answerLeave, usePending } from "./leave";
/** Asks once, on whatever page of the section has work that isn't saved. */
export function LeaveAsk() {
  if (!usePending()) return null;
  return <Popup title="Leave without saving?" onClose={() => answerLeave(false)} footer={<><button type="button" className="pm-btn" onClick={() => answerLeave(false)}>Keep going</button><button type="button" className="pm-btn pm-btn-stopmain" onClick={() => answerLeave(true)}>Leave</button></>}><p>What you changed isn't saved.</p></Popup>;
}
