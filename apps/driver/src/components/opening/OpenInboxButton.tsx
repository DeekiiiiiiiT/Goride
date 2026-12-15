import React from 'react';
import { ExternalLink } from 'lucide-react';
import { getEmailDomain, resolveEmailProvider } from '../../utils/emailProviderLinks';
import { PrimaryButton } from './OpeningKit';

/** "Open Gmail" (or the driver's own email provider) — opens the inbox in a new tab or the mail app. */
export function OpenInboxButton({ email }: { email: string }) {
  const provider = resolveEmailProvider(email);
  const domain = getEmailDomain(email);
  const label = provider ? provider.buttonLabel : domain ? `Open ${domain}` : 'Open your email';

  const open = () => {
    const url = provider ? provider.inboxUrl : domain ? `https://${domain}` : null;
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
  };

  return (
    <PrimaryButton onClick={open} disabled={!provider && !domain}>
      {label}
      <ExternalLink size={18} aria-hidden />
    </PrimaryButton>
  );
}
