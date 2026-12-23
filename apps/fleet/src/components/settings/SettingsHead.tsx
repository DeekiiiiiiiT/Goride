import React from 'react';
import { CardHead } from './settingsLook';
import { PhoneHelp } from '../phone/PhoneFrame';

/** A settings card's heading. Phone: the top bar already says the title, so only the sentence is kept, behind that name. */
export function SettingsHead(props: React.ComponentProps<typeof CardHead>) {
  return (
    <PhoneHelp text={props.children}>
      <CardHead {...props} />
    </PhoneHelp>
  );
}
