import { FilesPage } from "./files/FilesPage";
import { MapPage } from "./map/MapPage";
import { PinsPage } from "./pins/PinsPage";

/** Map, Pins and Map files. Only people who may publish borders can change anything here; everyone else sees a "View only" chip. */
export function WorldMapsPage({ page, accessToken, canWrite }: { page: string; accessToken: string; canWrite: boolean }) {
  if (page === "world-places") return <PinsPage token={accessToken} canWrite={canWrite} />;
  if (page === "world-imports") return <FilesPage token={accessToken} canWrite={canWrite} />;
  return <MapPage token={accessToken} canWrite={canWrite} />;
}
