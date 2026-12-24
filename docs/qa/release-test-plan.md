# VRM Monitor — Release test plan

Run this plan before every release to production. Record each run in `docs/qa/runs/` (copy
`run-template.md`). A release ships only when the exit criteria at the end are met.

**The bar.** A first-time visitor understands what the product does in 10 seconds. A customer goes
from sign-up to a live dashboard without help. Every number matches VRM. Nothing breaks, leaks or
looks unfinished — in English and Spanish, on a phone and on a computer — for technical and
non-technical users alike.

---

## 1. When to run what

| Release type | Run |
|---|---|
| **Full** — first launch, payments or billing changes, sign-up/login changes, anything touching who can see what | Every section |
| **Standard** — new features, page changes, alert rule changes | §4 smoke, the sections the change touches, §12 security, §10 payments smoke (P-01, P-10, P-20) |
| **Hotfix** — one small fix | §4 smoke + the fix itself + one check that the area around it still works |

## 2. Setup

**Roles to test as:** visitor (logged out) · customer with sites · brand-new customer with no sites ·
owner account · installer account · beta customer · admin.

**Environments**
- **Production** — read-only checks only: pages, data, layout, links.
- **Local** (web on `localhost:3000` + API run locally, ONVO test keys) — anything that writes or pays:
  sign-up, billing, CSV import, settings changes.
- Local shares the production database: name every test account `qa+<scenario>@<your-domain>` and
  delete them at the end of the run (list them in the run sheet before deleting).
- ONVO must be in **test mode** for local runs (`ONVO_MODE=test`, keys starting `onvo_test_`).
  Never enter test cards against live keys, and never real cards anywhere.

**Devices:** desktop (1280 px and 1440 px), tablet (768 px), phone (375 px). Chrome + Safari.
**Languages:** every page in EN and ES.

**Data check sites:** Kame House, El Encino Casita, and one Fernando Fonseca site (change if a site
is offline).

## 3. Severity and exit criteria

| Rating | Meaning |
|---|---|
| 🔴 **Blocker** | Wrong data, money or access wrong, a security or privacy leak, a step a customer cannot get past |
| 🟠 **Major** | Confusing, broken on mobile or in Spanish, an error with no way out |
| 🟡 **Minor** | Works but rough |
| 🔵 **Polish** | Would make it feel first-class |
| 🟢 **Works well** | Keep as is — recorded so it is not broken later |

**Ship only when:** no open Blockers · no open Majors · every Payments (§10) and Security (§12) case
passes · the smoke test passes on production after the deploy.

---

## 4. Smoke test (every release, ~10 min, on production after deploy)

| ID | Check | Expected |
|---|---|---|
| S-01 | Landing EN and ES load | No errors, platform totals show numbers |
| S-02 | Log in as a customer | Dashboard opens, badge shows LIVE |
| S-03 | Open one site | Charts and today's numbers load |
| S-04 | Alerts page | Opens; log and settings tabs work |
| S-05 | Billing page | Shows the current plan and status |
| S-06 | Log in as admin | Fleet page loads; System status shows all green |
| S-07 | Log out | Back to the landing page; `/app` and `/admin` now ask for login |

## 5. Every page, every way

For **every page** (marketing, auth, app, admin) × EN/ES × phone/desktop:

| ID | Check |
|---|---|
| G-01 | Loads with no error, no console errors, no failed requests |
| G-02 | No untranslated text (English on a Spanish page or the reverse), no raw keys like `admin_nav_…` |
| G-03 | Nothing wider than the screen; nothing cut off; buttons reachable on a phone |
| G-04 | Every link and button goes somewhere real (no 404s) |
| G-05 | Loading state while data comes; clear empty state when there is none |
| G-06 | Page title and (public pages) description and share preview are right |
| G-07 | Keyboard: can tab through; focus is visible; images and icons have labels |
| G-08 | Loads in under 3 s on desktop (landing and dashboard under 2.5 s LCP) |

## 6. Visitor journey

| ID | Check | Expected |
|---|---|---|
| V-01 | Landing hero | What it does, for whom, and the next step are clear without scrolling |
| V-02 | What's inside / Under the hood | Says what is caught, never how (no thresholds or methods on public pages) |
| V-03 | Pricing | Prices match §10's table; monthly/yearly toggle; trial and card requirement stated |
| V-04 | Language switch | Same page in the other language; choice is kept |
| V-05 | Sign up | Form validates; email arrives (EN/ES); link activates the account |
| V-06 | Sign up abuse | Same email twice, a bad email, rapid repeats → clear messages, rate limited |
| V-07 | Forgot password | Email arrives; reset works; old password stops working |
| V-08 | Terms and privacy | Reachable from the footer and sign-up, EN and ES |

## 7. Customer journeys

**First run**

| ID | Check |
|---|---|
| C-01 | New account with no sites: a clear first step, no empty charts or errors |
| C-02 | Connect a VRM token: bad token → clear message; good token → sites appear |
| C-03 | First dashboard: numbers, LIVE badge, site cards make sense to a non-technical user |
| C-04 | Alert settings and phone notifications: enable, send a test push, receive it |
| C-05 | First report: generate, download, read it (EN and ES) |

**Daily use**

| ID | Check |
|---|---|
| C-10 | Dashboard: totals, health, LIVE / DELAYED / NO NEW DATA badge |
| C-11 | Site page: today, periods (day/week/month), forecast, equipment, health breakdown |
| C-12 | Alerts: log, insights, notification settings, per-property routing |
| C-13 | Reports: schedule, run, download, history |
| C-14 | Branding: logo upload, preview on a report |
| C-15 | Profile and language |
| C-16 | Feedback widget with screenshot |
| C-17 | Help and Under the hood: answers the obvious questions |
| C-18 | Disconnect VRM: clear warning; data and access behave as described |
| C-19 | Site limit: adding a site past the plan limit is explained, not an error |

## 8. Admin journeys

| ID | Check |
|---|---|
| A-01 | Fleet: totals, site table, LIVE badge, links to each site |
| A-02 | Fleet site page and Fleet alerts (incl. System health tab) |
| A-03 | Customers: create, edit, deactivate; billing panel shows the real ONVO state |
| A-04 | Sites: edit, link a VRM installation |
| A-05 | Reports and CSV import (preview → commit) |
| A-06 | Beta: invite with a discount, see it in the customer's prices |
| A-07 | Feedback and Usage (activity, analytics) |
| A-08 | System status: every card matches reality |
| A-09 | A customer account cannot open any `/admin` page or admin API |

## 9. Data accuracy (the data check sites)

Compare with VRM for the same site and day:

| ID | Check | Tolerance |
|---|---|---|
| D-01 | Live: solar W, load W, battery W and %, grid W | Same reading time, within 2% |
| D-02 | Yesterday's totals: solar, consumption, grid in/out | Within 2% |
| D-03 | Time zone: the day starts and ends at local midnight; chart hours line up | Exact |
| D-04 | Units and rounding consistent (kW vs W, kWh) | Exact |
| D-05 | Forecast looks plausible next to the weather | Judgment |
| D-06 | Health score: the breakdown explains the number | Judgment |
| D-07 | Alarms shown match VRM's alarm log (cleared in VRM → cleared here) | Exact |

## 10. Payments — must pass 100%

Run on **local** with ONVO test keys. Use one test account per scenario.

**Prices**

| Plan | Monthly | Yearly | Sites | Account types |
|---|---|---|---|---|
| Starter | $29.99 | $299.99 | 10 | installer, owner |
| Growth | $99.99 | $999.99 | 50 | installer |

Beta discount prices (10–90% off) exist for invited beta customers only.

**ONVO test cards** (any future expiry, any valid CVC, any name):

| Card | Number |
|---|---|
| Approved Visa | `4242424242424242` |
| Approved Mastercard | `5555555555554444` |
| Approved Amex | `378282246310005` |
| 3-D Secure challenge | `4000000000003220` |
| Declined | `4000000000000002` |
| Fails verification | `4000000000000127` |
| Processor error | `4000000000000119` |

ONVO has no expired-card number and no way to fast-forward time: renewals and expiries are covered
by P-50s (declining card on renewal) and by the automated billing-state tests (P-90).

| ID | Check | Expected |
|---|---|---|
| **Plans shown** |||
| P-01 | Landing and app prices match the table, EN and ES, monthly and yearly | Exact |
| P-02 | Owner account | Growth not offered |
| P-03 | Beta customer | Sees their discounted price; others do not |
| **Subscribe** |||
| P-10 | Starter monthly, Visa approved | 7-day trial, site limit 10, card saved, status shown |
| P-11 | Starter yearly, Mastercard | Same, yearly price |
| P-12 | Growth monthly, Amex | Trial, site limit 50 |
| P-13 | Growth yearly, Visa | Trial, yearly price |
| P-14 | 3-D Secure card | Challenge appears; completing it subscribes; cancelling it does not |
| P-15 | Declined card | Clear message, no trial, no access granted, can retry |
| P-16 | Verification-fail card | Clear message, no access |
| P-17 | Processor-error card | Clear message, no access, nothing half-created |
| P-18 | Leave before entering a card | No trial granted |
| P-19 | Click Subscribe twice fast | Exactly one subscription |
| P-20 | Past expiry date typed | Form refuses it before sending |
| **Change plan** |||
| P-30 | Starter → Growth | New limit at once; charge/credit as ONVO shows |
| P-31 | Growth → Starter with more than 10 sites | Explained before confirming; what happens to extra sites is clear and safe |
| P-32 | Monthly ↔ yearly | Correct price and next renewal date |
| **Cancel and resume** |||
| P-40 | Cancel | Access until period end; notice shows the end date |
| P-41 | Resume before the end | Back to normal, no double charge |
| P-42 | After the end | Access stops gracefully; data kept; clear way back |
| **Card problems** |||
| P-50 | Replace the card with another approved card | New card shown, no charge |
| P-51 | Replace with the declining card | Refused with a clear message, old card kept |
| P-52 | Renewal fails | Grace period: access kept, banner asks to update the card, email sent |
| P-53 | Update the card during grace | Payment recovers, banner gone |
| P-54 | Grace runs out | Access removed gracefully, data kept |
| **Trial** |||
| P-60 | Trial reminder | Email ~36 h before the trial ends, EN and ES |
| P-61 | Trial ends with a good card | First invoice paid, status Active |
| **Invoices and address** |||
| P-70 | Invoice list | Amounts, currency, dates, download |
| P-71 | Billing address update | Saved and shown |
| **ONVO notifications (webhooks)** |||
| P-80 | Forged or unsigned notification | Rejected |
| P-81 | Same notification twice | Processed once |
| P-82 | A missed notification | The daily billing reconcile corrects the state |
| **Automated** |||
| P-90 | Billing-state tests (trialing, active, past_due, unpaid, canceled, incomplete, unknown) | Right access and messages for each — `pytest tests/` |

**Production end-to-end (Full releases only):** one subscribe → cancel → resume pass on production in
ONVO test mode, card entered by a person, to confirm real webhooks arrive.

## 11. Messages that go out

| ID | Check |
|---|---|
| M-01 | Each alert kind by email and phone, EN and ES; wording a non-technical user understands |
| M-02 | Emails render on Gmail web, Gmail phone, Apple Mail, Outlook |
| M-03 | Unsubscribe links work and are honoured |
| M-04 | Recovery messages ("back to normal") arrive |
| M-05 | Offline sites get no forecasts or outlooks |
| M-06 | PDF reports: correct numbers, branding, both languages, readable on a phone |
| M-07 | Watchdog: a test email arrives (`select vrm.watchdog_test_email();`) |

## 12. Security and privacy — must pass 100%

| ID | Check |
|---|---|
| X-01 | Customer A cannot see customer B's sites, alerts, reports, billing — pages and APIs (`npm run test:scoping`) |
| X-02 | Every `/api/*` and pipeline endpoint refuses a request with no or the wrong login |
| X-03 | Customers cannot reach `/admin` or admin APIs |
| X-04 | Plan, site limit and billing status cannot be changed from the browser |
| X-05 | No secret keys in the browser bundle or page source |
| X-06 | Public pages reveal what is caught, never how (thresholds, methods) |
| X-07 | Login, sign-up and password reset are rate limited |
| X-08 | Uploads (CSV, logo, screenshot) accept only the expected types and sizes |
| X-09 | Security headers present (HTTPS only, no framing by other sites) |
| X-10 | Supabase security advisors: no open warnings on our tables |

## 13. When things go wrong

| ID | Check |
|---|---|
| F-01 | API server down or asleep: pages say so plainly; nothing looks broken |
| F-02 | VRM down or a token revoked: clear message and what to do |
| F-03 | A site offline: badge, site card and alerts agree |
| F-04 | No data yet (new site): empty states, not errors or zeros that look real |
| F-05 | Slow network (phone, 3G): still usable |

## 14. "Would a non-technical user get it?" review

| ID | Check |
|---|---|
| U-01 | Plain words; any technical term is explained where it appears |
| U-02 | The same thing has the same name, colour and icon everywhere |
| U-03 | Every action confirms what it did; every error says what to do next |
| U-04 | Spanish is natural and consistent (one form of address throughout) |
| U-05 | The first screen after login answers "is everything OK?" at a glance |

## 15. Launch-only checklist (first production launch)

- [ ] Live ONVO products and prices created, added to `vrm.plans` with `mode = live`, `ONVO_MODE=live` on the API
- [ ] Paid hosting: Render (no sleeping), Supabase Pro (backups), Vercel Pro (commercial use)
- [ ] Open-Meteo commercial key set
- [ ] Watchdog green, alert emails going to the right inbox
- [ ] Keep-alive cron job removed once Render no longer sleeps
- [ ] All `qa+…` test accounts deleted
