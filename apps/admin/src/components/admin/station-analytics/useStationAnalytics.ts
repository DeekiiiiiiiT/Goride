import { useQuery } from "@tanstack/react-query";
import { fetchReasonCounts, fetchStationAnalytics, type AnalyticsFilters } from "./stationAnalyticsApi";

export function useStationAnalytics(filters: AnalyticsFilters) {
  return useQuery({
    queryKey: ["station-analytics", filters.grade, filters.week, filters.pcode, filters.brand],
    queryFn: () => fetchStationAnalytics(filters),
    staleTime: 5 * 60 * 1000,
    placeholderData: (previous) => previous,
  });
}

/** Reasons (30 days). Under the "prices" key so the Prices page's refreshes update it too. */
export function useReasonCounts() {
  return useQuery({
    queryKey: ["prices", "overview", "reasons"],
    queryFn: fetchReasonCounts,
    staleTime: 5 * 60 * 1000,
  });
}
