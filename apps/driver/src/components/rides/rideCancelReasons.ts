/** Server values stay the same; the words are the Cockpit ones. */
export const RIDE_CANCEL_REASONS = [
  { value: 'rider_no_show', label: "Passenger didn't show" },
  { value: 'wrong_address', label: 'Wrong pickup point' },
  { value: 'vehicle_issue', label: 'Car problem' },
  { value: 'other', label: 'Other' },
] as const;
