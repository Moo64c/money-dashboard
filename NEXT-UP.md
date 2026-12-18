# Next up

Open work, most wanted first. Each item says what is wanted and where to start in the code.

## 1. Other accounts

Money already moves between the bank account and savings, deposits, other accounts of yours, stocks and loans. Those categories are left out of spending and income (`notSpending` in `public/js/lexicon.js`, and the **Savings, in and out** card in `public/js/app/views/overview.js`). Build on that:

- One line per account: what went in, what came out, the difference, over the filtered period.
- What is in each account. Only the bank account has a running balance in its file. For the others, let the user enter a balance on a date and build from there.
- **The total value shown for the covered data is wrong.** Find where it comes from and fix it before building on it.
- Let the user edit: name an account, merge two, move a payment to the right account, correct a balance.
- Keep it inside the password: everything entered is saved through `vault.js`, like the category choices.

## Already suggested, not yet wanted

- Upcoming balance to next payday, and instalments still owed.
- Budgets per category.
- Unusual charges: double charges, a first payment to a new payee, a bill well above usual.
- A checklist of months by account and card, showing which files are missing.
- Splitting one payment over several categories.
- Tagging one-offs and trips, and leaving them out of averages.
- Amounts in the scan for private data (`scripts/check-repo.mjs` checks names and account numbers, not amounts).
- Browser tests of the screens (the Cash flow tab once came up empty while every test passed).
