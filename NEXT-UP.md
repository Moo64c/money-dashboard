# Next up

Open work, most wanted first. Each item says what is wanted and where to start in the code.

## 1. Look ahead

A balance day by day for the next months, from what is already known: salary days, recurring bills, card charges not billed yet, treasury bills about to mature. Suggested, not asked for yet.

## 2. Accounts, next

- A value over time for investments that grow without paying out: only a balance you enter, or an investment report you use as the balance, shows growth.
- Investment reports: gain and tax on each holding since it was bought, not only since the first report (is the printed cost in shekels or in the holding's currency?), and dividends as income. Start in `public/js/broker.js` and `public/js/app/views/investments.js`.
- Card statements as accounts of their own, with what is owed on each card.
- Card statements charged in another currency are still left out; they could join at the rates of the foreign account.
- Several bank files of different accounts: they are separate when the file prints an account number; otherwise they are one.

## Maybe: ask in your own words

"How much did we spend on eating out abroad last summer?" Three ways, cheapest first:

- Words to filters, in the browser: a small parser over the categories, payees and dates already here, with the answer shown as filters that can be corrected. Nothing to download, nothing leaves the page, no running cost. Understands only the kinds of question it was built for.
- A language model inside the browser: private too, but a large download, slow without a good graphics card, and unreliable with numbers unless it only picks filters. Hebrew needs testing on small models. Must be served from this address, because the security policy allows no other.
- A hosted model: understands the most, but needs an API key, costs money per question, and sends something out. That breaks "statements are never sent anywhere", unless only the question and the category names go out and the sums stay here; payee names would still be a leak.

Start with the first, and only if the filters feel slow to use.

## Already suggested, not yet wanted

- Instalments still owed.
- Budgets per category.
- A checklist of months by account and card, showing which files are missing.
- Splitting one payment over several categories.
- Tagging one-offs and trips, and leaving them out of averages.
- Amounts in the scan for private data (`scripts/check-repo.mjs` checks names and account numbers, not amounts).
- Browser tests of the screens (the Cash flow tab once came up empty while every test passed).
