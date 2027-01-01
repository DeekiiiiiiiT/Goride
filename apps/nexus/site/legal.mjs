/**
 * Privacy and Terms: plain words, one section each: [address, heading, paragraphs].
 * Privacy from "Roam Plug Partners" down is word for word the page every store listing opens (apps/enterprise/src/pages/PrivacyPage.tsx), and so are the
 * section numbers the words mention. check-site.mjs compares them until that page forwards here. The address people write to comes from the apps' own settings.
 */
import { ROAM_LEGAL } from '../../../packages/business-config/src/legalUrls.ts';
const MAIL = ROAM_LEGAL.privacyContactEmail;
export const UPDATED = '30 December 2026';

export const PRIVACY = [
  ['about', 'Who this is about', [
    `This page covers the Roam apps and this website. Roam Nexus is the home of those apps. They are built by Digital Goodys in Jamaica. When we say "we", we mean the people who make and run them.`,
    `Each app only collects what it needs, so each one has its own section below. Roam Rides, Roam Rush and Roam Rush Courier are not open yet. Their sections will be here before they open.`,
    `<strong>This website.</strong> It has no cookies, no ads and nothing to fill in, and it doesn't count who visits. As with any website, the company that hosts it sees your internet address.`,
  ]],
  ['use', 'What we use it for', [
    `To run the app you use, keep your account safe, fix what goes wrong and answer you. We don't sell your information and we don't use it for ads.`,
  ]],
  ['sharing', 'Who we share it with', [
    `<strong>The company you work with.</strong> If you use Roam through a company, the people there who are allowed to can see what you do in it.`,
    `<strong>Companies that work for us.</strong> They host our data, send our emails, show maps and read photos. They may only use it to do that job. Some of them are outside Jamaica.`,
    `<strong>The law.</strong> We share information if the law says we must.`,
  ]],
  ['rights', 'Your rights', [
    `You can ask us for a copy of what we hold about you, ask us to correct it or delete it, and tell us to stop using it in a way you don't agree with. Some money records have to be kept by law.`,
    `Email <a href="mailto:${MAIL}?subject=Privacy%20request">${MAIL}</a>. If you are not happy with our answer, you can complain to Jamaica's Office of the Information Commissioner.`,
  ]],
  ['plug-partners', 'Roam Plug Partners (parts stores and mechanics)', [
    `<strong>What we keep.</strong> Your name, email and phone number; your business, shops and staff; the parts, services, prices, photos, sales and counts you enter; the name and phone number you type when you hold a part for a customer, or that a customer sends you from Roam Plug; reports when the app fails. If you allow notifications, we also keep an address for your phone so we can send the morning alert and tell you about orders. We don't collect your contacts or card details. The Android app doesn't use your location. On the website, we use it only if you tap <strong>Use my location</strong>, to put your shop on the map.`,
    `<strong>Why.</strong> To run the app for your store, and to show your shop to people looking for parts or a mechanic. We don't sell it or use it for ads.`,
    `<strong>Who sees it.</strong> You and the people you invite, by their role, and Roam staff who support you. When Roam has checked a shop, anyone using Roam Plug can see its name, address, parish, place on the map, phone and WhatsApp numbers and opening hours, and the name, brand, part number, condition and price of the parts it has in stock. They never see how many you have, what you paid, your sales, your staff or your notes. You can turn this off for each shop at any time. Companies that host our data, send our emails and deliver phone alerts handle it for us.`,
    `<strong>Orders to a mechanic.</strong> If your business is a mechanic, anyone using Roam Plug can also see your services and prices. When a customer sends you an order, everyone in your business can see it. You get their full name, phone number and plate only after you say yes, and we erase them, with their words and the photos, when the order ends without the car coming, or 30 days after it ends. Use them only for that job. Photos you take of a customer's car go only to that customer, and to Roam staff if the customer tells us something is wrong. Roam staff can see how fast you answer, and how your orders end.`,
    `<strong>Photos.</strong> Roam staff look at each photo of your parts and your shop front first. After that, anyone using Roam Plug can see the photos of the parts you have in stock and of your shop front. Photograph the part or the shop only, never people. If you delete a photo, it leaves Roam Plug.`,
    `<strong>What we count.</strong> For each shop, we count how many phones opened its page in Roam Plug, and how many tapped Call, WhatsApp or Directions, and show the store the totals for each week. To count a phone only once, the phone itself remembers what it already told us that week. When someone looks for a part that no shop has, stores can see the part, the car's make and model, and how many searches there were. We never keep or show who it was. We keep these numbers for up to 12 months.`,
    `<strong>Deleting your account.</strong> In the app: My account, then Delete my account. Without the app: sign in at <a href="https://partners.roamplug.app/account">partners.roamplug.app</a> and do the same, or email <a href="mailto:${MAIL}?subject=Delete%20my%20Roam%20Plug%20Partners%20account">${MAIL}</a> from the address on your account. Your sign-in, memberships and phone alerts are removed. Sales, stock and order records stay with the business they belong to.`,
    `<strong>Closed stores.</strong> A business you close is deleted 12 months later, with its sales, stock and order records. We email its owners 30 days before.`,
  ]],
  ['plug', 'Roam Plug', [
    `<strong>Without an account.</strong> You can look around Roam Plug without signing in. We don't ask who you are.`,
    `<strong>Where you are.</strong> If you allow it, the app uses your location while it is open, never in the background. To find what is near you, it sends us only a rough position, to about 1 km, and we don't keep it with your account. When you add a place, we keep the exact spot you put on the map and how good your phone's location was. When you log fuel with location on, we keep your phone's location readings for 30 days, to find the gas station. If we're sure which station it was, we keep that one spot with your fill. If you share where you are, it goes only to who you choose.`,
    `<strong>Alerts on your phone.</strong> If you turn them on, we keep an address for your phone, so Google can bring them to it. We delete it when you sign out or delete your account, or when you haven't opened the app for 90 days.`,
    `<strong>What we keep with your account.</strong> Your name, email and the country you choose; your vehicle's make, model, year, colour, engine size, seats and body type, its plate, chassis and engine numbers, the numbers and dates on its papers, and the codes on its ID label; your odometer readings, fuel, service and reminders, with where you filled up and any receipt photo you add; what you save; the orders you send to mechanics; and the places, prices, routes and problems you send us. We don't collect your contacts or card details.`,
    `<strong>Photos of your papers, odometer and the pump or receipt.</strong> To read them, we send the photo to a reading service, Google or OpenAI. We keep the details, never the picture. We don't read or keep the owner's name, address or TRN.`,
    `<strong>The photo of your car's ID label.</strong> It is read the same way. We keep it only when Roam staff have to look at it to know which version your car is. It is deleted when they decide, or after 30 days at most. They see the label, never your name, email, phone number or plate.`,
    `<strong>Asking a shop to hold a part.</strong> When you ask a shop to hold a part, that shop gets the name and phone number you type, so it can answer and find your part. Roam staff can't see them in our tools. We erase them when the shop says no, when you cancel, when nobody answers, or when the hold is over, by the next night. We keep which part it was and how it ended for 90 days, so you can see it in My holds. If you leave the number on your phone, the app fills it in next time; signing out clears it.`,
    `<strong>Ordering from a mechanic.</strong> When you send an order, that shop gets your first name, your car's make, model, year and size, what you want done, and what you say is wrong with any photos you add. If it says yes, it also gets your full name, your phone number and the plate if there is one. It never gets your papers, chassis number, odometer, fuel or other services. Roam staff can see the shop, the car, the jobs and the prices, but not who you are, your words or your photos, unless you tell us in the app that something is wrong. Then they see the whole order, and each look is written down. If your car never went to the shop, we erase your name, number, plate, words and photos when the order ends. If it did, we erase them 30 days after the order ends, or 30 days after we finish looking into a problem. Photo files go by the next night. We keep the shop, the car, the jobs and the prices for as long as you have an account, so you can look back, and we add the finished service to your car's history. If you leave the number on your phone, the app fills it in next time; signing out clears it.`,
    `<strong>What we count.</strong> When you look for a car part or open a parts shop, we count it without your name, as section 5 says. We also count how many phones open Roam Plug for the first time, open it on a day, and come back a week later, with the country and whether they started as a driver or a pedestrian. We don't count who.`,
    `<strong>Why.</strong> To run the app for you, and to keep its places and fares right. We don't sell your information or use it for ads.`,
    `<strong>Who sees it.</strong> Roam staff check the places, routes and problems you send before anyone else can see them. The price per litre from a fuel log can be shown to everyone as that station's price, without your name, once a second person's price agrees or Roam staff approve it. A place or stand we add, with its photo, is then open to everyone, without your name. Companies that host our data and send our emails handle it for us. Maps come from OpenStreetMap, which sees your internet address and the area on the map. Google, Apple or Waze handle directions you open with them, and Google or Apple handle signing in with them.`,
    `<strong>Your copy, and deleting your account.</strong> In the app: Me, then Privacy, then Download my data or Delete my account. Without the app: email <a href="mailto:${MAIL}?subject=Delete%20my%20Roam%20Plug%20account">${MAIL}</a> from the address on your account. We delete your sign-in, your vehicle, your records, what you saved and the photos you sent. A mechanic keeps the jobs and prices of an order, without anything about you. Places and stands we already added to the map stay, with their photo, without your name.`,
  ]],
  ['ttag-reader', 'Roam Fleet T-Tag Reader (browser extension)', [
    `<strong>What it is.</strong> A browser extension for companies that use Roam Fleet, published by Digital Goodys, which builds the Roam apps. It brings your own T-Tag records into your company's Roam Fleet account. JIO and T-Tag don't make it or run it.`,
    `<strong>When it reads.</strong> Only after you agree in the extension, and only when someone in your company presses Pull from T-Tag in Roam Fleet. It works on the T-Tag and Roam Fleet websites and nowhere else.`,
    `<strong>What it reads.</strong> The number, name, status and balance of each tag on your T-Tag account; and, for the tags you have in Roam Fleet, each toll's plaza, lane, date, time and amount, each top-up with its T-Tag transaction number, and each rebate. A toll shows where a vehicle was and when.`,
    `<strong>What it never does.</strong> You sign in to T-Tag yourself. The extension never reads or saves your T-Tag password or cookies, and never changes anything on T-Tag.`,
    `<strong>Why, and who sees it.</strong> We use these records only to keep your company's toll records in Roam Fleet. People in your company who are allowed to see tolls can see them, and Roam staff only when they help you with your account, fix a problem or keep Roam safe. The company that hosts our data keeps it for us. We don't sell it, use it for ads, or use it to decide on credit or loans.`,
    `<strong>Where it is kept.</strong> It is sent over a secure connection and kept in your company's Roam Fleet account until you ask us to delete it. Your browser keeps the details of a pull only while it runs, and remembers that you agreed.`,
    `<strong>Stopping, and deleting.</strong> Press the extension's icon, then Stop reading T-Tag, or remove the extension from your browser. To delete records it already brought in, email <a href="mailto:${MAIL}?subject=Delete%20my%20T-Tag%20records">${MAIL}</a> from the address on your account.`,
    `<strong>Chrome Web Store rules.</strong> The use of information received by Roam Fleet T-Tag Reader will adhere to the Chrome Web Store User Data Policy, including the Limited Use requirements.`,
  ]],
  ['driver', 'Roam Driver', [
    `<strong>Where you are, during a trip.</strong> When you start a trip, Roam Driver collects your exact location to record the route and distance, even when the app is closed, the screen is locked or you are using another app. It asks you first, and you can say Not now. On Android a notification shows the whole time. Recording stops when you complete or cancel the trip, and by itself after 12 hours. The route is saved with the trip.`,
    `<strong>Where you are, while you are online.</strong> If you go online for ride requests, we also use your location to find requests near you. On a ride booked through Roam, the passenger can see where you are. Location updates from a ride are kept for 30 days. Going offline stops it.`,
    `<strong>What we keep about you.</strong> Your name, email and phone number; your licence, proof of address and any other papers you or your company add; the vehicle you drive; bank details, if they are added for your pay; when you were online; and the ID that Uber or inDrive gives you, so your trips can be matched.`,
    `<strong>What you log.</strong> Trips with their times, places and fares; fuel, tolls, repairs and the condition of your vehicle; odometer readings; the cash you collected and paid in; and the photos you take of pumps, receipts, odometers and papers.`,
    `<strong>Photos that are read for you.</strong> To save you typing, we send photos of pumps, receipts, odometers and papers to a reading service, Google or OpenAI, which reads the numbers and dates for us.`,
    `<strong>Who sees it.</strong> If you drive for a company, the people there who are allowed to can see your trips with their routes, your logs, photos, papers and pay. That is how they pay you and look after the vehicle. Another company never can. Roam staff see it only when they help you, fix a problem or keep Roam safe. Companies that host our data, read photos, show maps, send our emails and tell us when the app fails handle it for us. We don't sell it or use it for ads.`,
    `<strong>When the app fails.</strong> The app sends us a report: what went wrong, the kind of phone, and sometimes a recording of the screens with the words and pictures hidden.`,
    `<strong>How long we keep it.</strong> While you have an account. If you leave a company, your bank details there are deleted after 90 days, once nothing is owed either way. Records of when you were online are deleted after 400 days.`,
    `<strong>Deleting your account.</strong> In the app: Settings, then Delete my account. Without the app: email <a href="mailto:${MAIL}?subject=Delete%20my%20Roam%20Driver%20account">${MAIL}</a> from the address on your account. Your sign-in, your personal details and your licence and address photos are removed. Trips, pay, fuel, toll and money records that a company must keep by law stay with that company, with your name only where the company needs it.`,
  ]],
  ['fleet', 'Roam Fleet', [
    `<strong>What we keep.</strong> Your name, email and phone number; your company and the people you invite; your vehicles and their papers; your drivers and what is in section 8; and the trips, fuel, tolls, repairs, payments and bank, card and platform statements you upload or enter.`,
    `<strong>Where your vehicles are.</strong> Only if you fit a tracker to a vehicle and add it to Roam Fleet. Then we collect where that vehicle is and how far it goes, all the time the tracker is on, whether or not a trip is running. Tell the people who drive it.`,
    `<strong>Documents that are read for you.</strong> When you ask us to read a photo or a document, we send it to a reading service, Google or OpenAI, which reads the details for us.`,
    `<strong>Who sees it.</strong> The people in your company, by the role you give them, and each driver sees their own. Another company never can. Roam staff see it only when they help you, fix a problem or keep Roam safe. Companies that host our data, read documents, show maps, send our emails and tell us when the app fails handle it for us. We don't sell it or use it for ads.`,
    `<strong>Deleting your account.</strong> In Roam Fleet: open your account menu, then Delete my account. If you own a company with other people in it, hand it to someone else first, or ask us to close it. Without the app: email <a href="mailto:${MAIL}?subject=Delete%20my%20Roam%20Fleet%20account">${MAIL}</a> from the address on your account. Money records that must be kept by law are kept.`,
  ]],
];

export const TERMS = [
  ['agree', 'Agreeing to these terms', [
    `These terms are between you and the people who make and run the Roam apps. By using a Roam app or this website, you agree to them. If you use Roam for a company, you agree for that company too, so make sure you are allowed to.`,
    `If you are under 18, ask a parent or guardian first.`,
  ]],
  ['account', 'Your account', [
    `Give us true details, keep your password to yourself, and tell us if someone else gets into your account. What is done from your account counts as done by you.`,
    `If a company invites you, that company decides what you can see and do in its account, and it can remove you.`,
  ]],
  ['driving', 'On the road', [
    `Never use an app while you are driving. Stop somewhere safe first. The law, the road signs and the police come before anything an app tells you.`,
    `Roam is not an emergency service. In an emergency, call the emergency numbers.`,
  ]],
  ['right', 'When the information is wrong', [
    `<strong>Places, routes and fares.</strong> Some come from people like you, and things change. The fare in the app is a guide. It is not a promise of what you will be charged.`,
    `<strong>Numbers read from photos.</strong> The app reads pumps, receipts, odometers and papers for you, and it can misread one. Check what matters.`,
    `<strong>Pay and money.</strong> Roam Fleet works sums out from what your company enters and uploads. Your company decides what it pays and keeps its own records for tax and the law.`,
    `<strong>Parts.</strong> Shops enter their own stock and prices. When you buy from a shop, that is between you and the shop.`,
    `<strong>Mechanics.</strong> Shops set their own prices and do the work, and you pay the shop. Roam only passes your order on: we don't do the work, hold the money or give refunds. A shop may do, and charge for, only the jobs you agreed to in the app. If something goes wrong, talk to the shop, and tell us in the app.`,
  ]],
  ['yours', 'What you add stays yours', [
    `Your records, photos and papers are yours. You let us keep them and use them to run the app. When you send a place, a route, a price or a photo of a place to Roam Plug, you let us show it to everyone, without your name.`,
    `Only add what is true and what you are allowed to share.`,
  ]],
  ['fair', 'Playing fair', [
    `Don't break the law with Roam, make up trips or records, get into accounts or data that aren't yours, copy our data in bulk, or try to break the apps. If you do, we can pause or close your account.`,
  ]],
  ['cost', 'What it costs', [
    `If something in Roam costs money, you will see the price and agree to it before you pay. Your phone company may charge you for data.`,
  ]],
  ['stopping', 'Changes and stopping', [
    `We keep changing the apps, and we can stop one. If we do, we will tell you first when we can, so you can take a copy of your records. You can stop at any time: <a href="/help">Help</a> shows how to delete your account.`,
    `If we change these terms, the date at the top changes too. If the change is a big one, we will tell you in the app.`,
  ]],
  ['liability', 'If something goes wrong', [
    `We work to keep Roam running and right, but we can't promise it will always be on or never make a mistake. You use it as it is.`,
    `As far as the law allows, we are not responsible for losses that come from the app being off, from wrong information, or from what another person or company does. If we are responsible, the most we pay is what you paid us for that app in the 12 months before.`,
    `Nothing here takes away a right the law gives you.`,
  ]],
  ['law', 'The law and questions', [
    `The law of Jamaica applies to these terms. For how we treat your information, see <a href="/privacy">Privacy</a>.`,
    `Questions? Email <a href="mailto:${MAIL}?subject=Terms%20question">${MAIL}</a>.`,
  ]],
];
