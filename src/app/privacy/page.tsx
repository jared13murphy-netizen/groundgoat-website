import Link from 'next/link'
import { LEGAL_LAST_UPDATED } from '@/lib/legalDate'

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-gg-black pt-24 pb-12">
      <div className="max-w-4xl mx-auto px-6">
        <div className="mb-12">
          <h1 className="font-display text-4xl md:text-5xl font-bold text-white mb-4">Privacy Policy</h1>
          <p className="text-gg-gray-400">Last Updated: {LEGAL_LAST_UPDATED}</p>
        </div>

        <div className="space-y-8 text-gg-gray-300">
          <section>
            <p className="text-lg">Ground Goat ("we," "us," or "our") is committed to protecting your privacy. This Privacy Policy explains how we collect, use, disclose, and safeguard your information when you use our mobile application and website.</p>
          </section>

          <section>
            <h2 className="font-display text-2xl font-bold text-white mb-4">Information We Collect</h2>
            <h3 className="font-semibold text-white mt-4 mb-2">Personal Information</h3>
            <p>When you create an account, we collect:</p>
            <ul className="list-disc list-inside mt-2 space-y-1">
              <li>Name (first and last)</li>
              <li>Email address</li>
              <li>Phone number</li>
              <li>Billing information for subscriptions</li>
            </ul>

            <h3 className="font-semibold text-white mt-4 mb-2">Usage Information</h3>
            <p>We automatically collect certain information when you use the App or website:</p>
            <ul className="list-disc list-inside mt-2 space-y-1">
              <li>Device information (type, operating system, browser), and whether you used our website, iPhone app or Android app.</li>
              <li>Activity in Ground Goat, linked to your account, with when and how often: the parcels, tracts, auctions and listings you open; the searches you run (including Goat Search questions and our answers, comparable-sales searches, and your use of the button that shows an owner&apos;s other land); the filters you use; the reports you create; and the land, auctions, Map It projects and notes you save.</li>
              <li>Facts about the land in that activity: state and county, acres, percent tillable, soil rating, land type, price, auction company, listing type and status, and whether the land appears to be owned by you (for parcels, we compare the public owner name with the first and last name on your account).</li>
              <li>On our website: pages visited, the link or ad that brought you to us (including advertising click identifiers such as Google&apos;s &quot;gclid&quot;), browser type, and IP address.</li>
              <li>Answers you choose to give to questions we ask you in the app, which we save to your account and use to improve Ground Goat.</li>
            </ul>

            <p className="mt-4">We do not collect biometric identifiers or biometric information as defined under the Illinois Biometric Information Privacy Act (740 ILCS 14), including fingerprints, retinal scans, face geometry, or voiceprints.</p>

            <h3 className="font-semibold text-white mt-4 mb-2">Location Information</h3>
            <p>With your permission, we may collect your device's location to surface farmland listings and auction events near you. We collect approximate location (county or region level) rather than continuous precise GPS tracking. Location data is used only to filter and rank content within the Service; it is not sold or shared with third parties for advertising purposes. Location data is retained only for the duration of your session unless you have enabled location-based notifications, in which case we retain your most recently permitted location until you disable that feature or delete your account. You may disable location access at any time through your device settings, which will not affect your ability to use the core features of the Service.</p>
          </section>

          <section>
            <h2 className="font-display text-2xl font-bold text-white mb-4">Cookies, Pixels, and Advertising</h2>
            <p>We use cookies, pixels, and similar technologies on our website to maintain your session, understand how the site is used, and measure our advertising.</p>
            <ul className="list-disc list-inside mt-2 space-y-1">
              <li><strong className="text-white">Our own page-view counter</strong> records which pages are visited. It sets no cookies and is not shared with anyone.</li>
              <li><strong className="text-white">Google Tag Manager and Google Ads tags</strong>, the <strong className="text-white">Meta (Facebook/Instagram) Pixel</strong>, and the <strong className="text-white">TikTok Pixel</strong> run on our website. They let Google, Meta, and TikTok collect information such as the pages you visit, your browser and device, your IP address, cookie and advertising identifiers, and actions you take on the site (for example, creating an account or starting a subscription). We use this to measure which ads work and to show our ads to people who have visited our site. Google, Meta, and TikTok handle this information under their own privacy policies.</li>
            </ul>

            <h3 className="font-semibold text-white mt-4 mb-2">Advertising Conversion Measurement</h3>
            <p>When you create an account, start a free trial, or subscribe, we may tell Google, Meta, and TikTok that this happened, including the date, the subscription amount, and the advertising click identifier you arrived with. To let them match this to an ad you saw or clicked, we may also send your email address and phone number in <strong className="text-white">hashed</strong> form (converted with a one-way SHA-256 function, so the advertising partner never receives them in readable form). Information collected in our mobile app is shared this way only if you allow it when your device asks for permission to track. We never share your payment card details, your precise location, or your notes, saved land, or reports.</p>

            <p className="mt-4">You can limit this at any time: turn on Global Privacy Control in your browser, block cookies in your browser settings, adjust your ad settings with Google (adssettings.google.com), Meta, and TikTok, or use the choices described under <a href="#your-privacy-choices" className="text-gg-pink hover:underline">Your Privacy Choices</a>. Disabling cookies may affect website functionality.</p>
          </section>

          <section>
            <h2 className="font-display text-2xl font-bold text-white mb-4">How We Use Your Information</h2>
            <p>We use the information we collect to:</p>
            <ul className="list-disc list-inside mt-2 space-y-1">
              <li>Provide and maintain our services</li>
              <li>Process your subscription and payments</li>
              <li>Send you notifications about auctions in your areas</li>
              <li>Improve and personalize your experience, including the listings, auctions and features we show you</li>
              <li>Understand trends in what our users are interested in, such as land types, counties, soil ratings and price ranges</li>
              <li>If we show advertising or sponsored content inside Ground Goat, choose which of it to show you, for example offers from lenders, auction companies or other farm businesses that match the areas and kinds of land you look at. We choose these ads ourselves from our own records; the advertiser does not receive your information</li>
              <li>Respond to your inquiries and support requests</li>
              <li>Send important updates about the service</li>
              <li>Measure and improve the effectiveness of our advertising</li>
            </ul>
            <p className="mt-4">Goat Search uses artificial intelligence. When you ask it a question, we send the question to an AI service provider to produce your answer, along with the map filters you have on and the home state and county saved in your profile. We keep your questions and our answers, and we may use them, including with AI tools, to check and improve Ground Goat&apos;s search features. We do not sell the text of your searches, and Ground Goat does not train its own AI models on your personal information, searches or activity. Ground Goat data, listings, maps, soil data, and sale information are subject to the automated-collection and AI-training prohibitions in our Terms of Service.</p>
          </section>

          <section>
            <h2 className="font-display text-2xl font-bold text-white mb-4">Trends and Grouped Information</h2>
            <p>We combine activity from many users into grouped totals, for example &quot;42 users opened farms rated 130-139 in Fulton County, Illinois this quarter.&quot; We may use grouped information for any business purpose, including sharing or selling it to outside companies such as lenders, auction companies, agricultural businesses and researchers. Grouped information we share never includes your name, email address, phone number, account number, or any one person&apos;s activity, and we never share a group of fewer than five people. We keep grouped information in a form that cannot reasonably be linked to you, we will not try to re-identify it, and we require anyone who receives it not to try to re-identify it.</p>
          </section>

          <section>
            <h2 className="font-display text-2xl font-bold text-white mb-4">Information Sharing</h2>
            <p>We do not sell your personal information for money. We may share your information with:</p>
            <ul className="list-disc list-inside mt-2 space-y-1">
              <li>Service providers who assist in our operations</li>
              <li>Payment processors for subscription billing</li>
              <li>Advertising partners (Google, Meta, and TikTok) for advertising measurement, as described under Cookies, Pixels, and Advertising</li>
              <li>Law enforcement when required by law</li>
              <li>Outside companies, but only grouped information as described under Trends and Grouped Information</li>
            </ul>
            <p className="mt-4">We do not give advertisers or sponsors your name, contact details or your individual activity. If you choose to contact an advertiser yourself (for example by tapping a button to ask a lender for a quote), we will tell you what we will send them before anything is sent.</p>
            <p className="mt-4">Our payment processor is Stripe, Inc., which collects billing information (credit card number, billing address) directly from you under Stripe's own privacy policy, available at stripe.com/privacy. We do not store your full payment card details on our servers. For users who subscribe through Apple's App Store, Apple processes your payment directly under Apple's privacy policy. We receive from Apple only confirmation of your subscription status.</p>
          </section>

          <section>
            <h2 className="font-display text-2xl font-bold text-white mb-4">Data Security</h2>
            <p>We implement appropriate technical and organizational measures to protect your personal information against unauthorized access, alteration, disclosure, or destruction. However, no method of transmission over the Internet is 100% secure.</p>
            <p className="mt-4"><strong className="text-white">Breach Notification.</strong> In the event of a data breach affecting your personal information, Ground Goat will notify affected users and relevant authorities as required by applicable law, including the Illinois Personal Information Protection Act (815 ILCS 530). We will provide notice within a reasonable time after discovering the breach and will include information about what data was affected and what steps you can take to protect yourself. Notifications will be sent to the email address associated with your account.</p>
          </section>

          <section>
            <h2 className="font-display text-2xl font-bold text-white mb-4">Data Retention</h2>
            <p>We keep your account information and your activity records for as long as your account is open and as needed to provide the service, keep business records, and produce trends. When you delete your account, we delete your activity records with it, except hourly counts of the features you used, which are removed after about 60 days, and your Goat Search questions and answers, which we keep unless you ask us to delete them. We also keep a scrambled, non-readable fingerprint of the email address of a deleted account so that a free trial cannot be claimed more than once; it cannot be turned back into your email address. Grouped information that no longer identifies anyone may be kept after that.</p>
          </section>

          <section>
            <h2 className="font-display text-2xl font-bold text-white mb-4">Your Rights</h2>
            <p>You have the right to:</p>
            <ul className="list-disc list-inside mt-2 space-y-1">
              <li>Access your personal information</li>
              <li>Correct inaccurate information</li>
              <li>Request deletion of your information</li>
              <li>Opt out of marketing communications</li>
              <li>Export your data in a portable format</li>
              <li>Opt out of the sharing of your information for advertising</li>
              <li>Opt out of the use of your activity for trends and for choosing the ads you see</li>
            </ul>
            <p className="mt-4"><strong className="text-white">California Residents (CCPA/CPRA).</strong> We do not sell personal information for money and we do not sell or share your individual activity. We do share limited personal information with advertising partners (Google, Meta, and TikTok) for advertising measurement and to show our ads, which California law may treat as &quot;sharing&quot; for cross-context behavioral advertising. The categories involved are identifiers (cookie and advertising identifiers, IP address, and hashed email address and phone number), internet activity on our website, and commercial information (whether you created an account, started a trial, or subscribed, and the amount). We also collect internet or other electronic network activity inside Ground Goat (what you open, search, filter, save and report on) and inferences drawn from it (for example the kinds and places of land you appear interested in), which we use for the purposes listed above and share with outside companies only as de-identified grouped information. California residents have the right to: (1) know what personal information we collect and how it is used and shared; (2) request deletion of personal information; (3) correct inaccurate personal information; (4) opt out of the sale or sharing of personal information, including for cross-context behavioral advertising; (5) limit the use of sensitive personal information (we do not collect any for these purposes); and (6) not be discriminated against for exercising these rights. We do not knowingly sell or share the personal information of anyone under 16. To exercise these rights, contact us at info@groundgoat.com. We will respond within 45 days as required by law.</p>
            <p className="mt-4"><strong className="text-white">Residents of Other States.</strong> Residents of states with their own privacy laws (including Colorado, Connecticut, Delaware, Indiana, Iowa, Kentucky, Minnesota, Montana, Nebraska, New Hampshire, New Jersey, Oregon, Tennessee, Texas, Utah and Virginia) may have the right to confirm whether we process their personal data, to access, correct, delete, or obtain a copy of it, and to opt out of targeted advertising, the sale of personal data, and profiling that produces legal or similarly significant effects (we do not do such profiling). To use these rights, email info@groundgoat.com. If we decline your request, you may appeal by replying to our answer with the subject &quot;Appeal&quot;; we will answer the appeal within the time your state&apos;s law requires, and if you are not satisfied you may contact your state Attorney General.</p>
          </section>

          <section id="your-privacy-choices" className="scroll-mt-28">
            <h2 className="font-display text-2xl font-bold text-white mb-4">Your Privacy Choices</h2>
            <p>You can opt out of the sharing of your information with our advertising partners in either of these ways:</p>
            <ul className="list-disc list-inside mt-2 space-y-1">
              <li><strong className="text-white">Global Privacy Control.</strong> If your browser sends the Global Privacy Control signal, our website does not load Google, Meta, or TikTok advertising tags in that browser, and an account you create from it is opted out of advertising conversion sharing.</li>
              <li><strong className="text-white">Ask us.</strong> Email <a href="mailto:info@groundgoat.com?subject=Do%20Not%20Share" className="text-gg-pink hover:underline">info@groundgoat.com</a> with the subject &quot;Do Not Share&quot; from the email address on your account. We will stop including your account in information sent to advertising partners.</li>
            </ul>
            <p className="mt-4">Opting out does not affect your subscription or your use of Ground Goat. You may still see Ground Goat ads, but they will not be based on information we share about you.</p>
            <p className="mt-4"><strong className="text-white">Activity trends and ads inside Ground Goat.</strong> You can ask us to stop using your activity for trends and for choosing the ads you see. Email <a href="mailto:info@groundgoat.com?subject=Do%20Not%20Use%20My%20Activity" className="text-gg-pink hover:underline">info@groundgoat.com</a> with the subject &quot;Do Not Use My Activity&quot; from the email address on your account. After we turn this on for you, we stop recording your activity for these purposes and leave your past activity, including your Goat Search questions, out of every trend. Opting out does not erase your past activity, and we still keep your Goat Search questions and basic counts of the features you use to run and improve the Service. Any ads you see inside Ground Goat will not be chosen from your activity. You can ask us to turn this back on at any time. Opting out does not affect your subscription or what you can use.</p>
          </section>

          <section>
            <h2 className="font-display text-2xl font-bold text-white mb-4">Third-Party Services</h2>
            <p>Our App may contain links to third-party websites or services. We are not responsible for the privacy practices of these third parties. We encourage you to review their privacy policies before providing any personal information.</p>
          </section>

          <section>
            <h2 className="font-display text-2xl font-bold text-white mb-4">Children's Privacy</h2>
            <p>Our service is not intended for users under the age of 18. We do not knowingly collect personal information from children. If you believe we have collected information from a child, please contact us immediately.</p>
          </section>

          <section>
            <h2 className="font-display text-2xl font-bold text-white mb-4">Changes to This Policy</h2>
            <p>We may update this Privacy Policy from time to time. We will notify you of any changes by posting the new Privacy Policy on this page and updating the "Last Updated" date.</p>
          </section>

          <section>
            <h2 className="font-display text-2xl font-bold text-white mb-4">Data Accuracy and Financial Decisions</h2>
            <p>Information available through Ground Goat — including acreage, soil ratings, estimated values, and sale data — is compiled from third-party and public sources and may be incomplete or inaccurate. It is provided for informational purposes only and must not be used as the sole basis for any financial, investment, or real estate decision. See our Terms of Service for full accuracy disclaimers.</p>
          </section>

          <section>
            <p>This Privacy Policy is governed by and construed in accordance with the laws of the State of Illinois. Any dispute arising from this Privacy Policy is subject to the exclusive jurisdiction of the state and federal courts located in Illinois.</p>
          </section>

          <section>
            <h2 className="font-display text-2xl font-bold text-white mb-4">Contact Us</h2>
            <p>If you have any questions about this Privacy Policy, please contact us at: <a href="mailto:info@groundgoat.com" className="text-gg-pink hover:underline">info@groundgoat.com</a></p>
            <div className="mt-4">
              <p className="font-semibold text-white">Ground Goat</p>
              <p>Carthage, Illinois</p>
            </div>
          </section>
        </div>

        <div className="mt-12 pt-8 border-t border-gg-gray-800">
          <Link href="/" className="text-gg-pink hover:underline">← Back to Home</Link>
        </div>
      </div>
    </div>
  )
}
