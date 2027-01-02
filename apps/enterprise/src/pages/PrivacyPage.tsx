import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { LegalLayout } from '@/components/legal/LegalLayout';
import { ROAM_LEGAL } from '@roam/business-config';

export function PrivacyPage() {
  // The browser looks for #section before React has drawn it, so go there once it exists.
  useEffect(() => {
    if (window.location.hash) document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ behavior: 'instant' });
  }, []);

  return (
    <LegalLayout active="privacy">
      <div className="rounded-xl border border-outline-variant bg-white p-8 shadow-sm md:p-16">
        <header className="mb-12 border-b border-outline-variant pb-8">
          <h1 className="mb-2 text-5xl font-bold text-haul-indigo">Privacy Policy</h1>
          <p className="text-on-surface-variant">Last Updated: January 2027</p>
        </header>

        <section className="mb-12 rounded-lg border border-outline-variant/30 bg-surface-container-low p-6">
          <h2 className="mb-4 text-sm font-medium uppercase tracking-widest text-haul-indigo">
            Table of Contents
          </h2>
          <ul className="grid grid-cols-1 gap-y-3 md:grid-cols-2 md:gap-x-8">
            <li><a href="#collect" className="text-rides-blue hover:underline">1. Information We Collect</a></li>
            <li><a href="#use" className="text-rides-blue hover:underline">2. How We Use Data</a></li>
            <li><a href="#sharing" className="text-rides-blue hover:underline">3. Data Sharing</a></li>
            <li><a href="#rights" className="text-rides-blue hover:underline">4. Your Rights</a></li>
            <li><a href="#plug-partners" className="text-rides-blue hover:underline">5. Roam Plug Partners (parts stores and mechanics)</a></li>
            <li><a href="#plug" className="text-rides-blue hover:underline">6. Roam Plug</a></li>
            <li><a href="#ttag-reader" className="text-rides-blue hover:underline">7. Roam Fleet T-Tag Reader (browser extension)</a></li>
            <li><a href="#driver" className="text-rides-blue hover:underline">8. Roam Driver</a></li>
            <li><a href="#fleet" className="text-rides-blue hover:underline">9. Roam Fleet</a></li>
          </ul>
        </section>

        <div className="mx-auto max-w-3xl space-y-16">
          <section id="collect" className="scroll-mt-32">
            <h2 className="mb-6 text-2xl font-semibold text-haul-indigo">1. Information We Collect</h2>
            <div className="space-y-4 text-lg leading-relaxed text-fleet-slate">
              <p>
                Roam Enterprise collects information to provide better services to all our users—from
                figuring out basic stuff like which language you speak, to more complex things like
                which logistics route you&apos;ll find most useful or the real-time location of your
                fleet.
              </p>
              <p>We collect information in the following ways:</p>
              <ul className="list-disc space-y-2 pl-6 marker:text-haul-indigo">
                <li>
                  <strong>Information you give us.</strong> For example, many of our services require
                  you to sign up for a Roam Account. When you do, we&apos;ll ask for personal
                  information, like your name, email address, telephone number or credit card to store
                  with your account.
                </li>
                <li>
                  <strong>Information we get from your use of our services.</strong> We collect
                  information about the services that you use and how you use them, like when you
                  watch a training video on our platform or interact with our logistics dashboard.
                </li>
              </ul>
            </div>
          </section>

          <section id="use" className="scroll-mt-32">
            <h2 className="mb-6 text-2xl font-semibold text-haul-indigo">2. How We Use Data</h2>
            <div className="space-y-4 text-lg leading-relaxed text-fleet-slate">
              <p>
                We use the information we collect from all of our services to provide, maintain,
                protect and improve them, to develop new ones, and to protect Roam and our users.
              </p>
              <p>Specifically, we use your data for:</p>
              <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded border border-outline-variant bg-surface-bright p-4">
                  <h4 className="mb-2 text-sm font-medium text-haul-indigo">Service Operations</h4>
                  <p className="text-base">
                    Maintaining fleet tracking, route optimization, and secure communication channels.
                  </p>
                </div>
                <div className="rounded border border-outline-variant bg-surface-bright p-4">
                  <h4 className="mb-2 text-sm font-medium text-haul-indigo">Safety & Security</h4>
                  <p className="text-base">
                    Authenticating accounts and detecting fraudulent activity within enterprise portals.
                  </p>
                </div>
              </div>
            </div>
          </section>

          <section id="sharing" className="scroll-mt-32">
            <h2 className="mb-6 text-2xl font-semibold text-haul-indigo">3. Data Sharing</h2>
            <div className="space-y-4 text-lg leading-relaxed text-fleet-slate">
              <p>
                We do not share personal information with companies, organizations and individuals
                outside of Roam unless one of the following circumstances applies:
              </p>
              <ul className="list-disc space-y-2 pl-6 marker:text-haul-indigo">
                <li>
                  <strong>With your consent:</strong> We will share personal information with
                  companies, organizations or individuals outside of Roam when we have your consent to
                  do so.
                </li>
                <li>
                  <strong>With domain administrators:</strong> If your Roam Account is managed for you
                  by a domain administrator, then your domain administrator and resellers who provide
                  user support to your organization will have access to your Account information.
                </li>
                <li>
                  <strong>For external processing:</strong> We provide personal information to our
                  affiliates or other trusted businesses or persons to process it for us, based on our
                  instructions and in compliance with our Privacy Policy and any other appropriate
                  confidentiality and security measures.
                </li>
              </ul>
            </div>
          </section>

          <section id="rights" className="scroll-mt-32">
            <h2 className="mb-6 text-2xl font-semibold text-haul-indigo">4. Your Rights</h2>
            <div className="space-y-4 text-lg leading-relaxed text-fleet-slate">
              <p>
                Under the GDPR and other applicable data protection laws, you have specific rights
                regarding your personal data. These include:
              </p>
              <div className="space-y-4 border-l-4 border-dash-cyan bg-surface-container-low/50 py-4 pl-6">
                <p><strong>Right to Access:</strong> You can request a copy of the personal data we hold about you.</p>
                <p><strong>Right to Erasure:</strong> You can request that we delete your data under certain conditions.</p>
                <p><strong>Right to Object:</strong> You have the right to object to our processing of your personal data for direct marketing purposes.</p>
              </div>
              <p className="mt-8">
                To use any of these rights, email{' '}
                <a href={`mailto:${ROAM_LEGAL.privacyContactEmail}?subject=Privacy%20request`} className="break-words text-rides-blue underline">{ROAM_LEGAL.privacyContactEmail}</a>.
              </p>
            </div>
          </section>

          <section id="plug-partners" className="scroll-mt-32">
            <h2 className="mb-6 text-2xl font-semibold text-haul-indigo">5. Roam Plug Partners (parts stores and mechanics)</h2>
            <div className="space-y-4 text-lg leading-relaxed text-fleet-slate">
              <p>
                <strong>What we keep.</strong> Your name, email and phone number; your business, shops and
                staff; the parts, services, prices, photos, sales and counts you enter; the name and phone number you
                type when you hold a part for a customer, or that a customer sends you from Roam Plug; reports when the app fails. If you allow
                notifications, we also keep an address for your phone so we can send the morning alert and tell you about orders. We
                don&apos;t collect your contacts or card details. The Android app doesn&apos;t use your location.
                On the website, we use it only if you tap <strong>Use my location</strong>, to put your shop on
                the map.
              </p>
              <p>
                <strong>Why.</strong> To run the app for your store, and to show your shop to people looking for parts or a mechanic. We don&apos;t sell it or use it for ads.
              </p>
              <p>
                <strong>Who sees it.</strong> You and the people you invite, by their role, and Roam staff who
                support you. When Roam has checked a shop, anyone using Roam Plug can see its name, address,
                parish, place on the map, phone and WhatsApp numbers and opening hours, and the name, brand, part
                number, condition and price of the parts it has in stock. They never see how many you have, what
                you paid, your sales, your staff or your notes. You can turn this off for each shop at any time.
                Companies that host our data, send our emails and deliver phone alerts handle it for us.
              </p>
              <p>
                <strong>Orders to a mechanic.</strong> If your business is a mechanic, anyone using Roam Plug can also see your services and prices. When a customer sends you an order, everyone in your business can see it. You get their full name, phone number and plate only after you say yes, and we erase them, with their words and the photos, when the order ends without the car coming, or 30 days after it ends. Use them only for that job. Photos you take of a customer&apos;s car go only to that customer, and to Roam staff if the customer tells us something is wrong. Roam staff can see how fast you answer, and how your orders end.
              </p>
              <p>
                <strong>Photos.</strong> Roam staff look at each photo of your parts and your shop front first. After that, anyone using Roam Plug
                can see the photos of the parts you have in stock and of your shop front. Photograph the part or
                the shop only, never people. If you delete a photo, it leaves Roam Plug.
              </p>
              <p>
                <strong>What we count.</strong> For each shop, we count how many phones opened its page in Roam
                Plug, and how many tapped Call, WhatsApp or Directions, and show the store the totals for each
                week. To count a phone only once, the phone itself remembers what it already told us that week.
                When someone looks for a part that no shop has, stores can see the part, the car&apos;s make and
                model, and how many searches there were. We never keep or show who it was. We keep these numbers
                for up to 12 months.
              </p>
              <p>
                <strong>Deleting your account.</strong> In the app: My account, then Delete my account. Without
                the app: sign in at{' '}
                <a href="https://partners.roamplug.app/account" className="text-rides-blue underline">partners.roamplug.app</a>{' '}
                and do the same, or email{' '}
                <a href={`mailto:${ROAM_LEGAL.privacyContactEmail}?subject=Delete%20my%20Roam%20Plug%20Partners%20account`} className="break-words text-rides-blue underline">{ROAM_LEGAL.privacyContactEmail}</a>{' '}
                from the address on your account. Your sign-in, memberships and phone alerts are removed. Sales, stock and order records stay with the business they belong to.
              </p>
              <p>
                <strong>Closed stores.</strong> A business you close is deleted 12 months later, with its sales, stock and order records. We email its owners 30 days before.
              </p>
            </div>
          </section>

          <section id="plug" className="scroll-mt-32">
            <h2 className="mb-6 text-2xl font-semibold text-haul-indigo">6. Roam Plug</h2>
            <div className="space-y-4 text-lg leading-relaxed text-fleet-slate">
              <p>
                <strong>Without an account.</strong> You can look around Roam Plug without signing in. We don&apos;t ask who you are.
              </p>
              <p>
                <strong>Where you are.</strong> If you allow it, the app uses your location while it is open, never in the background. To find what is near you, it sends us only a rough position, to about 1 km, and we don&apos;t keep it with your account. When you add a place, we keep the exact spot you put on the map and how good your phone&apos;s location was. When you log fuel with location on, we keep your phone&apos;s location readings for 30 days, to find the gas station. If we&apos;re sure which station it was, we keep that one spot with your fill. If you share where you are, it goes only to who you choose.
              </p>
              <p>
                <strong>Alerts on your phone.</strong> If you turn them on, we keep an address for your phone, so Google can bring them to it. We delete it when you sign out or delete your account, or when you haven&apos;t opened the app for 90 days.
              </p>
              <p>
                <strong>What we keep with your account.</strong> Your name, email and the country you choose; your vehicle&apos;s make, model, year, colour, engine size, seats and body type, its plate, chassis and engine numbers, the numbers and dates on its papers, and the codes on its ID label; your odometer readings, fuel, service and reminders, with where you filled up and any receipt photo you add; what else you say you paid for the car, such as parts, washes, parking and tolls; what you save; the orders you send to mechanics; and the places, prices, routes and problems you send us. We don&apos;t collect your contacts or card details.
              </p>
              <p>
                <strong>Photos of your papers, odometer and the pump or receipt.</strong> To read them, we send the photo to a reading service, Google or OpenAI. We keep the details, never the picture. We don&apos;t read or keep the owner&apos;s name, address or TRN.
              </p>
              <p>
                <strong>The photo of your car&apos;s ID label.</strong> It is read the same way. We keep it only when Roam staff have to look at it to know which version your car is. It is deleted when they decide, or after 30 days at most. They see the label, never your name, email, phone number or plate.
              </p>
              <p>
                <strong>Asking a shop to hold a part.</strong> When you ask a shop to hold a part, that shop gets the name and phone number you type, so it can answer and find your part. Roam staff can&apos;t see them in our tools. We erase them when the shop says no, when you cancel, when nobody answers, or when the hold is over, by the next night. We keep which part it was and how it ended for 90 days, so you can look back. If you add it to your spending, we keep that with your account. If you leave the number on your phone, the app fills it in next time; signing out clears it.
              </p>
              <p>
                <strong>Ordering from a mechanic.</strong> When you send an order, that shop gets your first name, your car&apos;s make, model, year and size, what you want done, and what you say is wrong with any photos you add. If it says yes, it also gets your full name, your phone number and the plate if there is one. It never gets your papers, chassis number, odometer, fuel or other services. Roam staff can see the shop, the car, the jobs and the prices, but not who you are, your words or your photos, unless you tell us in the app that something is wrong. Then they see the whole order, and each look is written down. If your car never went to the shop, we erase your name, number, plate, words and photos when the order ends. If it did, we erase them 30 days after the order ends, or 30 days after we finish looking into a problem. Photo files go by the next night. We keep the shop, the car, the jobs and the prices for as long as you have an account, so you can look back, and we add the finished service to your car&apos;s history. If you leave the number on your phone, the app fills it in next time; signing out clears it.
              </p>
              <p>
                <strong>What we count.</strong> When you look for a car part or open a parts shop, we count it
                without your name, as section 5 says. We also count how many phones open Roam Plug for the first
                time, open it on a day, and come back a week later, with the country and whether they started as
                a driver or a pedestrian. We don&apos;t count who.
              </p>
              <p>
                <strong>Why.</strong> To run the app for you, and to keep its places and fares right. We don&apos;t sell your information or use it for ads.
              </p>
              <p>
                <strong>Who sees it.</strong> Roam staff check the places, routes and problems you send before anyone else can see them. The price per litre from a fuel log can be shown to everyone as that station&apos;s price, without your name, once a second person&apos;s price agrees or Roam staff approve it. A place or stand we add, with its photo, is then open to everyone, without your name. Companies that host our data and send our emails handle it for us. Maps come from OpenStreetMap, which sees your internet address and the area on the map. Google, Apple or Waze handle directions you open with them, and Google or Apple handle signing in with them.
              </p>
              <p>
                <strong>Your copy, and deleting your account.</strong> In the app: Me, then Privacy, then
                Download my data or Delete my account. Without the app: email{' '}
                <a href={`mailto:${ROAM_LEGAL.privacyContactEmail}?subject=Delete%20my%20Roam%20Plug%20account`} className="break-words text-rides-blue underline">{ROAM_LEGAL.privacyContactEmail}</a>{' '}
                from the address on your account. We delete your sign-in, your vehicle, your records, what you saved and the photos you sent. A mechanic keeps the jobs and prices of an order, without anything about you. Places and stands we already added to the map
                stay, with their photo, without your name.
              </p>
            </div>
          </section>

          <section id="ttag-reader" className="scroll-mt-32">
            <h2 className="mb-6 text-2xl font-semibold text-haul-indigo">7. Roam Fleet T-Tag Reader (browser extension)</h2>
            <div className="space-y-4 text-lg leading-relaxed text-fleet-slate">
              <p>
                <strong>What it is.</strong> A browser extension for companies that use Roam Fleet, published by Digital Goodys, which builds the Roam apps. It brings your own T-Tag records into your company&apos;s Roam Fleet account. JIO and T-Tag don&apos;t make it or run it.
              </p>
              <p>
                <strong>When it reads.</strong> Only after you agree in the extension, and only when someone in your company presses Pull from T-Tag in Roam Fleet. It works on the T-Tag and Roam Fleet websites and nowhere else.
              </p>
              <p>
                <strong>What it reads.</strong> The number, name, status and balance of each tag on your T-Tag account; and, for the tags you have in Roam Fleet, each toll&apos;s plaza, lane, date, time and amount, each top-up with its T-Tag transaction number, and each rebate. A toll shows where a vehicle was and when.
              </p>
              <p>
                <strong>What it never does.</strong> You sign in to T-Tag yourself. The extension never reads or saves your T-Tag password or cookies, and never changes anything on T-Tag.
              </p>
              <p>
                <strong>Why, and who sees it.</strong> We use these records only to keep your company&apos;s toll records in Roam Fleet. People in your company who are allowed to see tolls can see them, and Roam staff only when they help you with your account, fix a problem or keep Roam safe. The company that hosts our data keeps it for us. We don&apos;t sell it, use it for ads, or use it to decide on credit or loans.
              </p>
              <p>
                <strong>Where it is kept.</strong> It is sent over a secure connection and kept in your company&apos;s Roam Fleet account until you ask us to delete it. Your browser keeps the details of a pull only while it runs, and remembers that you agreed.
              </p>
              <p>
                <strong>Stopping, and deleting.</strong> Press the extension&apos;s icon, then Stop reading T-Tag, or remove the extension from your browser. To delete records it already brought in, email{' '}
                <a href={`mailto:${ROAM_LEGAL.privacyContactEmail}?subject=Delete%20my%20T-Tag%20records`} className="break-words text-rides-blue underline">{ROAM_LEGAL.privacyContactEmail}</a>{' '}
                from the address on your account.
              </p>
              <p>
                <strong>Chrome Web Store rules.</strong> The use of information received by Roam Fleet T-Tag Reader will adhere to the Chrome Web Store User Data Policy, including the Limited Use requirements.
              </p>
            </div>
          </section>

          <section id="driver" className="scroll-mt-32">
            <h2 className="mb-6 text-2xl font-semibold text-haul-indigo">8. Roam Driver</h2>
            <div className="space-y-4 text-lg leading-relaxed text-fleet-slate">
              <p>
                <strong>Where you are, during a trip.</strong> When you start a trip, Roam Driver collects your exact location to record the route and distance, even when the app is closed, the screen is locked or you are using another app. It asks you first, and you can say Not now. On Android a notification shows the whole time. Recording stops when you complete or cancel the trip, and by itself after 12 hours. The route is saved with the trip.
              </p>
              <p>
                <strong>Where you are, while you are online.</strong> If you go online for ride requests, we also use your location to find requests near you. On a ride booked through Roam, the passenger can see where you are. Location updates from a ride are kept for 30 days. Going offline stops it.
              </p>
              <p>
                <strong>What we keep about you.</strong> Your name, email and phone number; your licence, proof of address and any other papers you or your company add; the vehicle you drive; bank details, if they are added for your pay; when you were online; and the ID that Uber or inDrive gives you, so your trips can be matched.
              </p>
              <p>
                <strong>What you log.</strong> Trips with their times, places and fares; fuel, tolls, repairs and the condition of your vehicle; odometer readings; the cash you collected and paid in; and the photos you take of pumps, receipts, odometers and papers.
              </p>
              <p>
                <strong>Photos that are read for you.</strong> To save you typing, we send photos of pumps, receipts, odometers and papers to a reading service, Google or OpenAI, which reads the numbers and dates for us.
              </p>
              <p>
                <strong>Who sees it.</strong> If you drive for a company, the people there who are allowed to can see your trips with their routes, your logs, photos, papers and pay. That is how they pay you and look after the vehicle. Another company never can. Roam staff see it only when they help you, fix a problem or keep Roam safe. Companies that host our data, read photos, show maps, send our emails and tell us when the app fails handle it for us. We don&apos;t sell it or use it for ads.
              </p>
              <p>
                <strong>When the app fails.</strong> The app sends us a report: what went wrong, the kind of phone, and sometimes a recording of the screens with the words and pictures hidden.
              </p>
              <p>
                <strong>How long we keep it.</strong> While you have an account. If you leave a company, your bank details there are deleted after 90 days, once nothing is owed either way. Records of when you were online are deleted after 400 days.
              </p>
              <p>
                <strong>Deleting your account.</strong> In the app: Settings, then Delete my account. Without the app: email{' '}
                <a href={`mailto:${ROAM_LEGAL.privacyContactEmail}?subject=Delete%20my%20Roam%20Driver%20account`} className="break-words text-rides-blue underline">{ROAM_LEGAL.privacyContactEmail}</a>{' '}
                from the address on your account. Your sign-in, your personal details and your licence and address photos are removed. Trips, pay, fuel, toll and money records that a company must keep by law stay with that company, with your name only where the company needs it.
              </p>
            </div>
          </section>

          <section id="fleet" className="scroll-mt-32 pb-12">
            <h2 className="mb-6 text-2xl font-semibold text-haul-indigo">9. Roam Fleet</h2>
            <div className="space-y-4 text-lg leading-relaxed text-fleet-slate">
              <p>
                <strong>What we keep.</strong> Your name, email and phone number; your company and the people you invite; your vehicles and their papers; your drivers and what is in section 8; and the trips, fuel, tolls, repairs, payments and bank, card and platform statements you upload or enter.
              </p>
              <p>
                <strong>Where your vehicles are.</strong> Only if you fit a tracker to a vehicle and add it to Roam Fleet. Then we collect where that vehicle is and how far it goes, all the time the tracker is on, whether or not a trip is running. Tell the people who drive it.
              </p>
              <p>
                <strong>Documents that are read for you.</strong> When you ask us to read a photo or a document, we send it to a reading service, Google or OpenAI, which reads the details for us.
              </p>
              <p>
                <strong>Who sees it.</strong> The people in your company, by the role you give them, and each driver sees their own. Another company never can. Roam staff see it only when they help you, fix a problem or keep Roam safe. Companies that host our data, read documents, show maps, send our emails and tell us when the app fails handle it for us. We don&apos;t sell it or use it for ads.
              </p>
              <p>
                <strong>Deleting your account.</strong> In Roam Fleet: open your account menu, then Delete my account. If you own a company with other people in it, hand it to someone else first, or ask us to close it. Without the app: email{' '}
                <a href={`mailto:${ROAM_LEGAL.privacyContactEmail}?subject=Delete%20my%20Roam%20Fleet%20account`} className="break-words text-rides-blue underline">{ROAM_LEGAL.privacyContactEmail}</a>{' '}
                from the address on your account. Money records that must be kept by law are kept.
              </p>
            </div>
          </section>
        </div>

        <div className="mt-16 flex flex-col items-center justify-between gap-6 border-t border-outline-variant pt-8 md:flex-row">
          <p className="text-on-surface-variant">Questions about this policy?</p>
          <a
            href={`mailto:${ROAM_LEGAL.privacyContactEmail}?subject=Privacy%20question`}
            className="rounded bg-haul-indigo px-8 py-3 text-sm font-medium text-white transition-opacity hover:opacity-90"
          >
            Email us
          </a>
        </div>
      </div>
    </LegalLayout>
  );
}
