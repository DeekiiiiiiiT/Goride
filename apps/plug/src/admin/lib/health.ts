import { count, dayWord, isoDay, time } from './format';
import type { Light } from '../ui/board';

export type JobState = 'fine' | 'new' | 'broken' | 'late' | 'missing' | 'stopped';
type Sends = { state: 'fine' | 'some' | 'broken'; since: string | null; count: number };
export type Job = { job: string; state: JobState; lastAt: string | null; since: string | null };
export type Health = { emails: Sends; alerts: Sends; scans: { state: 'fine' | 'near' | 'full'; used: number; most: number }; jobs: Job[]; problems: number };

const JOBS: Record<string, string> = {
  'partners-morning-list': "Shops' morning list", 'partners-morning-email': 'Morning emails', 'partners-morning-push': 'Morning phone alerts', 'partners-hold-asks': 'Asks to hold a part', 'partners-orders': 'Orders to mechanics', 'plug-bus-check': 'Bus timetable check', 'plug-ta-check': 'Transport Authority check', 'plug-ta-clean': 'Transport Authority clean-up', 'plug-daily-alerts': 'Daily reminders to people', 'plug-messages': 'Messages', 'plug-messages-clean': 'Clean up message lists',
  'partners-closing-notice': 'Closing notices', 'partners-photo-clean-up': 'Clean up photos', 'partners-clean-up': 'Clean up old records', 'partners-old-businesses': 'Delete closed businesses', 'plug-paper-reads-clean': 'Clean up paper scans',
};
export const jobName = (j: string) => JOBS[j] ?? j;
export const JOB: Record<JobState, ['ok' | 'low' | 'out' | 'plain', string, string]> = { fine: ['ok', 'check_circle', 'Fine'], new: ['plain', 'schedule', 'Not run yet'], broken: ['out', 'error', 'Not working'], late: ['out', 'schedule', "Didn't run"], missing: ['out', 'link_off', 'Not set up'], stopped: ['out', 'pause_circle', 'Stopped'] };
/** Today, 7:00 AM; 24 Dec 2026, 7:00 AM */
export const when = (v: string | null) => (v ? `${isoDay(v) === isoDay() ? 'Today' : dayWord(v)}, ${time(v)}` : '—');
const since = (v: string | null) => (v ? `Since ${when(v).replace(/^[TY]/, (c) => c.toLowerCase())}` : '');

type Trouble = { key: string; icon: string; title: string; text: string };
/** What isn't working, in words. The timer that starts every job stopping is one thing, not ten. */
export function troubles(h: Health): Trouble[] {
  const out: Trouble[] = []; const stopped = h.jobs.find((j) => j.state === 'stopped');
  if (h.emails.state === 'broken') out.push({ key: 'emails', icon: 'mail', title: "Emails aren't going out", text: `${since(h.emails.since)}. ${count(h.emails.count)} didn't go.` });
  if (h.alerts.state === 'broken') out.push({ key: 'alerts', icon: 'notifications', title: "Phone alerts aren't going out", text: `${since(h.alerts.since)}. ${count(h.alerts.count)} didn't go.` });
  if (h.scans.state === 'full') out.push({ key: 'scans', icon: 'document_scanner', title: 'No paper scans left', text: `All ${count(h.scans.most)} were used in the last 24 hours.` });
  if (h.scans.state === 'near') out.push({ key: 'scans', icon: 'document_scanner', title: 'Paper scans are running low', text: `${count(h.scans.used)} of ${count(h.scans.most)} were used in the last 24 hours.` });
  if (stopped) out.push({ key: 'jobs', icon: 'schedule', title: 'The daily jobs stopped', text: `${since(stopped.since)}.` });
  else for (const j of h.jobs) if (j.state === 'broken' || j.state === 'late' || j.state === 'missing') out.push({ key: j.job, icon: 'schedule', title: `${jobName(j.job)}: ${JOB[j.state][2].toLowerCase()}`, text: j.state === 'late' ? `Last ran ${when(j.lastAt)}.` : j.since ? `${since(j.since)}.` : '' });
  return out;
}
export const healthWord = (h: Health) => (h.problems ? `${h.problems} not working` : h.scans.state === 'near' ? 'Scans running low' : 'Fine');
export const healthLight = (h: Health): Light => (h.problems ? 'out' : h.emails.state === 'some' || h.alerts.state === 'some' || h.scans.state === 'near' ? 'low' : 'ok');
export const sendsWord = (s: Sends) => (s.state === 'fine' ? 'Fine' : s.state === 'some' ? `${count(s.count)} didn't go` : 'Not working');
export const sendsLight = (s: Sends): Light => (s.state === 'fine' ? 'ok' : s.state === 'some' ? 'low' : 'out');
