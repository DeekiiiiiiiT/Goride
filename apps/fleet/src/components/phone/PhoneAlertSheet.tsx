/**
 * An alert with more to it than one line (a clean-up step, a list to go through).
 * Phone: one line behind the bell; tapping it opens the whole thing in a sheet. Tablet and desktop: the same from the
 * page header's alert button with `wide="header"`; without it, it stays on the page.
 */
import React, { useState } from 'react';
import { MoneyPopup } from '../money/moneyLook';
import { PhoneAlert, usePhoneFrame, type PageAlert } from './PhoneFrame';

export function PhoneAlertSheet({
  children,
  actionLabel = 'Open',
  ...alert
}: Omit<PageAlert, 'onAction'> & { children: React.ReactNode }) {
  const onPhone = usePhoneFrame() !== null;
  const [open, setOpen] = useState(false);
  if (!onPhone && !alert.wide) return <>{children}</>;
  return (
    <>
      <PhoneAlert {...alert} opensDetails actionLabel={actionLabel} onAction={() => setOpen(true)} />
      <MoneyPopup open={open} onOpenChange={setOpen} title={alert.title}>
        {children}
      </MoneyPopup>
    </>
  );
}
