import { useCallback, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "../../services/api";
import { MY_PENDING_CATALOG_QUERY_KEY } from "../../hooks/useMyPendingCatalogRequests";

/** "Try again" on a car whose request to Roam wasn't saved. Says how it went, and gives back whether it's there now. */
export function useSendCarToRoam() {
  const queryClient = useQueryClient();
  const [sending, setSending] = useState(false);
  const send = useCallback(async (vehicleId: string): Promise<boolean> => {
    setSending(true);
    try {
      const said = await api.sendCarToRoam(vehicleId);
      if (said === "sent") toast.success("Sent to Roam");
      await Promise.all([queryClient.invalidateQueries({ queryKey: MY_PENDING_CATALOG_QUERY_KEY }), queryClient.invalidateQueries({ queryKey: ["vehicles"] })]);
      return true;
    } catch {
      toast.error("We couldn't send this car. Try again");
      return false;
    } finally {
      setSending(false);
    }
  }, [queryClient]);
  return { send, sending };
}
