// Landing pages, one per subscription level (owner 11/11). These are the
// pages we advertise and the pages the homepage pricing cards open. Prices
// and feature lists come from pricing.ts so there is one source; this file
// only holds each page's words.
//
// Copy rules (owner): benefits, not tutorials; never "Explore map"; the
// 30-day free period is "30 Days Free", never "trial".
//
// Plan names are constant (CONTRACT I5: Basic, Premium, Management Firm);
// coverage and price words follow the server's switches (CONTRACT §1): each
// plan's `nationwide` / `firmPerUser` fields replace the switch-OFF words when
// that switch is ON. Pages call planLandingContent(), never PLAN_LANDING
// directly for copy. The URLs are /basic and /premium (12/16); the old
// /basic-state and /premium-state redirect there (next.config.js), so ads still work.

import type { PlanKey } from './pricing'

export interface PlanHighlight {
  icon: 'bell' | 'calendar' | 'history' | 'phone' | 'layers' | 'search' | 'report' | 'chart' | 'users' | 'notes' | 'folder' | 'map' | 'wheat'
  title: string
  body: string
  /** Product screenshot for this benefit (public/landing/…). */
  image?: string
  /** 'browser' = desktop screenshot in a window frame, 'phone' = app screenshot. */
  frame?: 'browser' | 'phone' | 'doc'
  alt?: string
  /** The short card at the top of the page (owner 11/16, option 5): tapping it scrolls to this benefit. */
  card: { title: string; body: string }
}

export interface PlanLandingContent {
  plan: PlanKey
  slug: string
  pageTitle: string
  metaDescription: string
  eyebrow: string
  headline: string
  headlineAccent: string
  subhead: string
  highlights: PlanHighlight[]
  /** Top of the page (owner 11/16, option 5): one headline above the benefit cards. */
  topHeadline: string
  /** The line under the cards: what else the plan includes. */
  plusLine: string
  /** App-only plan (Basic): the hero shows the app instead of the website map. */
  appOnly?: boolean
  heroImage?: string
  /** Extra lines for this page's price card, on top of pricing.ts (features coming to the plan). */
  extraFeatures?: string[]
  /** Words that replace the ones above when the server's nationwide switch is ON. */
  nationwide?: SwitchCopy
  /** Words that replace the ones above when firm per-user pricing is ON. */
  firmPerUser?: SwitchCopy
}

type SwitchCopy = Partial<Pick<PlanLandingContent, 'metaDescription' | 'headline' | 'headlineAccent' | 'subhead' | 'topHeadline' | 'plusLine'>> & {
  /** Replaces fields of the highlight at this index. */
  highlights?: Record<number, Partial<PlanHighlight> & { card?: PlanHighlight['card'] }>
}

export const PLAN_LANDING: Record<PlanKey, PlanLandingContent> = {
  basic_state: {
    plan: 'basic_state',
    slug: 'basic',
    pageTitle: 'Basic | Ground Goat',
    metaDescription: 'Every land auction and sale in your state in the Ground Goat app, with Goat Search and alerts the moment new ground is listed. 30 days free.',
    eyebrow: 'Basic',
    headline: 'Every land sale in your state,',
    headlineAccent: 'right in your pocket.',
    subhead: 'Upcoming auctions, sale results and Goat Search for every county in your state, in the Ground Goat app, with alerts when new ground comes up.',
    appOnly: true,
    heroImage: '/landing/basic-app-home.jpg',
    extraFeatures: ['Save parcels and auctions'],
    topHeadline: 'Every land sale in your state, in one app.',
    plusLine: 'Plus alerts the moment new ground is listed and all the land a person owns.',
    highlights: [
      { icon: 'calendar', card: { title: 'Every upcoming auction', body: 'Acres, auction company and a countdown to sale day.' }, title: 'Every upcoming auction', body: 'Every land auction in your state, with the auction company, the acres and a countdown to sale day. Alerts tell you the moment new ground is listed.', image: '/landing/basic-app-home.jpg', frame: 'phone', alt: 'Upcoming land auctions in the Ground Goat app' },
      { icon: 'history', card: { title: 'What land really sold for', body: 'Price per acre the day results post.' }, title: 'What land really sold for', body: 'Sale results with price per acre the day they post, plus years of history, so you know the market before you bid.', image: '/landing/basic-app-results.jpg', frame: 'phone', alt: 'Auction results with price per acre in the Ground Goat app' },
      { icon: 'map', card: { title: 'Every detail in one tap', body: 'Acres, tillable acres, soil rating and the boundary.' }, title: 'Every detail in one tap', body: 'Total acres, tillable acres, soil rating and the boundary on aerial imagery for every auction, plus the date, time and auction company.', image: '/landing/basic-app-detail.jpg', frame: 'phone', alt: 'Auction detail with acres, tillable acres and soil rating' },
      { icon: 'search', card: { title: 'Goat Search', body: 'Ask in plain English, get the answer.' }, title: 'Goat Search', body: 'Ask in plain English, like "How many acres are going to auction in Illinois this month?", and get the answer in seconds.', image: '/landing/basic-app-goat.jpg', frame: 'phone', alt: 'Goat Search answering a question about upcoming Illinois auctions' },
      { icon: 'wheat', card: { title: 'Local grain bids', body: 'Corn and bean bids from nearby elevators.' }, title: 'Current local grain bids', body: 'Corn and soybean bids from the grain elevators near the ground you are watching, right on the map.', image: '/landing/basic-app-grain.jpg', frame: 'phone', alt: 'Corn and soybean bids from local grain elevators on the Ground Goat app map' },
      { icon: 'folder', card: { title: 'Saved ground', body: 'One list, plus sale day on your calendar.' }, title: 'Save the ground you are watching', body: 'Save parcels and auctions with one tap, keep them in one list, and add sale day to your calendar.', image: '/landing/basic-app-saved.jpg', frame: 'phone', alt: 'Saved auctions in the Ground Goat app' },
    ],
    nationwide: {
      metaDescription: 'Every land auction and sale in the entire U.S. in the Ground Goat app, with Goat Search and alerts the moment new ground is listed. 30 days free.',
      headline: 'Every land sale in the U.S.,',
      subhead: 'Upcoming auctions, sale results and Goat Search for every county in every state, in the Ground Goat app, with alerts when new ground comes up.',
      topHeadline: 'Every land sale in the entire U.S., in one app.',
      highlights: {
        0: { body: 'Every land auction in the entire U.S., with the auction company, the acres and a countdown to sale day. Alerts tell you the moment new ground is listed.' },
      },
    },
  },
  premium_state: {
    plan: 'premium_state',
    slug: 'premium',
    pageTitle: 'Premium | Ground Goat',
    metaDescription: 'The full Ground Goat map on the website, Land Reports, comparable sales and Map It for every acre in your state. 30 days free.',
    eyebrow: 'Premium',
    headline: 'Know what the ground is worth',
    headlineAccent: 'before you bid.',
    topHeadline: 'Everything you need to price a farm, in one subscription.',
    plusLine: 'Plus every auction and sale result in your state, alerts, local grain bids and the Ground Goat app.',
    subhead: 'Everything in Basic, plus the full map on the website, Land Reports, comparable sales, Map It and Mailings, so you can price any farm in seconds.',
    highlights: [
      { icon: 'layers', card: { title: 'The full map on the website', body: 'Every parcel on a big screen.' }, title: 'The full map on your computer', body: 'Every parcel and tract on a big-screen map in your browser, with its owner, tillable acres, soil rating and crops, and soil maps and map layers on top.', image: '/landing/premium-soils.jpg', alt: 'Soil map with parcel details: tillable acres, soil rating and crops planted' },
      { icon: 'chart', card: { title: 'Comparable sales', body: 'Averages build as you pick sales.' }, title: 'Comparable sales in seconds', body: 'Pick nearby sales on the map. Totals and averages for price per acre, per tillable acre and per soil rating build as you go.', image: '/landing/premium-comps.jpg', alt: 'Comparable sales report with averages' },
      { icon: 'report', card: { title: 'Land Report', body: 'A PDF you can hand to anyone.' }, title: 'A Land Report you can hand to anyone', body: 'Download or email a professional PDF with maps, soils, sale details and your notes.', image: '/landing/premium-land-report.jpg', frame: 'doc', alt: 'Ground Goat Land Report PDF' },
      { icon: 'folder', card: { title: 'Map It and Projects', body: 'Farm, comps and report, saved together.' }, title: 'Map It and Projects', body: 'Draw or pick ground on the map, then save it as a project with its farms, comparable sales, report and notes with photos and PDFs.', image: '/landing/firm-projects.jpg', alt: 'Saved project with its farms and Land Report' },
    ],
    nationwide: {
      metaDescription: 'The full Ground Goat map on the website, Land Reports, comparable sales and Map It for every acre in the entire U.S. 30 days free.',
      plusLine: 'Plus every auction and sale result in the entire U.S., alerts, local grain bids and the Ground Goat app.',
    },
  },
  firm: {
    plan: 'firm',
    slug: 'management-firm',
    pageTitle: 'Management Firm | Ground Goat',
    metaDescription: 'Ground Goat for your whole team: every state, comparable sales reports, shared projects and notes. 30 days free.',
    eyebrow: 'Management Firm',
    headline: 'One subscription',
    headlineAccent: 'for your whole team.',
    topHeadline: 'Ground Goat for your whole team, in one subscription.',
    plusLine: 'Plus Goat Search, comparable sales reports, local grain bids and the Ground Goat app.',
    subhead: 'Every state and county, comparable sales reports, saved projects and shared notes, built for farm managers, lenders and appraisers.',
    highlights: [
      { icon: 'map', card: { title: 'Every state and county', body: 'Every auction, sale and parcel, everywhere.' }, title: 'Unlimited states and counties', body: 'Your whole team sees every auction, sale and parcel, in every state.', image: '/landing/firm-map.jpg', alt: 'Ground Goat map across the Midwest' },
      { icon: 'folder', card: { title: 'Shared projects', body: 'Farm, comps and report, saved together.' }, title: 'Saved projects, shared', body: 'Save a report as a project: the subject farm, its comparable sales and the report, together on the map and shared with your team.', image: '/landing/firm-projects.jpg', alt: 'Saved project with its farms and Land Report' },
      { icon: 'notes', card: { title: 'Team notes', body: 'Dated notes your whole firm can see.' }, title: 'Notes your whole team can see', body: 'Dated notes on every parcel and tract: field visits, harvest, loan reviews. Visible to your firm and printed on your reports.', image: '/landing/firm-notes.jpg', alt: 'Dated team notes on a parcel' },
      { icon: 'users', card: { title: '3 team members included', body: 'Add up to 10 and manage them yourself.' }, title: '3 team members included', body: 'Add up to 10 people and manage them yourself. Everyone works from the same data.', image: '/landing/firm-team.jpg', alt: 'Team management page' },
    ],
    firmPerUser: {
      highlights: {
        3: {
          card: { title: 'Priced per user', body: 'Add as many people as you need.' },
          title: 'Your whole team, priced per user',
          body: 'Add as many people as you need and manage them yourself. Everyone works from the same data.',
        },
      },
    },
  },
}

export const PLAN_LANDING_PATH: Record<PlanKey, string> = {
  basic_state: `/${PLAN_LANDING.basic_state.slug}`,
  premium_state: `/${PLAN_LANDING.premium_state.slug}`,
  firm: `/${PLAN_LANDING.firm.slug}`,
}

/** This plan's page words for the server's switches (see the note at the top). */
export function planLandingContent(plan: PlanKey, sw: { nationwide: boolean; firmPerUser: boolean }): PlanLandingContent {
  const base = PLAN_LANDING[plan]
  const over = plan === 'firm' ? (sw.firmPerUser ? base.firmPerUser : undefined) : (sw.nationwide ? base.nationwide : undefined)
  if (!over) return base
  const { highlights: hl, ...words } = over
  return {
    ...base,
    ...words,
    highlights: base.highlights.map((h, i) => (hl && hl[i] ? { ...h, ...hl[i], card: hl[i].card || h.card } : h)),
  }
}
