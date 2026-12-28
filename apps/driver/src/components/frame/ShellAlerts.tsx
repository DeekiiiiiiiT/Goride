/** Alerts that hold on every page. They live in the bell; none of them is drawn on a page. */
import { useEffect, useRef } from 'react';
import { Car, CircleAlert, CircleCheck, ClipboardCheck, KeyRound, Landmark, Mail, MapPin, PauseCircle, Signpost } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useDriver } from '../../contexts/DriverContext';
import { useRideDispatchContext } from '../../contexts/RideDispatchContext';
import { useSavedInvites } from '../../hooks/useSavedProfileBits';
import type { VehicleCustodyStatus } from '../../hooks/useWeeklyCheckIn';
import { useSignalStatus } from '../../services/offline/signal';
import { DRIVER_HELP_HREF } from '../../utils/driverPasswordReset';
import type { HandoverRowState } from '../independent/MyVehicle';
import { useAnnouncementAlert } from '../layout/AnnouncementBanner';
import { disputesAsOfNow, fmtJmd, homeSummary, useDriverTollDisputes } from '../tolls/driverTollDisputes';
import { arrivedGap, useDriverPay } from '../../hooks/useDriverPay';
import type { SettlementTarget } from '../fleet/FleetSettlementPage';
import { useAlert } from './alertsStore';

export function ShellAlerts({
  page,
  tolls,
  custodyStatus,
  custodyKnown,
  hasCar,
  handoverState,
  onOpenHandover,
  onOpenTolls,
  onOpenInvites,
  onOpenSettlement,
}: {
  page: string;
  tolls: ReturnType<typeof useDriverTollDisputes>;
  custodyStatus: VehicleCustodyStatus;
  custodyKnown: boolean;
  hasCar: boolean;
  handoverState: HandoverRowState;
  onOpenHandover: () => void;
  onOpenTolls: () => void;
  onOpenInvites: () => void;
  onOpenSettlement: (target: SettlementTarget) => void;
}) {
  const { isFleetDriver, canGoOnlineForDispatch } = useDriver();
  const { sendLocked, openSignInAgain } = useAuth();
  const { online, goingOnline, toggleOnline, locationGoOnlineBlocked } = useRideDispatchContext();
  const signal = useSignalStatus();
  useAnnouncementAlert();

  const invitesBlock = useSavedInvites(isFleetDriver);
  // Coming back to Home reads these again, as Home's own cards did (the first read is the block's own).
  const readAgain = useRef(() => {});
  readAgain.current = () => {
    if (!isFleetDriver || signal === 'offline') return;
    void invitesBlock.refresh();
    void tolls.refresh();
  };
  const lastPage = useRef(page);
  useEffect(() => {
    if (lastPage.current === page) return;
    lastPage.current = page;
    if (page === 'dashboard') readAgain.current();
  }, [page]);
  const invites = isFleetDriver ? invitesBlock.data?.invites.length ?? 0 : 0;

  useAlert(
    'sign-in-again',
    sendLocked
      ? {
          icon: KeyRound,
          tone: 'gold',
          order: 1,
          title: 'Sign in again to send',
          body: 'You can still save. Your items stay on this phone.',
          action: { label: 'Sign in again', onClick: openSignInAgain },
        }
      : null,
  );

  useAlert(
    'handover',
    !isFleetDriver || !handoverState
      ? null
      : handoverState === 'waiting'
        ? { icon: ClipboardCheck, tone: 'gold', order: 6, count: false, title: 'Vehicle hand-over', body: 'Waiting to send' }
        : handoverState === 'review'
          ? { icon: ClipboardCheck, order: 6, count: false, title: 'Vehicle hand-over', body: 'Sent — your fleet will check it' }
          : {
              icon: ClipboardCheck,
              tone: handoverState === 'due' ? 'danger' : 'gold',
              order: 2,
              opensPage: true,
              title: 'Vehicle hand-over',
              body: handoverState === 'due' ? 'Due now' : 'Saved on this phone',
              action: { label: handoverState === 'due' ? 'Start hand-over' : 'Continue hand-over', onClick: onOpenHandover },
            },
  );

  const sum = homeSummary(disputesAsOfNow(tolls.data?.disputes ?? [], tolls.state === 'saved'));
  useAlert(
    'tolls',
    isFleetDriver && tolls.data?.enabled && sum.toSend > 0
      ? {
          icon: Signpost,
          tone: sum.urgentDays != null ? 'danger' : 'gold',
          order: 3,
          opensPage: true,
          title: `${sum.toSend} toll${sum.toSend === 1 ? '' : 's'} to dispute with Uber`,
          body: `Uber still owes ${fmtJmd(sum.toSendMinor)}. About a minute each.`,
          chip: sum.urgentDays == null ? undefined : sum.urgentDays === 0 ? 'Last day' : `${sum.urgentDays} day${sum.urgentDays === 1 ? '' : 's'} left`,
          action: { label: 'Start', onClick: onOpenTolls, testId: 'toll-disputes-home-start' },
          testId: 'toll-disputes-home-card',
        }
      : null,
  );

  // The fleet answered "I sent it", or drivers now pay into another account. Gone once opened.
  const { info: payInfo, markSeen } = useDriverPay();
  const unseen = payInfo?.notices.filter((n) => !n.seen) ?? [];
  const missed = unseen.filter((n) => n.status === 'not_received');
  const got = unseen.filter((n) => n.status === 'received');
  useAlert(
    'payment-not-received',
    missed.length
      ? {
          icon: CircleAlert,
          tone: 'danger',
          order: 2,
          opensPage: true,
          title: "Your fleet didn't get your payment",
          body: missed[0].reason ? `“${missed[0].reason}”` : undefined,
          action: { label: 'See payment', onClick: () => {
            markSeen([missed[0].id]);
            onOpenSettlement({ week: missed[0].weeks[0]?.week });
          } },
          testId: 'bell-not-received',
        }
      : null,
  );
  // Another amount came: that one is said first, and opens its week.
  const off = got.find((n) => arrivedGap(n) !== 0);
  const offGap = off ? arrivedGap(off) : 0;
  const seeGot = () => markSeen(got.map((n) => n.id));
  useAlert(
    'payment-received',
    off
      ? {
          icon: CircleCheck,
          tone: offGap < 0 ? 'gold' : undefined,
          order: offGap < 0 ? 2 : 4,
          opensPage: true,
          title: `${fmtJmd(Math.round((off.arrived ?? 0) * 100))} arrived`,
          body: offGap < 0 ? `${fmtJmd(Math.round(-offGap * 100))} short of what you sent.` : `${fmtJmd(Math.round(offGap * 100))} extra is kept for you.`,
          action: { label: 'See payment', onClick: () => {
            markSeen([off.id]);
            onOpenSettlement({ week: off.weeks[0]?.week });
          } },
          testId: 'bell-other-amount',
        }
      : got.length
      ? { icon: CircleCheck, order: 4, title: 'Payment received', body: 'Your fleet has your money.', onDismiss: seeGot, testId: 'bell-received' }
      : null,
  );
  const account = payInfo?.account;
  useAlert(
    'pay-account',
    account?.isNew
      ? {
          icon: Landmark,
          tone: 'gold',
          order: 3,
          opensPage: true,
          title: "Your fleet's account changed",
          body: 'Use the new one when you pay.',
          action: { label: 'See account', onClick: () => onOpenSettlement({ pay: true }) },
          testId: 'bell-account',
        }
      : null,
  );

  // handed_over is the forced hand-over screen, never a line here.
  const custodyLine =
    isFleetDriver && custodyKnown
      ? custodyStatus === 'assigned'
        ? 'Car assigned · waiting for hand-over'
        : !hasCar || custodyStatus === 'none'
          ? 'No car assigned yet'
          : null
      : null;
  useAlert('custody', custodyLine ? { icon: Car, tone: 'gold', order: 4, title: custodyLine } : null);

  useAlert(
    'invites',
    invites > 0
      ? {
          icon: Mail,
          order: 5,
          opensPage: true,
          title: invites === 1 ? '1 fleet invite waiting' : `${invites} fleet invites waiting`,
          action: { label: 'See invites', onClick: onOpenInvites },
        }
      : null,
  );

  useAlert(
    'passenger-trips',
    !canGoOnlineForDispatch
      ? {
          icon: PauseCircle,
          tone: 'gold',
          order: 8,
          // A standing note, not news: it never adds to the number.
          count: false,
          title: 'Passenger trips unavailable',
          body: 'Your fleet turns on passenger trips for your account.',
          action: { label: 'Get help', onClick: () => window.open(DRIVER_HELP_HREF, '_self') },
        }
      : null,
  );
  useAlert(
    'location',
    canGoOnlineForDispatch && !online && !goingOnline && locationGoOnlineBlocked
      ? {
          icon: MapPin,
          tone: 'gold',
          order: 7,
          title: 'Location is off',
          body: 'Rides need your location while you are online.',
          action: { label: 'Allow location', onClick: toggleOnline },
        }
      : null,
  );
  return null;
}
