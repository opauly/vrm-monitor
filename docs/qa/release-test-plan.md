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
| **Full** — first launch, payments or billing changes, sign-up/login changes, anything touching who can see what or personal data | Every section |
| **Quarterly** (even with no release) | §17 restore drill (W-01), key-rotation drill (W-10), §15 dependency scan, §16 data inventory review |
| **Standard** — new features, page changes, alert rule changes | §4 smoke, the sections the change touches, §12 security, §10 payments smoke (P-01, P-10, P-20), §15 dependency scan (K-20), §18 speed (R-01–R-04) |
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

**Ship only when:** no open Blockers · no open Majors · every Payments (§10), Security (§12), Attack
(§15) and Privacy (§16) case passes · speed targets (§18) met on the landing page and dashboard · the
smoke test passes on production after the deploy.

**Design rule — assume the worst.** Every page and service is built as if: an attacker is probing it,
one of our keys has leaked, a provider is down, the database must be restored from yesterday's
backup, and the person using it is on a slow phone. A test that only passes on a good day fails.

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

## 15. Attack tests — must pass 100%

Run on local (and read-only probes on production). Never against other people's systems.

| ID | Attack | Expected |
|---|---|---|
| **Accounts** |||
| K-01 | Weak or known-leaked password at sign-up / reset | Refused (Supabase leaked-password protection on) |
| K-02 | Guessing passwords: many failed logins | Slowed / locked out; no hint whether the email exists |
| K-03 | Admin account | Two-step login (MFA) required |
| K-04 | Stolen session: log out, reuse the old cookie | Rejected |
| K-05 | Password change / reset | Other sessions signed out |
| **Seeing what is not yours** |||
| K-10 | Change a site, report, alert, invoice or job ID in the address or an API call to another customer's | Not found (no hint it exists) — pages and every `/api/*` route |
| K-11 | Customer calls admin and pipeline APIs directly | Refused |
| K-12 | Database reached directly with the public (publishable) key | Every schema refuses: `vrm`, `monitoring`, `public`, functions (`/rest/v1/rpc/*`) |
| **Malicious input** |||
| K-15 | Script or HTML in site names, property names, feedback, branding text, CSV cells | Shown as plain text everywhere — app, admin, emails, PDF reports |
| K-16 | Form posted from another website | Refused |
| K-17 | Upload a script, an oversized file, or a file with a fake extension (CSV, logo, screenshot) | Refused with a clear message |
| K-18 | Very long or odd input (emoji, 10 000 characters, other alphabets) | Handled; layout holds |
| **Software and secrets** |||
| K-20 | Known holes in libraries: `npm audit` (web) and `pip-audit` (API) | No high or critical issues open |
| K-21 | Secrets: none in the repo, the browser bundle, page source, error pages or logs | None found |
| K-22 | Error pages | Never show code, stack traces or internal names |
| **Floods and bots** |||
| K-30 | Burst of requests to login, sign-up, password reset, feedback, report generation | Rate limited; the site stays up for everyone else |
| K-31 | Bot sign-ups | Stopped or contained; no cost runaway (emails, AI, VRM calls) |
| K-32 | Forged or replayed payment notification | Rejected / processed once (P-80, P-81) |
| **Database hygiene** |||
| K-40 | Supabase security advisor | No ERROR or WARN items on anything we own |
| K-41 | Every table reachable through the API has row-level security on | Yes; anything public by design is written down here |

## 16. Privacy — must pass 100%

**What we hold, and why** (review on every Full release; update if it changes):

| Data | Why | Where | Who can see it |
|---|---|---|---|
| Name, email, phone, company | Account, alerts | `vrm.customers`, Supabase Auth | The customer, admin |
| Site names, addresses, coordinates | Weather, forecasts | `vrm.sites` | The customer, admin |
| VRM access keys | Reading their systems | Supabase Vault (encrypted) | Server only — never shown again |
| Energy readings and history | The product itself | `vrm.*` | The customer, admin |
| Billing details | Subscription | ONVO (cards never reach us) + mirror tables | The customer, admin |
| Usage analytics | Improving the product | PostHog | Admin |

Energy-use patterns show when a home is empty — treat them as sensitive personal data.

| ID | Check |
|---|---|
| Y-01 | The privacy policy (EN/ES) matches the table above and what really happens |
| Y-02 | Costa Rica Ley 8968 (PRODHAB): consent at sign-up, purpose stated, rights to access, correct and delete honoured |
| Y-03 | A customer can see and export their data |
| Y-04 | Account deletion removes personal data, VRM keys and stored history (or anonymises it), cancels billing, and stops all emails; tested end to end |
| Y-05 | A deactivated customer's data is no longer reachable by them and is kept only as long as the policy says |
| Y-06 | Logs (Vercel, Render, Supabase) contain no passwords, keys, tokens or full card data |
| Y-07 | Outside services get only what they need: PostHog (no emails or addresses), Resend (recipient only), AI summaries (no names, emails or addresses) |
| Y-08 | Emails go only to the account and the recipients it set; unsubscribe honoured |
| Y-09 | Analytics and cookies: only what the policy states; consent where required |
| Y-10 | Admin access to customer data is limited to what support needs |

## 17. Worst case — robustness and recovery

| ID | Scenario | Expected |
|---|---|---|
| **Recovery** |||
| W-01 | **Restore drill:** restore the latest backup to a separate project and open the app against it | Works; data no older than the backup interval; time taken written down |
| W-02 | Someone deletes a customer's data by mistake | Recoverable from backup (point-in-time on Pro) |
| **Leaked keys** |||
| W-10 | **Rotation drill:** replace each key — Supabase service key, ONVO, VRM admin token, Resend, cron-job.org, Anthropic, pipeline key | Written steps; each done in under an hour; nothing breaks after |
| W-11 | A customer's VRM key leaks | That customer's key can be revoked and replaced without touching others |
| **Breach** |||
| W-20 | Incident plan exists: who decides, how to contain, how and when customers and PRODHAB are told | Written, one page, tested once by walking through it |
| **Outages** |||
| W-30 | API server down for an hour | Pages explain; watchdog emails; no data lost (history backfills) |
| W-31 | VRM down or rate limiting | Sweep backs off; no false "site offline" floods to customers |
| W-32 | ONVO down during checkout | Clear message; no charge without access, no access without a card |
| W-33 | Email provider down | Alerts not lost silently; watchdog flags it |
| W-34 | Weather provider down | Forecast hidden or marked old; nothing else breaks |
| W-35 | Same sweep runs twice at once | No duplicate alerts, rows or emails |
| **Load** |||
| W-40 | 100 customers × 10 sites (simulated) | The 15-minute sweep finishes in under 10 minutes; pages stay fast |
| W-41 | A customer with 50 sites | Dashboard usable; under the speed targets |

## 18. Speed targets

Measure on a mid-range phone profile over 4G (Lighthouse / PageSpeed Insights) and on desktop.

| ID | Check | Target |
|---|---|---|
| R-01 | Main content visible (LCP) — landing, login, dashboard, site page | Under 2.5 s on phone |
| R-02 | Response to a tap or click (INP) | Under 200 ms |
| R-03 | Layout shift while loading (CLS) | Under 0.1 |
| R-04 | Lighthouse — landing page | 90+ for performance, accessibility, best practices, SEO |
| R-05 | Server answers (API and server pages) | 95% under 500 ms (no cold starts) |
| R-06 | JavaScript sent to the browser per page | Under 300 KB compressed on the dashboard; landing smaller |
| R-07 | Images | Right size, modern format, lazy below the fold |
| R-08 | Dashboard with 50 sites | Meets R-01–R-03 |
| R-09 | Slow network (3G) | Usable; loading states, no blank screens |

## 19. Launch-only checklist (first production launch)

- [ ] Live ONVO products and prices created, added to `vrm.plans` with `mode = live`, `ONVO_MODE=live` on the API
- [ ] Paid hosting: Render (no sleeping), Supabase Pro (backups), Vercel Pro (commercial use)
- [ ] Open-Meteo commercial key set
- [ ] Watchdog green, alert emails going to the right inbox
- [ ] Keep-alive cron job removed once Render no longer sleeps
- [ ] Production address serves the app (monitor.paulyco.com currently answers with another server)
- [ ] Database backups on (Supabase Pro) and one restore drill done (W-01)
- [ ] Supabase leaked-password protection on; admin two-step login on
- [ ] Older `monitoring` schema locked: row-level security on, public access removed, `get_report_email` closed
- [ ] Supabase security advisor clean for everything we own (K-40)
- [ ] Key-rotation steps and incident plan written (W-10, W-20)
- [ ] Decide whether VRM Monitor gets its own database project, apart from the company's finance and project data
- [ ] All `qa+…` test accounts deleted
