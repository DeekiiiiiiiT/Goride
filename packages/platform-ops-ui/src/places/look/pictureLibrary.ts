/** Every colour picture that can be chosen for a category, by tab. Files are in apps/admin/public/icons/places. */
export const PICTURES = {
  Food: "hamburger french-fries sandwich pizza taco hot-dog pot-of-food spaghetti fork-and-knife-with-plate takeout-box doughnut soft-ice-cream cooked-rice bread poultry-leg green-salad hot-beverage tropical-drink wine-glass clinking-beer-mugs shortcake watermelon red-apple leafy-green coconut fish",
  Shops: "shopping-cart shopping-bags basket convenience-store department-store handbag t-shirt running-shoe glasses ring lipstick bouquet gem-stone books wrapped-gift teddy-bear television mobile-phone laptop toolbox hammer carpentry-saw brick couch-and-lamp",
  Road: "fuel-pump automobile wrench hammer-and-wrench wheel nut-and-bolt soap motorway construction taxi bus minibus delivery-truck motorcycle bicycle sos-button warning battery electric-plug p-button droplet oil-drum seat tractor high-voltage triangular-ruler",
  Services: "hospital police-car police-car-light shield pill ambulance fire-engine microscope stethoscope tooth barber-pole scissors money-bag bank classical-building post-office school graduation-cap envelope telephone key receipt atm-sign office-building credit-card toilet memo clipboard adhesive-bandage chair window antenna-bars",
  Travel: "hotel bed airplane passenger-ship ferry luggage beach-with-umbrella desert-island world-map camera tent ticket ferris-wheel stadium artist-palette clapper-board bus-stop locomotive helicopter sailboat performing-arts musical-notes ring-buoy",
  Nature: "national-park palm-tree water-wave sun snow-capped-mountain sunflower evergreen-tree hibiscus tropical-fish butterfly parrot turtle horse rainbow fire snowflake seedling dolphin spiral-shell volcano",
} as const;
export type PictureTab = keyof typeof PICTURES;
export const PICTURE_TABS = Object.keys(PICTURES) as PictureTab[];
export const pictureWords = (name: string) => name.replace(/-/g, " ");

/** Finds by the picture's own name, or by its tab ("food" gives the whole Food tab). */
export function findPictures(typed: string, tab: PictureTab): string[] {
  const word = typed.trim().toLowerCase();
  if (!word) return PICTURES[tab].split(" ");
  return PICTURE_TABS.flatMap((one) => PICTURES[one].split(" ").filter((name) => one.toLowerCase().startsWith(word) || pictureWords(name).includes(word)));
}
