/**
 * What each Command Center card shows and how its numbers are worked out —
 * the text behind the blue "i" on every card (owner 11/29).
 *
 * Checked line by line against the backend (cc_overview.py, command_center.py,
 * tv_wall.py, request_metrics.py) on 11/29. If a card's math changes, change
 * its entry here in the same PR.
 *
 * Every card: Chicago time; "today" starts at midnight, "week" on Monday,
 * "month" on the 1st. Our own staff accounts and test accounts are left out
 * unless an entry says otherwise. A firm counts once (its admin), not per seat.
 */

export type CardInfo = { title: string; shows: string; calc: string[]; note?: string }

const COMMON =
  'Small charts: the left edge shows the top of the scale and 0; under the chart, where time runs from and to, and what each point is. All times are Chicago time. Ground Goat staff accounts and test accounts are left out unless this says otherwise. A firm counts once, not once per seat.'

export const CARD_INFO = {
  paying: {
    title: 'Paying subscribers',
    shows: 'How many people are paying for Ground Goat right now. People still on their free trial are not in this number.',
    calc: [
      'Counts people, not plans. Someone with two plans counts once.',
      'A plan counts once its free trial is over and it is active (a card that just failed and is being retried still counts).',
      'Arrow: paying now minus paying exactly 7 days ago.',
      '"+N today": paying now minus paying at midnight.',
      '"N on trial": people on a free trial right now.',
      'Line: paying people at the end of each of the last 30 days.',
    ],
    note: COMMON,
  },
  onNow: {
    title: 'On now',
    shows: 'Everyone who has the Ground Goat app or website open right now — customers, us, and people who are not signed in.',
    calc: [
      'Open = the app or website checked in within the last minute. Both check in every 15 seconds while on screen, so someone who closes Ground Goat drops off within a minute.',
      'The number refreshes every second, and counts everyone on every server.',
      'Sub-line splits it: customers · us (staff and test accounts — counted here on purpose) · signed-out visitors.',
      'Arrow: now compared with the busiest reading at this same time of day one week ago.',
      'Line: signed-in people using it in each of the last 24 hours (signed-out visitors are not in the line).',
    ],
  },
  newUsers: {
    title: 'New users',
    shows: 'Accounts created today, whether or not they picked a plan.',
    calc: [
      'Arrow: today so far compared with the usual for this weekday — the average of the same weekday, up to the same time, over the last 4 weeks.',
      '"Wk" = since Monday, "Mo" = since the 1st.',
      'Bars: sign-ups per day for 30 days (the last bar can trail the big number by up to 5 minutes).',
    ],
    note: COMMON,
  },
  active: {
    title: 'Active today',
    shows: 'How many different people used Ground Goat today (DAU = daily active users). Having the app or website open counts.',
    calc: [
      'Arrow: % change vs the same weekday last week, up to the same hour.',
      '"7-day" and "30-day": different people active over the last 7 and 30 days, today included.',
      'Bars: active people per day for 30 days.',
    ],
    note: COMMON,
  },
  cancels: {
    title: 'Cancelled / renewal off',
    shows: 'People who cancelled today or turned off auto-renew. Many still have days left on their plan when they do this.',
    calc: [
      'Each person once, on the day of their latest cancel. Switching plans is not a cancel.',
      'Trial cancels are included in today, "Wk" and "Mo".',
      '"% monthly churn": paying people (not trials) who cancelled this month ÷ people paying on the 1st.',
      'Bars: cancels per day for 30 days.',
    ],
    note: COMMON,
  },
  newSubs: {
    title: 'New subscriptions',
    shows: 'People who started a Ground Goat plan today. Starting a free trial counts.',
    calc: [
      'A new subscription is a person starting a plan while nothing of theirs was live: a first plan, or coming back after a plan ended or was cancelled.',
      'Adding a state, switching plans, and a firm adding team seats are not new subscriptions.',
      'Each person once, on the day of their latest start.',
      '"Wk" and "Mo": the same count for this week and this month.',
      'Bars: new subscriptions per day for 30 days.',
    ],
    note: COMMON,
  },
  cancelRatio: {
    title: 'Cancels ÷ new subscriptions',
    shows: 'For each period: people who cancelled or turned off renewal, as a % of people who started a new subscription in the same period. Over 10% means we are not doing well, so that box turns red.',
    calc: [
      '% = cancelled or renewal off ÷ new subscriptions, both counted inside the same period. Under each %: cancels ÷ new.',
      'Cancels are counted exactly as on the Cancelled / renewal off card (trial cancels included, plan switches not). New subscriptions exactly as on the New subscriptions card.',
      'Today from midnight; Week from Monday; Month from the 1st; Quarter from Jan 1, Apr 1, Jul 1 or Oct 1; YTD from Jan 1; Rolling 12 = the last 12 months up to now.',
      'Red: over 10%, or someone cancelled while nobody new subscribed. Green: 10% or less. "—" = nobody new and nobody cancelled.',
      'Buttons: All = every plan; Basic, Premium, and Firm = Management Firm. A person counts under the plan they started (new) or cancelled. County plans are only in All.',
    ],
    note: COMMON,
  },
  trials: {
    title: 'Trials that pay',
    shows: 'Of everyone whose 30-day free trial is over, the share who went on to pay. People still on their trial are not counted.',
    calc: [
      '% = people who paid ÷ people whose trial has ended. Each person counts once, from their first trial.',
      'Paid = charged after the free month: still on an active paid plan, or cancelled after the trial ran out. A card that failed is not a payment.',
      'Cancelled during the trial, or let it lapse = did not pay.',
      'Sub-line: "N of M paid" and how many are on a trial right now.',
      'Arrow: this % compared with the same % 30 days ago, in points.',
      'Line: the % as it stood on each of the last 30 days.',
      'Checked against Stripe invoices and Apple renewals on 11/29: 25 of 32 finished trials paid.',
    ],
    note: COMMON,
  },
  map: {
    title: 'Where we’re growing',
    shows: 'A county map of where people live (their home county), coloured by the view you pick.',
    calc: [
      'New users: sign-ups in the last 7 / 30 / 90 days. Arrow = % vs the 7 / 30 / 90 days before.',
      'Growth vs last period: change per county, this period minus the one before (green up, red down).',
      'On now: the same people as the On now card (refreshed every second). Pink dots are signed-in people, placed by home county. Blue dots are signed-out visitors, placed at the approximate city their internet connection is in — usually right to the city or the next town, but a phone on a cell network can show far from where it is. Visitors outside the U.S. or with no known place, and people with no home county, have no dot; the line under the number says how many, so dots + that line = On now.',
      'All customers, Now: the same people as the Subscribers card, by home county — paying, on a free trial, firm users, free accounts and Ground Goat staff — so the two numbers always match.',
      'All customers, 7 / 30 / 90 d: of those, who became a subscriber in that many days — when their current plan started (the New subscriptions card\'s rule), a firm user when their seat started, a free account when it was given, staff when they signed up. With a plan button, a plan counts its paid people; everyone on a free trial is under Free trial.',
      'Plan buttons narrow the map to one plan. A person’s plan is their newest live plan; a paid plan wins over a trial.',
      'People with no home county are counted as "not on the map".',
      'Click a county: in All customers its boxes are the people behind the map\'s number for that county (Now or the period picked), Ground Goat staff included, so they add up to it.',
      '"New users per week": sign-ups for each of the last 12 weeks (Monday to Sunday). Plan and period buttons do not change it.',
      'Zoom: use the mouse wheel over the map. On a small screen, where the page itself scrolls, click the map first.',
      'Updates every minute.',
    ],
    note: COMMON,
  },
  happening: {
    title: 'Happening now',
    shows: 'Every customer action as it happens, newest first, for the last 3 days.',
    calc: [
      'Sign-ups, new plans (price, trial, Apple or Stripe), cancellations, Goat Searches, reports, new mailing lists, app crashes, failed checkouts.',
      'Cancellations: "cancelled" (Stripe) or "turned off renewal" (Apple — the only way Apple allows), with the plan, states, price, whether it was during the free trial, and the date they keep it until.',
      'Plus opening tracts and parcels, comps, report PDFs, saving ground, notes and owner searches. Requests that failed are not shown.',
      'Signed-out Goat Searches are shown too.',
      'A firm\u2019s team member shows as "added to <firm>\u2019s team · firm seat": the firm\u2019s plan covers them, so no "subscribed" row follows.',
      'A plan change is one row, never a cancellation: UP "upgraded Basic · added MI · now IL + MI" or "upgraded Basic \u2192 Premium", DN for a downgrade (fewer states or a lower plan), CHG for monthly \u2194 yearly. Apple ends the old plan and starts the new one in the same second; those two together are the change. When Apple only rewrites the same plan, nothing is shown.',
      'A plan bought in one checkout is one row. A state added later reads "added MO · +$20/mo · now $99.99/mo for 4" — $20 is the extra-state price, not a plan.',
      'Buttons along the top filter the list: New users, Subscriptions (new plans, upgrades and downgrades, cancellations, failed checkouts), Goat Search, Reports (and mailing lists), Map & land (tracts, parcels, saved ground, notes, owner searches), Errors (crashes, failed checkouts, failed searches and reports).',
      'Updates every 2 seconds. Scroll down to load older rows. Click a row for its detail.',
    ],
    note: COMMON,
  },
  emails: {
    title: 'Emails sent',
    shows: 'Every email that went out automatically to a customer in the last 30 days: when, to whom, and why.',
    calc: [
      'Read from our own record of every email the server sends.',
      'Left out: verification codes, emails that only go to Ground Goat (nightly reports, alerts, contact-form copies), Ground Goat and test accounts, and emails a person turned off (never sent).',
      'Welcome: a subscription started. Sign-up reminders: the 3 emails (day 1, 3 and 5) to people who signed up but never started a plan. Trial and billing: trial ends tomorrow, payment failed. Reports: a report they ordered, emailed to them. Account: password resets, added to a firm, replies to inquiries.',
      'The weekly recap goes to everyone at once, so each week is one row. Click it for everyone it went to and who it failed for.',
      'Failed = our email service refused the send; that person did not get it.',
      'Buttons along the top filter by purpose; the number is how many in 30 days. Click a row for the full detail. Updates every minute.',
    ],
    note: COMMON,
  },
  attention: {
    title: 'Needs attention',
    shows: 'What went wrong in the last 24 hours and how many customers it hit, worst first.',
    calc: [
      'App crashes (test phones and emulators left out).',
      'Goat Searches that failed, found nothing, or took 30 seconds or more.',
      'Reports that failed, waited over 5 minutes, or stopped responding.',
      'Declined cards and failed checkouts.',
      'Same problem = one row. "Customers" = different people it hit.',
      'System alerts (backups, scraper, billing, AWS and others) appear when red or amber, marked "No customer impact".',
      'Red first, then the most customers. 5 rows, then "+N more".',
    ],
    note: COMMON,
  },
  trialsEnding: {
    title: 'Trials ending',
    shows: 'Everyone whose free trial ends in the next 7 days, soonest first: their plan, the day it ends, and whether the first charge can happen. Staff who can open the Command Center see this card; it has no dollar amounts.',
    calc: [
      'Who is listed: everyone with a plan of their own on a free trial that ends from now to 7 days ahead. A firm counts once, at its admin; firm users never.',
      'One row per trial. When someone has two separate trials the card says both numbers, and the statuses add up to the trials.',
      'Will be charged: Stripe has a card (or bank account) that is still good on the trial’s last day, or Apple says it will renew. A bank can still turn a card down on the day.',
      'Cancelled: they cancelled or turned off renewal, so no charge will happen.',
      'Can’t be charged = No card on file (Stripe has nothing to charge) + Card expires first (the card runs out before the trial ends) + Apple can’t charge (Apple is already failing to bill them) + No billing (neither Stripe nor Apple holds the plan).',
      'Invoice: Stripe will email an invoice instead of charging a card (some firms). Nothing to charge: the first charge is $0.',
      'Not checked yet: Stripe or Apple has not told us. Cards are read from Stripe every 5 minutes in the background; a reading over an hour old is not used.',
      'Past their end date: still marked as a trial although the end day has passed; Stripe or Apple has not told us how it ended yet. Listed first, outside the count.',
    ],
    note: COMMON,
  },
  mailings: {
    title: 'Mailings',
    shows: 'How many mailing lists customers have created, and how many addresses are on one on average. Click the card for who made them, how many lists and how many addresses.',
    calc: [
      'Lists created: every list a customer got, whether they paid for it or it was covered by their free 500 addresses. All time.',
      'Average: addresses on all those lists ÷ the number of lists.',
      'Not taken (in the panel): the list was counted and the price shown, but the customer did not take it. Never part of the numbers on the card.',
      'Customers only: lists made by staff and test accounts are left out. No dollar amounts here.',
    ],
    note: COMMON,
  },
  subscribers: {
    title: 'Subscribers',
    shows: 'Everyone who has a plan right now, by who they are, and how many of each are paying or on a free trial. Each person is in exactly one row, so the rows add up to the total.',
    calc: [
      'Basic / Premium / County: people with their own plan. Someone with two plans is in the row of their newest one (a paying one first).',
      'Management firm admin: the person who runs a firm’s plan. Management firm user: someone a firm added to its plan (and has no plan of their own). They are paying or on trial when their firm is.',
      'Free account: an account we gave for free and that has no plan of its own. Never billed, so neither paying nor on trial. A free account that also still has a plan is in that plan’s row; the row says how many ("+2 also on a plan"), so it and the People card’s "free accounts" both read true.',
      'The line under the total: people paying / on trial for a plan of their own. These are exactly the Paying subscribers card’s two numbers (a firm counted once, by its admin). Firm users are added on top, so the Paid plan column’s total is bigger than the Paying subscribers card.',
      'Ground Goat staff: every active admin and sales account. They are in the total, never in paying or on trial.',
      '"N cancelled, still active": people in the total who cancelled but still have time left on their trial or paid plan. They drop off when it runs out. Anyone whose plan has already ended is not counted at all.',
      'Total = customers + staff. Test accounts are in no row.',
    ],
  },
  growth: {
    title: 'Growth',
    shows: 'Paying subscribers and people on a free trial at the end of each of the last 12 months.',
    calc: [
      'Paying = same rule as the Paying subscribers card, at each month’s last moment. This month = right now.',
      'On trial = people on a free trial at that moment.',
    ],
    note: COMMON,
  },
  features: {
    title: 'Features',
    shows: 'How much each part of Ground Goat is being used today, and whether it is working.',
    calc: [
      'People: different customers who used it today. Requests: how many times.',
      'Only things people did on purpose count — background loading is not.',
      'Worked: % of tries we did not fail on. If we turn something down properly, like a shape that cannot be used, that is not a failure. Green 99%+, amber 95%+, red below.',
      'Map It and Comps & reports: a report worked if it was built. It failed if it ended in an error or is still not built after 10 minutes. If saving, drawing, looking up sales or downloading is doing worse than the reports, that lower % shows instead.',
      'Goat Search: a search failed if it crashed or ran out of time. An honest “nothing found” counts as worked.',
      'Speed: average time to answer.',
      'vs wk: people so far today vs the same time last week.',
      'Apple app / Android app: people who used the app today (Apple app covers iPhone and iPad). Worked = % who did not have a crash (test phones left out).',
      'Sign-up + checkout: Worked = % of sign-ups and checkouts that did not fail.',
      'Click a row for its 14-day chart.',
    ],
    note: COMMON,
  },
  ads: {
    title: 'Where sign-ups come from',
    shows: 'Every new account in the last 30 days, by where the person came from — and how many of them are on a trial or paying now. The sign-up rows add up to every new account.',
    calc: [
      'Facebook ads: they clicked one of our Facebook or Instagram/Audience Network ads (links tagged with a campaign).',
      'Facebook posts: they came from Facebook without an ad — a post, a share, a group. Facebook tags every link it opens, so that tag alone no longer counts as an ad.',
      'Google ads = an ad click; Google search = a free Google result. Other sites & links = any other website or a tagged link (email, newsletter).',
      'Visitors: different website visitors who arrived from that source (people who come straight to the app are not website visitors).',
      'Clicked on the phone, signed up in the app: when someone clicks an ad or a Facebook/Instagram/TikTok link and then signs up in the app (or in another browser) from the same internet connection within 7 days, the sign-up counts for that click. Since Dec 7, plus 6 earlier sign-ups found in our server logs.',
      'Not known: no click from the same connection in the 7 days before. Phone carriers often change a phone\'s internet address between apps, so some ad sign-ups in the app still land here. The website records sources since Nov 24; whether a sign-up was app or website is known since Nov 21.',
      'On trial and Paying are what those people are doing now (paying = active or a card being retried).',
      'Ad spend is not connected, so cost per customer is not shown.',
      '"This week" row, since Monday: website visitors (any source) → sign-ups (any source) → of those, who started a trial → of those, who pay today.',
    ],
    note: COMMON,
  },
  campaigns: {
    title: 'Campaigns',
    shows: 'Each marketing campaign on its own row: how many it went to, how many clicked, how many of them signed up, and how many of them subscribed.',
    calc: [
      'Sent: emails the server sent for the campaign, or the number the owner typed in (a video post or a mailer the server cannot count). "counted" or "typed in" under the number says which. Only the owner can change it: type the number and press Enter.',
      'Clicked: different visitors who landed on the website from the campaign\u2019s link (the video short links groundgoat.com/agents and /lenders, or a tagged email link).',
      'Signed up: new accounts that came from the campaign\u2019s link. Subscribed: of those, who started a plan (trial or paying).',
      'The small numbers: clicked \u00f7 sent, signed up \u00f7 clicked, subscribed \u00f7 clicked. A dash means a number is missing.',
    ],
    note: COMMON,
  },
  quality: {
    title: 'Quality',
    shows: 'How well Goat Search and reports did their job today.',
    calc: [
      'Goat Search answered %: searches that gave an answer ÷ all searches. Searches stopped for a missing plan are not counted.',
      'Typical results: the middle number of results a search returned.',
      'avg / slowest: average and longest search time.',
      'Reports: comp, tract and parcel reports made today. Build avg = average time to build. 95% and longest = queued reports only.',
      'Failed = reports that errored.',
      'Data accuracy: tracts with no boundary or flagged bad, listings with no location, past auctions with no price, impossible acres, duplicate listings. Green = none.',
      'Click any Data accuracy line to see every listing or tract behind its number. The list and the number use the same rule, so they always match.',
      'Each row has a Fix button that opens the right editor in a new tab: boundaries open Missing Boundaries on that tract (Upload traces one from a screenshot); acres, prices, locations and duplicates open the tract or listing edit page. Come back and the list refreshes, so fixed rows drop off.',
    ],
    note: COMMON,
  },
  cohorts: {
    title: 'Do they come back?',
    shows: 'Of the people who signed up in a given week, how many used Ground Goat again in each week after — as a % and as a number of people.',
    calc: [
      'Each row = people who signed up that week (Monday to Sunday); the date is its Monday and the small number after it is how many signed up.',
      'Column 0 = the sign-up week itself, 1 = the week after, and so on.',
      'Each box: % of that group who used it at all that week, and (small) how many people that is. Hover for "N of M".',
      'Used it = any signed-in use of the app or website (having it open counts since Nov 27).',
      'Small groups swing hard: 0% of 3 people is 3 people who did not come back.',
      'Blank = that week has not happened yet. Darker blue = more came back.',
    ],
    note: COMMON,
  },
  systems: {
    title: 'Systems',
    shows: 'Whether the servers and the data pipeline are healthy right now.',
    calc: [
      'Customer requests / min: this clock hour so far.',
      'Customer errors: % of requests this hour that failed. Green under 1%, amber under 5%.',
      'Slowest 5%: how long the slowest 1 in 20 requests take (last 2–3 hours). Green 1 second or less.',
      'Crash-free users: % of app users today with no crash. Green 99.5%+.',
      'Auctions today · 7 d: auctions today, and in the next 7 days.',
      'Overnight auctions to review: what the last scraper run sent to staging. Red if the scraper keeps failing.',
      'Waiting staff review: items in staging. Amber if the oldest is over a day, red over 3 days.',
      'Reports waiting: reports queued or running now. Red if one is stuck.',
    ],
  },
} satisfies Record<string, CardInfo>

export type CardInfoKey = keyof typeof CARD_INFO
