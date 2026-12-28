import Link from 'next/link'
import { PRICING, formatPrice } from '@/config/pricing'
import { getPlanSwitch } from '@/lib/planSwitchServer'
import { money } from '@/lib/planSwitch'
import { LEGAL_LAST_UPDATED } from '@/lib/legalDate'

// Follows the server's plan switches (CONTRACT §1, W2). Rendered on every
// request (not ISR: a regenerated page only refreshed AFTER a visit, so the
// first visitor after a flip saw old copy for minutes). The switch itself is
// read at most once a minute (lib/planSwitchServer), so copy is never more
// than 60 s behind a flip.
export const dynamic = 'force-dynamic'

export default async function TermsPage() {
  const sw = await getPlanSwitch()
  const firm = sw.firm
  // The server's prices (the phone app's Terms reads the same ones), else the site's list.
  const b = sw.planPrices?.basic_state ?? { monthly: PRICING.basic_state.monthly.first, annual: PRICING.basic_state.annual.first }
  const p = sw.planPrices?.premium_state ?? { monthly: PRICING.premium_state.monthly.first, annual: PRICING.premium_state.annual.first }
  return (
    <div className="min-h-screen bg-gg-black pt-24 pb-12">
      <div className="max-w-4xl mx-auto px-6">
        <div className="mb-12">
          <h1 className="font-display text-4xl md:text-5xl font-bold text-white mb-4">Terms of Service</h1>
          <p className="text-gg-gray-400">Last Updated: {LEGAL_LAST_UPDATED}</p>
        </div>

        <div className="space-y-8 text-gg-gray-300">
          <section>
            <h2 className="font-display text-2xl font-bold text-white mb-4">1. Acceptance of Terms</h2>
            <p>By creating an account, accessing, or otherwise using Ground Goat — including the website at groundgoat.com, our mobile application, and any related APIs, exports, embeds, downloads, or printed reports (together, the &quot;Service&quot;) — you agree to be bound by these Terms of Service. If you do not agree, do not use the Service.</p>
          </section>

          <section>
            <h2 className="font-display text-2xl font-bold text-white mb-4">2. Description of Service</h2>
            <p>Ground Goat aggregates, normalizes, and enriches information about farmland sales — auction listings, private treaty offerings, sale results, comparable transactions, parcel boundaries, soil and topography data, and related insights. The data presented through the Service is compiled and enriched at significant cost from public records, partner feeds, our own data-collection systems, and proprietary processing.</p>
          </section>

          <section>
            <h2 className="font-display text-2xl font-bold text-white mb-4">3. License Grant</h2>
            <p>Subject to your compliance with these Terms and timely payment of any applicable fees, Ground Goat grants you a personal, non-exclusive, non-transferable, non-sublicensable, revocable license to access and use the Service for your own internal evaluation of farmland transactions and investment decisions. No other rights or licenses are granted, expressly or by implication.</p>
          </section>

          <section>
            <h2 className="font-display text-2xl font-bold text-white mb-4">4. Account Use Is Personal</h2>
            <p>Each Ground Goat account is intended for use by a single individual. You may not share your login credentials, access tokens, biometric or session data with any other person. If your subscription is purchased by an employer or organization, the named user remains the only person permitted to use the credentials. Allowing a person who has not paid for their own Ground Goat access to view, search, or otherwise interact with the Service through your account — including by screen-share, screen-recording, remote-desktop session, or any indirect means — is a material breach of these Terms.</p>
            <p className="mt-4">You are responsible for maintaining the confidentiality of your password and for all activity that occurs under your account. You must notify us immediately at <a href="mailto:info@groundgoat.com" className="text-gg-pink hover:underline">info@groundgoat.com</a> if you believe your account has been compromised or accessed without your authorization. Ground Goat is not liable for any loss or damage arising from unauthorized access to your account resulting from your failure to keep your credentials secure.</p>
          </section>

          <section>
            <h2 className="font-display text-2xl font-bold text-white mb-4">5. Prohibited Uses of Ground Goat Data</h2>
            <p>You will not, and will not permit or assist any third party to:</p>
            <ul className="list-disc pl-6 mt-4 space-y-3">
              <li><strong className="text-white">Scrape, crawl, or harvest data from the Service</strong> through any automated means. This includes bots, headless browsers, scripts, scraping frameworks, autonomous AI agents, training pipelines, or any tool designed to retrieve content faster or more comprehensively than a human user reasonably would. Scripted use of the human interface to bypass this restriction is treated as scraping.</li>
              <li><strong className="text-white">Use the Service or data obtained from it to train, fine-tune, evaluate, retrieve-augment, embed, or otherwise improve any artificial-intelligence, machine-learning, or generative model</strong>, whether for your own use or for the benefit of any third party.</li>
              <li><strong className="text-white">Republish, redistribute, syndicate, sell, license, sublicense, or otherwise make available our data</strong> — in whole or in any meaningful part — in printed, digital, embedded, or feed form, or in any way that lets a person who has not paid for their own Ground Goat subscription view, search, or analyze the data.</li>
              <li><strong className="text-white">Use the Service on behalf of, or to deliver insights to, a client, employer, prospect, customer, lender, broker, or other third party</strong>, or as part of a paid consulting, brokerage, or expert-witness engagement, unless every individual who will receive Ground Goat-derived information independently maintains their own paid Ground Goat subscription that covers such use.</li>
              <li><strong className="text-white">Build, market, or operate any product or service that competes with Ground Goat</strong> using data, structure, methodology, or insights derived from the Service.</li>
              <li><strong className="text-white">Reverse engineer, decompile, disassemble, or attempt to derive</strong> the source code, model weights, data schemas, or underlying algorithms of the Service, or attempt to circumvent any technical, contractual, or rate-limiting control.</li>
              <li><strong className="text-white">Bulk-export, cache, archive, or warehouse data from the Service</strong> beyond what is reasonably necessary for your immediate, on-screen review of an active listing or comparable. Storing extracts of our data on your own servers, databases, file shares, or any system intended for later retrieval is prohibited.</li>
              <li><strong className="text-white">Display Ground Goat data on any map, dashboard, embed, report, or other interface visible to people who have not paid for their own access</strong> in a way that lets those viewers see, copy, search, or reconstruct any non-trivial portion of our parcel boundaries, ownership records, sale data, or comparables. Sharing a single screenshot or printout of one specific listing for your own review is permitted; anything broader is not.</li>
            </ul>
          </section>

          <section>
            <h2 className="font-display text-2xl font-bold text-white mb-4">6. Data Ownership</h2>
            <p>All content delivered through the Service — including the underlying data, the database structure, normalization layer, comparables algorithms, polygon data, satellite renderings, soil overlays, NASS-derived metrics, owner-name data, parcel-overlay tiles, and our compilations of public records — is owned by Ground Goat or licensed to Ground Goat by third parties. The selection, arrangement, and enrichment of public-record data is itself protected as a database compilation under applicable law. No rights are transferred to you under these Terms.</p>
          </section>

          <section>
            <h2 className="font-display text-2xl font-bold text-white mb-4">User Submissions</h2>
            <p>If you submit feedback, bug reports, feature requests, listing corrections, or any other content to Ground Goat through any channel, you grant Ground Goat a perpetual, worldwide, royalty-free, irrevocable license to use, reproduce, modify, and incorporate that content into the Service without compensation or attribution. You represent that you have the right to grant this license and that your submission does not infringe any third-party rights.</p>
          </section>

          <section>
            <h2 className="font-display text-2xl font-bold text-white mb-4">7. Your Activity Data</h2>
            <p>When you use Ground Goat we record your activity in the Service (what you open, search, filter, save and report on) as described in our Privacy Policy. You agree that Ground Goat may use this activity to operate and improve the Service, to personalize what you see, to choose which advertising and sponsored content to show you, and to create grouped, de-identified information and trends. Ground Goat owns that grouped information and the trends, reports and insights made from it, and may use, share, license or sell them, provided they do not identify you. Your choices about this use, including how to opt out, are described in our Privacy Policy.</p>
          </section>

          <section>
            <h2 className="font-display text-2xl font-bold text-white mb-4">8. Advertising and Sponsored Content</h2>
            <p>The Service may show advertising and sponsored content from outside companies, such as lenders, auction companies and farm businesses. Sponsored content is labeled. Ground Goat does not endorse, recommend or guarantee any advertiser or its products, rates or services, is not a party to any dealings between you and an advertiser, and is not responsible for them. A lender&apos;s offer is not a loan approval.</p>
          </section>

          <section>
            <h2 className="font-display text-2xl font-bold text-white mb-4">9. Acceptable Use of the Network</h2>
            <p>You will not interfere with or disrupt the Service, attempt to access any account other than your own, probe for vulnerabilities, or send traffic intended to overload our servers. You will not use the Service for any unlawful purpose or in violation of any applicable export, sanction, or trade-control law.</p>
          </section>

          <section>
            <h2 className="font-display text-2xl font-bold text-white mb-4">10. Subscription and Billing</h2>
            <p>Some features require a paid subscription. Basic and Premium subscriptions are billed monthly or annually, as you choose when you subscribe; Management Firm subscriptions are billed {firm.perUser ? 'monthly or annually, as you choose when you subscribe' : 'annually'}. Every new subscriber, including a Management Firm, gets a 30-day free trial, limited to one free trial per person. If you cancel during the free trial, you keep access until the 30 days end and you are never charged; if you have not cancelled, your payment method is charged when the 30 days end. If you come back after using your free trial, you are charged when you subscribe; if you still have free days left, you pay $0 until the date your original free trial ends, as shown before you subscribe. By subscribing, you authorize Ground Goat to charge your payment method when any trial ends (or when you subscribe, if there is no trial) and at the start of each billing period (monthly or annual) thereafter. Subscriptions automatically renew at the then-current rate unless cancelled before the renewal date. You may cancel anytime; if you cancel a paid subscription before its renewal date, you keep access until the end of the period you already paid for and you are not charged again. Refunds are not customary except where required by law.</p>
            <ul className="list-disc list-inside mt-4 space-y-2">
              {sw.nationwide ? (
                <>
                  <li>Basic subscriptions at ${formatPrice(b.monthly)}/month or ${formatPrice(b.annual)}/year, covering every U.S. state</li>
                  <li>Premium subscriptions at ${formatPrice(p.monthly)}/month or ${formatPrice(p.annual)}/year, covering every U.S. state</li>
                </>
              ) : (
                <>
                  <li>Basic subscriptions at $4.99/month or $59.99/year for the first state, plus $2.50/month or $30/year for each additional state (up to 5 states)</li>
                  <li>Premium subscriptions at $39.99/month or $399.99/year for the first state, plus $20/month or $200/year for each additional state (up to 5 states)</li>
                </>
              )}
              {firm.perUser ? (
                <li>Management Firm subscriptions at {money(firm.monthly.first)}/month or {money(firm.annual.first)}/year per user (billed for at least {firm.minUsers} users) for the first {firm.firstUsers} users, plus {money(firm.monthly.additional)}/month or {money(firm.annual.additional)}/year for each additional user, with no limit on users. A user added during a billing period is charged a prorated amount at once; a user removed comes off the bill at the next renewal, with no refund for the current period</li>
              ) : (
                <li>Management Firm subscriptions at $2,400/year for up to 3 users, plus $9.99/month per additional user (billed annually) for users 4–10</li>
              )}
              <li>All plans include a 30-day free trial for first-time subscribers</li>
            </ul>
            <p className="mt-4">To cancel a subscription purchased through the Ground Goat website or Stripe billing portal, log in to your account at groundgoat.com and navigate to Settings &gt; Subscription, or contact us at info@groundgoat.com. Subscriptions purchased through the Apple App Store are managed by Apple; to cancel, visit your Apple ID subscription settings. Ground Goat has no ability to issue refunds for App Store purchases — those are governed by Apple's refund policy.</p>
          </section>

          <section>
            <h2 className="font-display text-2xl font-bold text-white mb-4">11. Information Accuracy</h2>
            <p>Ground Goat compiles data from many sources — including public records, partner feeds, and proprietary processing — and applies significant normalization and enrichment. Despite our best efforts, data appearing in the Service, including but not limited to: acreage figures, soil productivity ratings (CSR, PI, or similar scores), estimated land values, sale prices, comparable transactions, and parcel boundaries, may contain errors, omissions, lag, or interpretive judgments that differ materially from ground truth. THIS DATA IS PROVIDED FOR INFORMATIONAL PURPOSES ONLY AND DOES NOT CONSTITUTE FINANCIAL, INVESTMENT, APPRAISAL, OR LEGAL ADVICE. YOU MUST NOT RELY ON GROUND GOAT DATA AS THE SOLE OR PRIMARY BASIS FOR ANY FINANCIAL DECISION, REAL ESTATE TRANSACTION, LENDING DECISION, APPRAISAL, OR INVESTMENT COMMITMENT. Ground Goat makes no warranty of accuracy, completeness, timeliness, fitness for a particular purpose, or fitness for any specific transaction. You assume all risk for decisions made in reliance on information provided through the Service. Always obtain a professional appraisal, conduct independent due diligence, and consult qualified legal, financial, and agricultural advisors before committing to any transaction.</p>
            <p className="mt-4">Ground Goat's data includes information compiled from government databases (including USDA NASS, county recorder offices, FIPS-coded public land records, and FSA data), third-party auction firms, and other sources outside Ground Goat's control. Ground Goat does not audit, certify, or independently verify the accuracy of data received from these sources. Errors in government records, recording lags, boundary discrepancies, and typographic or digitization errors in source data may be reflected in the Service without correction. Ground Goat is not responsible for errors originating in third-party or government data.</p>
          </section>

          <section>
            <h2 className="font-display text-2xl font-bold text-white mb-4">12. Images and Property Content</h2>
            <p>Property images displayed on the Service may not always be representative of the actual parcel. Where no image is available from the original source, a stock or rendered placeholder may be used. Always refer to the original listing source for definitive property images and details before relying on any image for a decision.</p>
          </section>

          <section>
            <h2 className="font-display text-2xl font-bold text-white mb-4">13. Termination and Consequences of Breach</h2>
            <p>Ground Goat may suspend or terminate your account immediately, without prior notice, refund, or liability, if we determine in our sole discretion that you have violated these Terms — particularly Sections 4 and 5. Upon any termination for breach related to data use, you must:</p>
            <ul className="list-disc pl-6 mt-4 space-y-2">
              <li>immediately stop accessing the Service;</li>
              <li>delete all data, exports, screenshots, derivative datasets, and any models trained or fine-tuned on Ground Goat data that remain in your possession or under your control; and</li>
              <li>certify the deletion to us in writing on request.</li>
            </ul>
            <p className="mt-4">In addition to termination, Ground Goat reserves all legal and equitable remedies, including monetary damages, injunctive relief, and recovery of reasonable attorneys&apos; fees. The parties acknowledge that misuse of Ground Goat data causes irreparable harm and that injunctive relief is an appropriate remedy.</p>
          </section>

          <section>
            <h2 className="font-display text-2xl font-bold text-white mb-4">14. Limitation of Liability</h2>
            <p>To the maximum extent permitted by law, Ground Goat, its officers, directors, employees, contractors, and affiliates will not be liable for any indirect, incidental, special, consequential, exemplary, or punitive damages, or for any loss of profits, revenue, data, or business opportunity, arising out of or related to your use of the Service. Ground Goat&apos;s total cumulative liability for direct claims arising from these Terms or the Service will not exceed the fees you actually paid Ground Goat in the twelve months preceding the claim.</p>
          </section>

          <section>
            <h2 className="font-display text-2xl font-bold text-white mb-4">15. Indemnification</h2>
            <p>You agree to indemnify, defend, and hold harmless Ground Goat and its officers, directors, employees, contractors, and affiliates from any claim, loss, liability, damage, or expense (including reasonable attorneys&apos; fees) arising out of or related to (a) your use or misuse of the Service, (b) your violation of these Terms, (c) your violation of any law or third-party right, or (d) any data, content, or material you supply to the Service.</p>
          </section>

          <section>
            <h2 className="font-display text-2xl font-bold text-white mb-4">16. Modifications</h2>
            <p>We may update these Terms from time to time. The &quot;Last Updated&quot; date at the top of this page reflects the most recent revision. Material changes will be communicated via the Service or by email. Continued use of the Service after a change constitutes your acceptance of the updated Terms.</p>
          </section>

          <section>
            <h2 className="font-display text-2xl font-bold text-white mb-4">17. Governing Law and Dispute Resolution</h2>
            <p>These Terms are governed by the laws of the State of Illinois, without regard to its conflict-of-law principles.</p>
            <p className="mt-4"><strong className="text-white">Binding Arbitration.</strong> Any dispute, claim, or controversy arising out of or relating to these Terms or the Service that cannot be resolved informally shall be resolved by binding individual arbitration administered by the American Arbitration Association (AAA) under its Consumer Arbitration Rules, rather than in court. The arbitration will take place in Illinois or via video conference. Each party will bear its own costs unless the arbitrator rules otherwise.</p>
            <p className="mt-4"><strong className="text-white">Class Action Waiver.</strong> You and Ground Goat agree that each may bring claims against the other only in your or its individual capacity and not as a plaintiff or class member in any purported class, consolidated, or representative proceeding. The arbitrator may not consolidate more than one person&apos;s claims.</p>
            <p className="mt-4"><strong className="text-white">Opt-Out.</strong> You may opt out of binding arbitration by notifying us in writing at <a href="mailto:info@groundgoat.com" className="text-gg-pink hover:underline">info@groundgoat.com</a> within 30 days of first accepting these Terms. Opting out does not affect any other provision of these Terms.</p>
          </section>

          <section>
            <h2 className="font-display text-2xl font-bold text-white mb-4">18. Contact</h2>
            <p>If you have questions about these Terms, contact us at: <a href="mailto:info@groundgoat.com" className="text-gg-pink hover:underline">info@groundgoat.com</a></p>
          </section>
        </div>

        <div className="mt-12 pt-8 border-t border-gg-gray-800">
          <Link href="/" className="text-gg-pink hover:underline">← Back to Home</Link>
        </div>
      </div>
    </div>
  )
}
