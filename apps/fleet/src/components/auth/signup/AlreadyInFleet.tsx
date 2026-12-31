import React from 'react';
import { useAuth } from '../AuthContext';
import { AuthHeading, AuthSplitShell, SecondaryButton } from '../fleet-auth/AuthKit';

const WORDS = {
  driver: {
    title: 'You already drive for a fleet',
    text: "Use the Roam Driver app for your trips and pay. To start your own fleet, sign up with another email.",
  },
  paused: {
    title: 'Your access is paused',
    text: 'Ask the fleet owner to turn it back on, then sign in again.',
  },
};

/** Signed in and part of a fleet, but with no way into its office. */
export function AlreadyInFleet({ as }: { as: keyof typeof WORDS }) {
  const { user, signOut } = useAuth();
  return (
    <AuthSplitShell>
      <AuthHeading title={WORDS[as].title} subtitle={WORDS[as].text} />
      {user?.email ? (
        <p className="mb-4 text-[13px] text-[#64748b] dark:text-[#a1a1aa]">Signed in as {user.email}</p>
      ) : null}
      <SecondaryButton
        type="button"
        onClick={() => {
          void signOut().then(() => {
            window.location.href = '/';
          });
        }}
      >
        Sign out
      </SecondaryButton>
    </AuthSplitShell>
  );
}
