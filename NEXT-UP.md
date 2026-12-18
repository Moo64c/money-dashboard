# Next up

Open work, most wanted first. Each item says what is wanted and where to start in the code.

## 1. Check the old wrong total

NEXT-UP once said "the total value shown for the covered data is wrong", without saying which figure. Probably income and spending skewed by savings moving in and out, since fixed by hand with categories. Now that gains are split out of money coming back (`placeMoney` in `public/js/app/data.js`), check whether any total still looks wrong on real data.

## 2. Accounts, next

- A value over time for investments that grow without paying out: only a balance you enter shows growth.
- Card statements as accounts of their own, with what is owed on each card.
- Several bank files of different accounts: they are separate when the file prints an account number; otherwise they are one.

## Already suggested, not yet wanted

- Upcoming balance to next payday, and instalments still owed.
- Budgets per category.
- Unusual charges: double charges, a first payment to a new payee, a bill well above usual.
- A checklist of months by account and card, showing which files are missing.
- Splitting one payment over several categories.
- Tagging one-offs and trips, and leaving them out of averages.
- Amounts in the scan for private data (`scripts/check-repo.mjs` checks names and account numbers, not amounts).
- Browser tests of the screens (the Cash flow tab once came up empty while every test passed).
