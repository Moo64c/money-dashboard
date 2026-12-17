# Next up

Open work, most wanted first. Each item says what is wanted and where to start in the code.

## 1. Replacing a file with a newer one

A month in progress gets downloaded again later, with more rows. Today the newer file is added next to the old one. Overlapping rows are counted once (`combine` in `public/js/app/data.js`, duplicates removed in `mergeFiles` in `public/js/table.js`), and only a byte-identical file is turned away as "already here" (`addFiles`).

- Recognise a newer export of the same thing: same account or card, and a period that covers the old one.
- Replace the old file, or ask, and say what changed (rows added, rows gone).
- Rows that vanish matter: a pending card charge can disappear or change amount between downloads. Show these, don't drop them silently.
- Files are kept encrypted (`public/js/files.js`), so replacing one means saving the list again, as **Check import** does.

## 2. Marking the current month as not finished

The latest month looks like a sudden drop in spending and income, and it pulls down averages and trends.

- Mark the last step as partial wherever it shows: Overview, Compare years, Explore, Cash flow, the PDF.
- Cash flow already marks steps the data covers only partly and leaves them out of averages (`cashFlow` in `public/js/analyze.js`). Do the same everywhere, based on the date of the last row.
- Optionally show "so far" next to "at this pace".

## 3. Checks on GitHub

Tests already run before every Pages publish (`.github/workflows/pages.yml`). Still missing:

- A workflow on every push and pull request, not only on `main`.
- A scan for private data, because the repository is public: spreadsheets, account-number shapes, and Hebrew names or amounts that are not in the invented test data. `.gitignore` can't spot a real name pasted into a test.
- Fail on invisible or bidi characters in source files (the company commit scanner blocks these locally, but GitHub doesn't).

## 4. Income

Income is a switch on the same views as spending. It deserves its own view:

- By source: employer, benefits, refunds, transfers from people, interest.
- When each source usually arrives (day of month), and whether it is late or missing this month. Repeating payments are already found (`findRecurring` in `public/js/analyze.js`) and can be reused.
- Changes over time: raises, a stopped benefit, a new source.
- Something clearer than a pie chart: one row per source with its usual day, usual amount and a small history.

## 5. Other accounts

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
- Browser tests of the screens (the Cash flow tab once came up empty while every test passed).
