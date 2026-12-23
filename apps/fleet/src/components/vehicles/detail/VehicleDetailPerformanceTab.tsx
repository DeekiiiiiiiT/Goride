import React from 'react';
import { Clock, MapPin, Activity } from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
} from 'recharts';
import { SafeResponsiveContainer as ResponsiveContainer } from '../../ui/SafeResponsiveContainer';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../ui/card';
import { TabsContent } from '../../ui/tabs';
import { PhoneFixed } from '../../phone/PhoneFrame';
import { PhoneStats } from '../../phone/PhoneStats';
import { ErrorBoundary } from '../../ui/ErrorBoundary';

export type VehicleDetailPerformanceAnalytics = {
  trendData: Array<{ date: string; fullDate: Date; earnings: number; trips: number }>;
  activityByHour: Array<{ hour: number; name: string; trips: number; earnings: number }>;
  metrics: {
    earningsPerTrip: number;
    earningsPerKm: number;
    earningsPerHour: number;
    totalDistance: number;
    periodTripCount: number;
  };
};

function jmd(n: number): string {
  const value = Number.isFinite(n) ? n : 0;
  return `J$${value.toLocaleString('en-JM', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export interface VehicleDetailPerformanceTabProps {
  analytics: VehicleDetailPerformanceAnalytics;
  /** Phone: the days row, still above the numbers. */
  period?: React.ReactNode;
}

export function VehicleDetailPerformanceTab({ analytics, period }: VehicleDetailPerformanceTabProps) {
  return (
          <TabsContent value="performance" className="space-y-6 mt-6 max-md:space-y-3">
              {period ? <PhoneFixed order={5}>{period}</PhoneFixed> : null}
              <ErrorBoundary name="PerformanceCharts">
                <PhoneStats
                  label="Earnings"
                  items={[
                    { label: 'Per hour', value: jmd(analytics.metrics.earningsPerHour) },
                    { label: 'Per trip', value: jmd(analytics.metrics.earningsPerTrip) },
                    { label: 'Per km', value: jmd(analytics.metrics.earningsPerKm) },
                    { label: 'Trips', value: `${analytics.metrics.periodTripCount} · ${Math.round(analytics.metrics.totalDistance).toLocaleString()} km` },
                  ]}
                >
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <Card>
                      <CardContent className="p-6">
                          <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
                              <Clock className="h-5 w-5" aria-hidden />
                          </span>
                          <p className="text-sm font-medium text-slate-500">Earnings per hour</p>
                          <h3 className="mt-1 text-[28px] font-extrabold tabular-nums text-slate-900 md:text-[32px] dark:text-slate-50">{jmd(analytics.metrics.earningsPerHour)}</h3>
                          <p className="text-xs text-slate-500 mt-1">
                              From trip duration in selected period
                          </p>
                      </CardContent>
                  </Card>
                  <Card>
                      <CardContent className="p-6">
                          <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-indigo-50 text-indigo-600">
                              <MapPin className="h-5 w-5" aria-hidden />
                          </span>
                          <p className="text-sm font-medium text-slate-500">Earnings per trip</p>
                          <h3 className="mt-1 text-[28px] font-extrabold tabular-nums text-slate-900 md:text-[32px] dark:text-slate-50">{jmd(analytics.metrics.earningsPerTrip)}</h3>
                          <p className="text-xs text-slate-500 mt-1">
                              Based on {analytics.metrics.periodTripCount} trips
                          </p>
                      </CardContent>
                  </Card>
                  <Card>
                      <CardContent className="p-6">
                          <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-amber-50 text-amber-600">
                              <Activity className="h-5 w-5" aria-hidden />
                          </span>
                          <p className="text-sm font-medium text-slate-500">Earnings per km</p>
                          <h3 className="mt-1 text-[28px] font-extrabold tabular-nums text-slate-900 md:text-[32px] dark:text-slate-50">{jmd(analytics.metrics.earningsPerKm)}</h3>
                          <p className="text-xs text-slate-500 mt-1">
                              {Math.round(analytics.metrics.totalDistance).toLocaleString()} km in period
                          </p>
                      </CardContent>
                  </Card>
              </div>

              </PhoneStats>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 max-md:gap-3">
                  <Card>
                      <CardHeader>
                          <CardTitle>Earnings trend</CardTitle>
                          <CardDescription className="max-md:hidden">Daily earnings for the selected period</CardDescription>
                      </CardHeader>
                      <CardContent className="h-[300px] max-md:h-[200px]">
                          <ResponsiveContainer width="100%" height="100%" minHeight={160}>
                              <BarChart data={analytics.trendData}>
                                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                                  <XAxis dataKey="date" fontSize={12} tickLine={false} axisLine={false} />
                                  <YAxis fontSize={12} tickLine={false} axisLine={false} tickFormatter={(value) => `J$${Number(value).toLocaleString('en-JM')}`} />
                                  <RechartsTooltip formatter={(value) => [jmd(Number(value)), 'Earnings']} />
                                  <Bar dataKey="earnings" fill="#6366f1" radius={[4, 4, 0, 0]} />
                              </BarChart>
                          </ResponsiveContainer>
                      </CardContent>
                  </Card>
                  <Card>
                      <CardHeader>
                          <CardTitle>Hourly activity</CardTitle>
                          <CardDescription className="max-md:hidden">Peak earning hours</CardDescription>
                      </CardHeader>
                      <CardContent className="h-[300px] max-md:h-[200px]">
                          <ResponsiveContainer width="100%" height="100%" minHeight={160}>
                              <BarChart data={analytics.activityByHour}>
                                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                                  <XAxis dataKey="name" fontSize={12} tickLine={false} axisLine={false} interval={2} />
                                  <YAxis fontSize={12} tickLine={false} axisLine={false} />
                                  <RechartsTooltip />
                                  <Bar dataKey="trips" fill="#10b981" radius={[4, 4, 0, 0]} name="Trips" />
                              </BarChart>
                          </ResponsiveContainer>
                      </CardContent>
                  </Card>
                </div>
              </ErrorBoundary>
          </TabsContent>
  );
}
