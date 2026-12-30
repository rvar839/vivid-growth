# Vivid Centre Growth

The team dashboard served at growth.vividcentre.com.

- `index.html` – the page: access-code screen, sidebar and all sections
- `app.js` – calculations and charts
- `shim.js` – loads the numbers from the Supabase data endpoints using the access code
- `d3.min.js` – charting library (bundled, no outside requests)
- `CNAME` – tells GitHub Pages which domain to serve

There are no secrets in this repository. Only a one-way hash of the access code is kept, in Supabase
(`app_settings.access_code_hash`), and the server checks the code on every request.

A second, limited code (`app_settings.limited_code_hash`) opens the Mangomint pages only. The data endpoint answers it with
`access: "limited"` and leaves out `bank_check`; `relay-data` and `pay-ledger` turn that code away, so no bank or pay numbers
reach the browser. The page then hides everything marked `data-full` in `index.html`: the Relay Banking and Payment Ledger
pages, the two Mangomint vs Relay cards on the Scorecard, and their entries under Definitions. To change either code, replace
the hash in `app_settings` with the SHA-256 of the new code.
The endpoint returns totals, plus a list of the 50 most recent Mangomint events for the Webhooks page
(event, client name, service or item, provider, amount) and the new client list for the New Clients page.
Client names appear only on those two pages and in the Clients due back list on the Actions page;
emails, phone numbers and other contact details never reach the browser.

The Relay Banking pages (Banking, Spending, Money flow, Transactions) read from a second endpoint, `relay-data`,
which uses the same access code. It returns the open accounts and their balances, every payment into or out of the
bank (merchant, category, amount, account, card nickname and cardholder name), and the transfers between the
clinic's own accounts added up per day. Account and card numbers are never sent, only the last four digits of accounts.
The bank data is copied from Relay into the Supabase tables `relay_accounts`, `relay_cards` and `relay_transactions`;
the pages show when the last copy was made.

The Scorecard's "Weekly revenue: Mangomint vs Relay" card puts each week's Mangomint revenue beside the deposits that reached
Relay in the same Saturday-to-Friday week, using the two endpoints above (nothing new is sent to the browser). It starts with the
first full week of live Mangomint data. Deposits from the owners are left out: edit `BANK_OWNER_MONEY` at the top of `app.js`
if they start arriving from somewhere other than Schwab.

The "Why Mangomint and Relay differ" card under it lists the three biggest reasons behind each finished week's gap. The
split comes from the database function `growth_bank_check()` (sent by the data endpoint as `bank_check`): per week, the tips
and sales tax, the sales not paid by card (date, service, amount and payment type, never the client), and the card sales
whose payout fell in a different week. Card sales are assumed to pay out the next business day, with a 5pm cutoff and weekend
sales going out with Monday's. Mangomint has sent the payment type since Dec 22, 2026; for earlier sales the setting
`app_settings.bank_check.no_card_payout` lists the sale numbers for which no matching Relay payout was found. The same
setting holds the estimated card fee (`fee_pct`) and the cutoff hour. Bank holidays are listed inside the function through 2027.

When `app.js` or `shim.js` changes, bump the `?v=` number on their script tags at the bottom of `index.html`.
That makes browsers fetch the new file with the new page, so the two never get out of step.

To change the goals (150 members, 40% conversion), edit the constants at the top of `app.js`.
The Room Utilization page measures booked visit time against `ROOMS` (3 rooms, 9am to 6pm, every day) and the 70% benchmark, also at the top of `app.js`.

## Payment Ledger

`ledger.js` draws the two Payment Ledger pages (Pay Calculations and COGS). It loads from the `pay-ledger`
Supabase function, which checks the site code and a second owner code (`app_settings.owner_code_hash`) on every
request. Tables: `pay_history` (months copied from the earlier pay workbooks), `pay_sale_edits`, `pay_adjustments`,
`pay_payouts`, and the `pay_config` setting (COGS per service, flat credits, commission rates by month).
