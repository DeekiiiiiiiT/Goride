import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, Send, X } from 'lucide-react';
import type { RideChatParticipantsDto, RideChatViewerRole } from '@roam/types/rides';
import type { UseRideChatResult } from './useRideChat';
import type { RideChatVariant } from './types';
import { messageSenderLabel } from './chatLabels';

const MAX_LEN = 500;

function formatTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(
      new Date(iso),
    );
  } catch {
    return '';
  }
}

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  peerLabel: string;
  variant: RideChatVariant;
  enabled: boolean;
  currentUserId: string | null | undefined;
  chat: UseRideChatResult;
  groupChat?: boolean;
  participants?: RideChatParticipantsDto | null;
  viewerRole?: RideChatViewerRole | null;
};

export function RideChatSheet({
  open,
  onOpenChange,
  peerLabel,
  variant,
  enabled,
  currentUserId,
  chat,
  groupChat,
  participants,
  viewerRole,
}: Props) {
  const [draft, setDraft] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const { messages, loading, sending, error, send } = chat;

  useEffect(() => {
    if (!open) setDraft('');
  }, [open]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages, open, loading]);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  const handleSend = async () => {
    const ok = await send(draft);
    if (ok) setDraft('');
  };

  const isRiderTheme = variant === 'rider';
  const accent = isRiderTheme ? '#004ac6' : '#10b981';
  const mineBg = isRiderTheme ? '#004ac6' : '#10b981';
  const mineText = '#ffffff';

  if (!open) return null;

  const isDriver = variant === 'driver';
  // Roam Driver uses its Cockpit look (ck-* classes from the driver app); the rider apps keep theirs.
  const ck = (driver: string, rider: string) => (isDriver ? driver : rider);
  const labelParticipants = participants ?? chat.participants;
  const labelViewerRole = viewerRole ?? chat.viewerRole;
  const showLabels = Boolean(groupChat && labelParticipants && labelViewerRole);

  return createPortal(
    <div className="ride-chat-portal" role="presentation">
      <button
        type="button"
        className="fixed inset-0 z-[300] bg-black/50"
        aria-label="Close chat"
        onClick={() => onOpenChange(false)}
      />
      <div
        className={ck(
          'ck-canvas fixed inset-x-0 z-[310] mx-auto flex w-full max-w-lg flex-col rounded-t-3xl border-t border-[var(--ck-glass-border)] shadow-2xl',
          'fixed inset-x-0 z-[310] mx-auto flex w-full max-w-lg flex-col rounded-t-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900',
        )}
        style={{
          bottom: isDriver ? 'var(--driver-bottom-nav-total, 0px)' : 0,
          maxHeight: isDriver
            ? 'min(78dvh, calc(100dvh - var(--driver-bottom-nav-total, 4rem) - 1rem))'
            : 'min(48dvh, 400px)',
          height: isDriver
            ? 'min(78dvh, calc(100dvh - var(--driver-bottom-nav-total, 4rem) - 1rem))'
            : 'min(48dvh, 400px)',
        }}
        role="dialog"
        aria-labelledby="ride-chat-title"
        aria-modal="true"
      >
        {isDriver ? (
          <header className="shrink-0 px-5 pt-3">
            <div className="mx-auto h-1.5 w-12 rounded-full bg-[var(--ck-raised-border)]" aria-hidden />
            <div className="mt-3 flex items-center justify-between gap-3">
              <h2 id="ride-chat-title" className="ck-head text-[24px] font-bold ck-text">
                {groupChat ? 'Trip chat' : 'Message passenger'}
              </h2>
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                className="flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--ck-glass-border)] bg-[var(--ck-raised)] ck-text"
                aria-label="Close"
              >
                <X className="h-5 w-5" aria-hidden />
              </button>
            </div>
          </header>
        ) : (
          <header className="flex shrink-0 items-start justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
            <div>
              <h2 id="ride-chat-title" className="text-lg font-semibold text-slate-900 dark:text-white">
                Chat
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400">{peerLabel}</p>
            </div>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="rounded-full p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Close"
            >
              <X className="h-5 w-5" aria-hidden />
            </button>
          </header>
        )}

        <div
          ref={scrollRef}
          className={ck('min-h-0 flex-1 overflow-y-auto space-y-3 px-5 py-4', 'min-h-0 flex-1 overflow-y-auto space-y-3 bg-slate-50 px-4 py-4 dark:bg-slate-950')}
          aria-live="polite"
        >
          {!enabled ? (
            <p className={ck('py-8 text-center text-sm ck-muted', 'py-8 text-center text-sm text-slate-500')}>Chat is not available for this trip.</p>
          ) : loading && messages.length === 0 ? (
            <div className="flex justify-center py-12">
              <Loader2 className={ck('h-8 w-8 animate-spin ck-muted', 'h-8 w-8 animate-spin text-slate-400')} aria-hidden />
            </div>
          ) : messages.length === 0 ? (
            <p className={ck('py-8 text-center text-sm ck-muted', 'py-8 text-center text-sm text-slate-500')}>
              {isDriver ? 'No messages yet' : 'Send a message to coordinate pickup or drop-off.'}
            </p>
          ) : (
            messages.map((msg) => {
              const isMine = msg.sender_user_id === currentUserId;
              const roleLabel =
                showLabels && labelParticipants && labelViewerRole
                  ? messageSenderLabel(msg, labelViewerRole, labelParticipants, currentUserId)
                  : !showLabels && !isMine && msg.sender_role === 'driver'
                    ? 'Driver'
                    : null;
              return (
                <div key={msg.id} className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={
                      isDriver
                        ? isMine
                          ? 'max-w-[85%] rounded-2xl rounded-br-md bg-[var(--ck-primary)] px-4 py-2.5 text-[var(--ck-on-primary)]'
                          : 'max-w-[85%] rounded-2xl rounded-bl-md border border-[var(--ck-glass-border)] bg-[var(--ck-raised)] px-4 py-2.5 ck-text'
                        : isMine
                          ? 'max-w-[85%] rounded-2xl px-4 py-2.5 shadow-sm'
                          : 'max-w-[85%] rounded-2xl bg-white px-4 py-2.5 text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100'
                    }
                    style={isMine && !isDriver ? { backgroundColor: mineBg, color: mineText } : undefined}
                  >
                    {roleLabel ? (
                      <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide opacity-70">
                        {roleLabel}
                      </p>
                    ) : null}
                    <p className="whitespace-pre-wrap break-words text-[15px] leading-snug">{msg.body}</p>
                    <p
                      className={`mt-1 text-[11px] tabular-nums ${
                        isDriver ? 'opacity-70' : isMine ? 'text-white/70' : 'text-slate-400'
                      }`}
                    >
                      {formatTime(msg.created_at)}
                    </p>
                  </div>
                </div>
              );
            })
          )}
          {error ? (
            <p className="text-center text-sm text-red-600 dark:text-red-400" role="alert">
              {error}
            </p>
          ) : null}
        </div>

        <div
          className={ck(
            'shrink-0 px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]',
            'shrink-0 border-t border-slate-200 bg-white px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] dark:border-slate-800 dark:bg-slate-900',
          )}
        >
          <div className="flex items-end gap-2">
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value.slice(0, MAX_LEN))}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder={enabled ? (isDriver ? 'Type a message' : 'Type a message…') : 'Chat unavailable'}
              disabled={!enabled || sending}
              rows={1}
              className={ck(
                'min-h-12 max-h-28 flex-1 resize-none rounded-2xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] px-4 py-3 text-[15px] ck-text outline-none placeholder:text-[var(--ck-helper)] focus:border-[var(--ck-mint)] disabled:opacity-50',
                'min-h-[44px] max-h-28 flex-1 resize-none rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-[15px] text-slate-900 outline-none focus:ring-2 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-white',
              )}
              style={isDriver ? undefined : { ['--tw-ring-color' as string]: accent }}
              aria-label="Message"
            />
            <button
              type="button"
              onClick={() => void handleSend()}
              disabled={!enabled || sending || !draft.trim()}
              className={ck(
                'flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--ck-primary)] text-[var(--ck-on-primary)] transition-opacity disabled:opacity-40',
                'flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white transition-opacity disabled:opacity-40',
              )}
              style={isDriver ? undefined : { backgroundColor: accent }}
              aria-label="Send message"
            >
              {sending ? (
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
              ) : (
                <Send className="h-5 w-5" aria-hidden />
              )}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
