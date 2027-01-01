/**
 * Roam Fleet Admin → Settings (Stitch `settings_general` + `settings_announcements`; other tabs in the same style).
 * Reads and saves the same fleet settings record as the old ProductLineSettingsPage (GET/PUT /admin/platform-settings).
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { API_ENDPOINTS, withSettingsSegmentHeaders } from '@roam/api-client';
import {
  DEFAULT_FLEET_SETTINGS,
  defaultSettingsForSegment,
  mergeSettings,
  type AnnouncementSettings,
  type AnnouncementType,
  type AppUpdateSettings,
  type FleetProductSettings,
  type RegistrationMode,
  type SecurityPolicies,
} from '@roam/platform-settings';
import type { AdminRoute, SettingsTab } from './adminRoute';
import { Button, Card, Chip, cx, dateLabel, ErrorState, Field, FilterPills, Icon, IconCircle, inputCls, LoadingRows, Overlay, PageHeader, useViewOnly, type Tone } from './ui';

type Settings = FleetProductSettings;

const DEFAULTS: Settings = { ...DEFAULT_FLEET_SETTINGS, ...(defaultSettingsForSegment('fleet') as Partial<Settings>) };

const CURRENCIES = [
  ['JMD', 'JMD — Jamaican Dollar'],
  ['USD', 'USD — US Dollar'],
  ['GBP', 'GBP — British Pound'],
  ['EUR', 'EUR — Euro'],
  ['CAD', 'CAD — Canadian Dollar'],
  ['TTD', 'TTD — Trinidad & Tobago Dollar'],
  ['BBD', 'BBD — Barbados Dollar'],
];
const TIMEZONES = [
  ['America/Jamaica', 'America/Jamaica — Jamaica'],
  ['America/New_York', 'America/New_York — US Eastern'],
  ['America/Chicago', 'America/Chicago — US Central'],
  ['America/Denver', 'America/Denver — US Mountain'],
  ['America/Los_Angeles', 'America/Los_Angeles — US Pacific'],
  ['America/Toronto', 'America/Toronto — Canada Eastern'],
  ['America/Port_of_Spain', 'America/Port_of_Spain — Trinidad & Tobago'],
  ['America/Barbados', 'America/Barbados — Barbados'],
  ['America/Panama', 'America/Panama — Panama'],
  ['America/Bogota', 'America/Bogota — Colombia'],
  ['Europe/London', 'Europe/London — United Kingdom'],
  ['UTC', 'UTC — Coordinated Universal Time'],
];

const FEATURES: Array<{ key: keyof FleetProductSettings['enabledModules']; label: string; body: string; icon: string }> = [
  { key: 'fuelManagement', label: 'Fuel', body: 'Fuel logs, gas cards and fuel costs.', icon: 'local_gas_station' },
  { key: 'tollManagement', label: 'Tolls', body: 'Toll payments and toll costs.', icon: 'toll' },
  { key: 'driverPortal', label: 'Driver app', body: 'Drivers see their trips, pay and logs.', icon: 'smartphone' },
  { key: 'fleetEquipment', label: 'Equipment', body: 'Track the equipment on each car.', icon: 'build' },
  { key: 'claimableLoss', label: 'Claimable loss', body: 'Losses a company can claim back.', icon: 'request_quote' },
  { key: 'performanceAnalytics', label: 'Performance', body: 'Charts of how each car and driver is doing.', icon: 'monitoring' },
];

const SIGNUP_MODES: Array<{ value: RegistrationMode; label: string; body: string; icon: string }> = [
  { value: 'open', label: 'Anyone can sign up', body: 'Any company can create an account.', icon: 'public' },
  { value: 'invite_only', label: 'Invite only', body: 'Sign-up is closed. Only accounts Roam makes can get in.', icon: 'lock' },
  { value: 'domain_restricted', label: 'Approved email domains', body: 'Only emails from the domains you list can sign up.', icon: 'alternate_email' },
];

const KINDS: Array<{ value: AnnouncementType; label: string; icon: string; tone: Tone; banner: string }> = [
  { value: 'info', label: 'Info', icon: 'info', tone: 'sky', banner: 'bg-[#e0f2fe] text-[#075985]' },
  { value: 'warning', label: 'Warning', icon: 'warning', tone: 'amber', banner: 'bg-[#fef3c7] text-[#92400e]' },
  { value: 'critical', label: 'Urgent', icon: 'error', tone: 'rose', banner: 'bg-[#ffe4e6] text-[#9f1239]' },
];

function Toggle({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center disabled:opacity-40"
    >
      <span className={cx('relative h-7 w-12 rounded-full transition-colors', on ? 'bg-[#0d9488]' : 'bg-[#cbd5e1]')}>
        <span className={cx('absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-transform', on ? 'translate-x-6' : 'translate-x-1')} />
      </span>
    </button>
  );
}

function ToggleRow({ icon, tone = 'teal', label, body, on, onChange }: { icon: string; tone?: Tone; label: string; body?: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center gap-4 py-3">
      <IconCircle tone={on ? tone : 'neutral'} icon={icon} />
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-[#0f172a]">{label}</p>
        {body ? <p className="text-[14px] text-[#64748b]">{body}</p> : null}
      </div>
      <Toggle on={on} onChange={onChange} label={label} />
    </div>
  );
}

const TABS: Array<{ id: SettingsTab; label: string }> = [
  { id: 'general', label: 'General' },
  { id: 'features', label: 'Features' },
  { id: 'sign-up', label: 'Sign-up' },
  { id: 'security', label: 'Security' },
  { id: 'announcements', label: 'Announcements' },
  { id: 'app-version', label: 'App version' },
];

export function SettingsPage({ token, tab, go }: { token: string; tab: SettingsTab; go: (r: AdminRoute) => void }) {
  const viewOnly = useViewOnly();
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch(`${API_ENDPOINTS.admin}/admin/platform-settings`, {
        headers: withSettingsSegmentHeaders('fleet', { Authorization: `Bearer ${token}` }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
      setSettings(body.settings ? mergeSettings(DEFAULTS, body.settings) : DEFAULTS);
      setDirty(false);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Could not load settings.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async () => {
    setSaving(true);
    setSaved(false);
    setSaveError(null);
    try {
      const res = await fetch(`${API_ENDPOINTS.admin}/admin/platform-settings`, {
        method: 'PUT',
        headers: withSettingsSegmentHeaders('fleet', { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }),
        body: JSON.stringify(settings),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
      setSettings((s) => ({ ...s, updatedAt: body.settings?.updatedAt ?? new Date().toISOString() }));
      setDirty(false);
      setSaved(true);
      window.setTimeout(() => setSaved(false), 3000);
    } catch (e) {
      setSaveError(`Could not save: ${e instanceof Error ? e.message : 'unknown error'}`);
    } finally {
      setSaving(false);
    }
  };

  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => {
    setSettings((s) => ({ ...s, [key]: value }));
    setDirty(true);
  };
  const setSec = (patch: Partial<SecurityPolicies>) => set('securityPolicies', { ...settings.securityPolicies, ...patch });
  const setAnn = (patch: Partial<AnnouncementSettings>) => set('announcement', { ...settings.announcement, ...patch });

  const header = (
    <PageHeader
      title="Settings"
      subtitle="How Roam Fleet works for every company."
      actions={
        <>
          {dirty ? <Chip tone="amber">Not saved</Chip> : null}
          {dirty ? (
            <Button onClick={() => void load()} disabled={saving}>
              Discard
            </Button>
          ) : null}
          <Button change kind="primary" icon={saved ? 'check' : 'save'} disabled={!dirty || saving || loading} onClick={() => void save()}>
            {saving ? 'Saving…' : saved ? 'Saved' : 'Save changes'}
          </Button>
        </>
      }
    />
  );

  return (
    <div>
      {header}
      <div className="mb-6">
        <FilterPills<SettingsTab> value={tab} onChange={(t) => go({ page: 'settings', tab: t })} options={TABS} />
      </div>
      {saveError ? (
        <p role="alert" className="mb-6 rounded-[14px] bg-[#fff1f2] px-4 py-3 text-[14px] text-[#be123c]">
          {saveError}
        </p>
      ) : null}
      {loading ? (
        <LoadingRows rows={5} />
      ) : loadError ? (
        <ErrorState title={loadError} onRetry={() => void load()} />
      ) : (
        <fieldset disabled={viewOnly} className="m-0 min-w-0 border-0 p-0">
          {tab === 'general' ? <GeneralTab s={settings} set={set} /> : null}
          {tab === 'features' ? <FeaturesTab s={settings} set={set} /> : null}
          {tab === 'sign-up' ? <SignUpTab s={settings} set={set} /> : null}
          {tab === 'security' ? <SecurityTab s={settings} setSec={setSec} token={token} /> : null}
          {tab === 'announcements' ? <AnnouncementsTab s={settings} setAnn={setAnn} /> : null}
          {tab === 'app-version' ? <AppVersionTab s={settings} set={set} /> : null}
          <p className="mt-6 flex items-center gap-2 text-[13px] text-[#64748b]">
            <Icon name="info" className="text-[18px]" />
            Saving changes it for every company.{settings.updatedAt ? ` Last saved ${dateLabel(settings.updatedAt)}.` : ''}
          </p>
        </fieldset>
      )}
    </div>
  );
}

type SetFn = <K extends keyof Settings>(key: K, value: Settings[K]) => void;

function GeneralTab({ s, set }: { s: Settings; set: SetFn }) {
  const ann = s.announcement;
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div className="space-y-6">
        <Card title="Roam Fleet" titleIcon={<IconCircle tone="teal" icon="tune" size={32} />}>
          <div className="space-y-5">
            <Field label="Name shown to companies">
              <input className={inputCls} value={s.platformName} onChange={(e) => set('platformName', e.target.value)} />
            </Field>
            <div className="grid gap-5 md:grid-cols-2">
              <Field label="Default currency">
                <select className={inputCls} value={s.defaultCurrency} onChange={(e) => set('defaultCurrency', e.target.value)}>
                  {CURRENCIES.map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Time zone">
                <select className={inputCls} value={s.fleetTimezone} onChange={(e) => set('fleetTimezone', e.target.value)}>
                  {TIMEZONES.map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label="Welcome message" help="Sent to a company when its account is ready.">
              <textarea
                className={cx(inputCls, 'min-h-[96px] py-3')}
                value={s.welcomeEmailMessage}
                placeholder="Welcome to Roam Fleet! Your account has been set up..."
                onChange={(e) => set('welcomeEmailMessage', e.target.value)}
              />
            </Field>
            <Field label="Version">
              <input className={cx(inputCls, 'max-w-[200px]')} value={s.platformVersion} onChange={(e) => set('platformVersion', e.target.value)} />
            </Field>
          </div>
        </Card>

        <Card>
          <div className="flex items-center gap-4">
            <IconCircle tone={s.maintenanceMode ? 'amber' : 'neutral'} icon="build" />
            <div className="min-w-0 flex-1">
              <h2 className="fa-head text-[18px] font-bold text-[#0f172a]">Maintenance mode</h2>
              <p className="text-[14px] text-[#64748b]">Show a "We'll be right back" page to every company.</p>
            </div>
            <Toggle on={s.maintenanceMode} onChange={(v) => set('maintenanceMode', v)} label="Maintenance mode" />
          </div>
          <div className="mt-4">
            <Field label="Message" help={`${s.maintenanceMessage.length}/200`}>
              <textarea
                className={cx(inputCls, 'min-h-[80px] py-3', !s.maintenanceMode && 'bg-[#f1f5f9] text-[#94a3b8]')}
                disabled={!s.maintenanceMode}
                value={s.maintenanceMessage}
                onChange={(e) => e.target.value.length <= 200 && set('maintenanceMessage', e.target.value)}
              />
            </Field>
          </div>
        </Card>
      </div>

      <Card title="At a glance" titleIcon={<IconCircle tone="sky" icon="visibility" size={32} />} className="self-start">
        <ul className="divide-y divide-[#e2e8f0]">
          {[
            { icon: 'verified_user', label: 'New companies need approval', value: s.requireApproval ? 'On' : 'Off', tone: s.requireApproval ? 'emerald' : 'neutral' },
            { icon: 'how_to_reg', label: 'Who can sign up', value: SIGNUP_MODES.find((m) => m.value === s.registrationMode)?.label ?? '—', tone: 'sky' },
            { icon: 'campaign', label: 'Banner showing to companies', value: ann.enabled && ann.message ? KINDS.find((k) => k.value === ann.type)?.label ?? 'On' : 'None', tone: ann.enabled && ann.message ? 'amber' : 'neutral' },
            { icon: 'build', label: 'Maintenance mode', value: s.maintenanceMode ? 'On' : 'Off', tone: s.maintenanceMode ? 'amber' : 'neutral' },
          ].map((r) => (
            <li key={r.label} className="flex items-center gap-3 py-3">
              <Icon name={r.icon} className="text-[#64748b]" />
              <span className="flex-1 text-[14px] font-medium text-[#0f172a]">{r.label}</span>
              <Chip tone={r.tone as Tone}>{r.value}</Chip>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

/** Who must update, and what the update panel says is new. Only for the app from Google Play; the website updates itself. */
function AppVersionTab({ s, set }: { s: Settings; set: SetFn }) {
  const app: AppUpdateSettings = s.appUpdate ?? { minBuild: null, whatsNew: [], whatsNewBuild: null };
  const change = (patch: Partial<AppUpdateSettings>) => set('appUpdate', { ...app, ...patch });
  const code = (text: string) => Number(text.replace(/\D/g, '').slice(0, 6)) || null;
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card title="Must update" titleIcon={<IconCircle tone="amber" icon="system_update" size={32} />} className="self-start">
        <Field label="Oldest version allowed" help="The Android version code, like 12. Phones below it must update. Empty: any version.">
          <input inputMode="numeric" className={cx(inputCls, 'max-w-[200px]')} value={app.minBuild ?? ''} placeholder="Any version" onChange={(e) => change({ minBuild: code(e.target.value) })} />
        </Field>
      </Card>
      <Card title="What's new" titleIcon={<IconCircle tone="teal" icon="auto_awesome" size={32} />}>
        <div className="space-y-5">
          <div className="space-y-2">
            {[0, 1, 2].map((i) => (
              <input
                key={i}
                aria-label={`What's new, line ${i + 1}`}
                maxLength={40}
                className={inputCls}
                value={app.whatsNew[i] ?? ''}
                onChange={(e) => change({ whatsNew: [0, 1, 2].map((n) => (n === i ? e.target.value : app.whatsNew[n] ?? '')) })}
              />
            ))}
          </div>
          <Field label="New in version" help="Only phones older than this version see the lines.">
            <input inputMode="numeric" className={cx(inputCls, 'max-w-[200px]')} value={app.whatsNewBuild ?? ''} onChange={(e) => change({ whatsNewBuild: code(e.target.value) })} />
          </Field>
        </div>
      </Card>
    </div>
  );
}

function FeaturesTab({ s, set }: { s: Settings; set: SetFn }) {
  return (
    <Card title="Features" titleIcon={<IconCircle tone="teal" icon="widgets" size={32} />}>
      <p className="mb-2 text-[14px] text-[#64748b]">Turn tools on or off for every company. Turning one off hides it; nothing is deleted.</p>
      <div className="divide-y divide-[#e2e8f0]">
        {FEATURES.map((f) => (
          <ToggleRow
            key={f.key}
            icon={f.icon}
            label={f.label}
            body={f.body}
            on={Boolean(s.enabledModules[f.key])}
            onChange={(v) => set('enabledModules', { ...s.enabledModules, [f.key]: v })}
          />
        ))}
      </div>
    </Card>
  );
}

function SignUpTab({ s, set }: { s: Settings; set: SetFn }) {
  const [domain, setDomain] = useState('');
  const addDomain = () => {
    const d = domain.trim().replace(/^@/, '').toLowerCase();
    if (!d || !d.includes('.') || d.includes(' ')) return;
    if (!s.allowedDomains.includes(d)) set('allowedDomains', [...s.allowedDomains, d]);
    setDomain('');
  };
  return (
    <div className="space-y-6">
      <Card title="Who can sign up" titleIcon={<IconCircle tone="teal" icon="how_to_reg" size={32} />}>
        <div className="grid gap-3 md:grid-cols-3" role="radiogroup" aria-label="Who can sign up">
          {SIGNUP_MODES.map((m) => {
            const on = s.registrationMode === m.value;
            return (
              <button
                key={m.value}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => set('registrationMode', m.value)}
                className={cx(
                  'flex min-h-[44px] flex-col items-start gap-2 rounded-[16px] border-2 p-4 text-left transition-colors',
                  on ? 'border-[#0d9488] bg-[#f0fdfa]' : 'border-[#e2e8f0] bg-white hover:border-[#cbd5e1]',
                )}
              >
                <div className="flex w-full items-center justify-between">
                  <Icon name={m.icon} className={on ? 'text-[#0d9488]' : 'text-[#64748b]'} />
                  {on ? <Icon name="check_circle" fill className="text-[#0d9488]" /> : null}
                </div>
                <span className="font-semibold text-[#0f172a]">{m.label}</span>
                <span className="text-[13px] text-[#64748b]">{m.body}</span>
              </button>
            );
          })}
        </div>

        {s.registrationMode === 'domain_restricted' ? (
          <div className="mt-5">
            <Field label="Approved domains">
              <div className="flex gap-2">
                <input
                  className={inputCls}
                  value={domain}
                  placeholder="e.g. myfleet.com"
                  onChange={(e) => setDomain(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addDomain();
                    }
                  }}
                />
                <Button change icon="add" onClick={addDomain}>
                  Add
                </Button>
              </div>
            </Field>
            {s.allowedDomains.length === 0 ? (
              <p className="mt-3 rounded-[12px] bg-[#fffbeb] px-4 py-3 text-[14px] text-[#92400e]">No domains yet. Nobody can sign up until you add one.</p>
            ) : (
              <ul className="mt-3 flex flex-wrap gap-2">
                {s.allowedDomains.map((d) => (
                  <li key={d} className="flex items-center gap-1 rounded-full bg-[#f1f5f9] py-1 pl-4 pr-1 text-[14px] font-medium text-[#0f172a]">
                    {d}
                    <Button change size="sm" kind="secondary" className="!min-h-[36px] !px-3" aria-label={`Remove ${d}`} onClick={() => set('allowedDomains', s.allowedDomains.filter((x) => x !== d))}>
                      Remove
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}
      </Card>

      <Card>
        <ToggleRow
          icon="verified_user"
          tone="emerald"
          label="New companies need approval"
          body="A new sign-up waits in Sign-up requests until Roam approves it."
          on={s.requireApproval}
          onChange={(v) => set('requireApproval', v)}
        />
      </Card>
    </div>
  );
}

function SecurityTab({ s, setSec, token }: { s: Settings; setSec: (p: Partial<SecurityPolicies>) => void; token: string }) {
  const p = s.securityPolicies;
  const min = p?.minPasswordLength ?? 8;
  const attempts = p?.maxLoginAttempts ?? 0;
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card title="Passwords" titleIcon={<IconCircle tone="teal" icon="password" size={32} />}>
        <Field label={`Shortest password: ${min} characters`}>
          <input type="range" min={8} max={32} value={min} onChange={(e) => setSec({ minPasswordLength: parseInt(e.target.value, 10) })} className="h-11 w-full accent-[#0d9488]" />
        </Field>
        <div className="mt-2 divide-y divide-[#e2e8f0]">
          {(
            [
              ['requireUppercase', 'Needs a capital letter', 'match_case'],
              ['requireNumber', 'Needs a number', 'pin'],
              ['requireSpecialChar', 'Needs a symbol like ! or #', 'emergency'],
            ] as const
          ).map(([key, label, icon]) => (
            <ToggleRow key={key} icon={icon} label={label} on={Boolean(p?.[key])} onChange={(v) => setSec({ [key]: v })} />
          ))}
        </div>
        <p className="mt-3 rounded-[12px] bg-[#f8fafc] px-4 py-3 text-[14px] text-[#475569]">
          Passwords must be at least {min} characters
          {p?.requireUppercase ? ', with a capital letter' : ''}
          {p?.requireNumber ? ', a number' : ''}
          {p?.requireSpecialChar ? ' and a symbol' : ''}.
        </p>
      </Card>

      <div className="space-y-6">
        <Card title="Signed-in time" titleIcon={<IconCircle tone="sky" icon="timer" size={32} />}>
          <Field label="Sign people out after this long doing nothing" help="For company owners, staff and drivers. Roam staff are not affected.">
            <select className={inputCls} value={p?.sessionTimeoutMinutes ?? 0} onChange={(e) => setSec({ sessionTimeoutMinutes: parseInt(e.target.value, 10) })}>
              <option value={60}>1 hour</option>
              <option value={240}>4 hours</option>
              <option value={480}>8 hours</option>
              <option value={1440}>24 hours</option>
              <option value={10080}>7 days</option>
              <option value={0}>Never (not recommended)</option>
            </select>
          </Field>
        </Card>

        <Card title="Wrong passwords" titleIcon={<IconCircle tone="amber" icon="shield_lock" size={32} />}>
          <div className="grid gap-5 md:grid-cols-2">
            <Field label="Tries before locking" help="0 means no limit.">
              <input
                type="number"
                min={0}
                max={20}
                className={inputCls}
                value={attempts}
                onChange={(e) => setSec({ maxLoginAttempts: Math.max(0, Math.min(20, parseInt(e.target.value, 10) || 0)) })}
              />
            </Field>
            {attempts > 0 ? (
              <Field label="Locked for">
                <select className={inputCls} value={p?.lockoutDurationMinutes ?? 15} onChange={(e) => setSec({ lockoutDurationMinutes: parseInt(e.target.value, 10) })}>
                  <option value={5}>5 minutes</option>
                  <option value={15}>15 minutes</option>
                  <option value={30}>30 minutes</option>
                  <option value={60}>60 minutes</option>
                </select>
              </Field>
            ) : null}
          </div>
          {attempts === 0 ? <p className="mt-3 rounded-[12px] bg-[#fffbeb] px-4 py-3 text-[14px] text-[#92400e]">No limit on wrong passwords is not recommended.</p> : null}
        </Card>

        <SignEveryoneOut token={token} />
        <p className="text-[13px] text-[#64748b]">API keys are managed in Dominion.</p>
      </div>
    </div>
  );
}

function SignEveryoneOut({ token }: { token: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const run = async () => {
    setBusy(true);
    setResult(null);
    try {
      const res = await fetch(`${API_ENDPOINTS.admin}/admin/terminate-all-sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setResult({ ok: true, text: `Done. ${data.count || 0} people were signed out.` });
      setOpen(false);
    } catch (e) {
      setResult({ ok: false, text: e instanceof Error ? e.message : 'Could not sign everyone out.' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="border border-[#fecdd3]">
      <div className="flex items-center gap-4">
        <IconCircle tone="rose" icon="logout" />
        <div className="min-w-0 flex-1">
          <h2 className="fa-head text-[18px] font-bold text-[#0f172a]">Sign everyone out</h2>
          <p className="text-[14px] text-[#64748b]">Everyone has to sign in again. Use after a security problem.</p>
        </div>
        <Button change kind="danger" onClick={() => setOpen(true)}>
          Sign everyone out
        </Button>
      </div>
      {result ? (
        <p role={result.ok ? 'status' : 'alert'} className={cx('mt-3 text-[14px]', result.ok ? 'text-[#047857]' : 'text-[#be123c]')}>
          {result.text}
        </p>
      ) : null}
      {open ? (
        <Overlay
          title="Sign everyone out?"
          icon="logout"
          tone="rose"
          onClose={() => setOpen(false)}
          footer={
            <>
              <Button onClick={() => setOpen(false)}>Cancel</Button>
              <Button kind="dangerSolid" disabled={busy} onClick={() => void run()}>
                {busy ? 'Signing out…' : 'Sign everyone out'}
              </Button>
            </>
          }
        >
          <p>
            This signs out <strong className="text-[#0f172a]">everyone</strong>: company owners, their staff, drivers, and Roam staff — you too.
          </p>
          {result && !result.ok ? (
            <p role="alert" className="text-[#be123c]">
              {result.text}
            </p>
          ) : null}
        </Overlay>
      ) : null}
    </Card>
  );
}

function AnnouncementsTab({ s, setAnn }: { s: Settings; setAnn: (p: Partial<AnnouncementSettings>) => void }) {
  const a = s.announcement;
  const kind = useMemo(() => KINDS.find((k) => k.value === a.type) ?? KINDS[0], [a.type]);
  return (
    <div className="grid gap-6">
      <Card>
        <div className="mb-4 flex items-center gap-4">
          <IconCircle tone="amber" icon="campaign" />
          <h2 className="fa-head min-w-0 flex-1 text-[18px] font-bold text-[#0f172a]">Banner for every company</h2>
          <Toggle on={a.enabled} onChange={(v) => setAnn({ enabled: v })} label="Show the banner" />
        </div>
        <div className="space-y-5">
          <Field label="Message" help={`${a.message.length}/300`}>
            <textarea
              className={cx(inputCls, 'min-h-[96px] py-3')}
              value={a.message}
              placeholder="We're upgrading our systems this weekend..."
              onChange={(e) => e.target.value.length <= 300 && setAnn({ message: e.target.value })}
            />
          </Field>
          <Field label="Kind">
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Kind">
              {KINDS.map((k) => {
                const on = a.type === k.value;
                return (
                  <button
                    key={k.value}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => setAnn({ type: k.value })}
                    className={cx(
                      'flex h-11 items-center gap-2 rounded-full px-5 text-[14px] font-semibold transition-colors',
                      on ? cx('border-2 border-current', k.banner) : 'border border-[#cbd5e1] bg-white text-[#475569]',
                    )}
                  >
                    <Icon name={k.icon} className="text-[18px]" />
                    {k.label}
                  </button>
                );
              })}
            </div>
          </Field>
          <div className="grid gap-5 md:grid-cols-2">
            <Field label="Start showing" help="Leave empty to show straight away.">
              <input type="date" className={inputCls} value={a.startDate || ''} onChange={(e) => setAnn({ startDate: e.target.value || null })} />
            </Field>
            <Field label="Stop showing" help="Leave empty to show until you turn it off.">
              <input type="date" className={inputCls} value={a.endDate || ''} onChange={(e) => setAnn({ endDate: e.target.value || null })} />
            </Field>
          </div>
          <div className="border-t border-[#e2e8f0]">
            <ToggleRow icon="close" tone="sky" label="Companies can close it" on={a.dismissible} onChange={(v) => setAnn({ dismissible: v })} />
          </div>
        </div>
      </Card>

      <Card title="Live preview" titleIcon={<IconCircle tone="sky" icon="visibility" size={32} />} className="self-start">
        <div className="overflow-hidden rounded-[16px] border border-[#e2e8f0]">
          <div className="flex items-center gap-2 border-b border-[#e2e8f0] bg-white px-4 py-3">
            <span className="fa-harbour flex h-7 w-7 items-center justify-center rounded-[8px] text-[13px] font-bold text-white">R</span>
            <span className="text-[14px] font-bold text-[#0f172a]">Roam Fleet</span>
          </div>
          {a.enabled ? (
            <div className={cx('flex items-start gap-2 px-4 py-3 text-[14px]', kind.banner)}>
              <Icon name={kind.icon} className="text-[18px]" />
              <span className="flex-1">{a.message || 'Type a message to see it here.'}</span>
              {a.dismissible ? <span className="text-[13px] font-semibold underline-offset-2">Dismiss</span> : null}
            </div>
          ) : (
            <p className="px-4 py-3 text-[13px] text-[#64748b]">The banner is off, so companies see nothing.</p>
          )}
          <div className="space-y-2 bg-[#f8fafc] p-4">
            {['Dashboard', 'Vehicles', 'Drivers'].map((t) => (
              <div key={t} className="h-6 rounded-[6px] bg-[#e2e8f0]" aria-hidden />
            ))}
          </div>
        </div>
      </Card>
    </div>
  );
}
