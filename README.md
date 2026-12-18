# Spending dashboard

See where the money went, from the files **Bank Leumi** lets you download: account movements and card statements. The files are read and kept inside your browser; the container serves the page and remembers your category choices.

```bash
docker compose up -d --build
```

Open http://localhost:8484 (use `PORT=9000 docker compose up -d` for another port). Stop it with `docker compose down`.

It also runs as a plain web page on GitHub Pages, with nothing to install: see [GitHub Pages](#github-pages).

**Password.** The first screen asks you to choose a password, and from then on to give it each time. It encrypts everything that is kept: your files and your category choices. Data saved before there were passwords is encrypted the first time you choose one. **Change password** is on the same screen; **Lock** at the top closes the dashboard until the password is given again. There is no way to recover a forgotten password: **Erase the saved data** starts over, and you add your bank files again. **Continue without saving anything** opens the dashboard without touching what is saved, and forgets everything on refresh.

**Privacy.** Statements are never sent anywhere, not even to the container. The page's security policy lets it reach one address only, the saved categories. The container has a read-only disk, no request log, and is bound to this computer. The model runs in a worker that can only load files from where the page came from.

**What is kept.** Your files, encrypted, in this browser's storage for this address (IndexedDB), so a refresh brings them back. **Clear** removes them; **Check import** removes one at a time. Made-up data is not kept. Another browser, a private window or another port starts empty, and a browser may drop the data if the disk fills up or the page goes unused for long, so hold on to the originals.

Your category choices are kept separately, encrypted, in one file in the Docker volume `categories` (on GitHub Pages: in the browser, next to the files). Inside are payee names and rule texts, plus date, amount and description for payments you changed one at a time. It survives rebuilds and `docker compose down`; `docker compose down -v` deletes it. The Categorize tab can forget everything, and has **Import** and **Export** (also on the start screen, before any files are added):

- **Export** saves your choices as a JSON file anyone can read; keep it somewhere safe. **Export encrypted** saves one that opens only with your password, in any browser, even after you change the password there.
- **Import** takes either kind (a file from another password asks for that password). If you already have choices, it asks whether to add the file's to yours, where the file wins on the same payee, rule or payment, or to replace yours. Both can be undone. Importing the same file twice changes nothing. Dropping a `.json` file on the page does the same.

The dismissed notices are the only thing kept unencrypted: a list of short ids, in the browser's local storage.

**Encryption.** AES-256-GCM, with a random key that is itself encrypted with a key made from your password (PBKDF2-SHA-256, a million rounds), all by the browser's own Web Crypto. The password and the key never leave the browser and are never stored; changing the password re-encrypts only the key. Code is in `public/js/vault.js`. It protects what is kept against someone who copies the browser profile or the Docker volume. It cannot protect against someone who can run code on your computer while the dashboard is open.

## The files

Everything comes from Bank Leumi's website, downloaded by hand. There is no other source: no connection to the bank, no other bank, no card company. Only these two exports are used and tested.

| | Account movements | Card statement |
|---|---|---|
| In Hebrew | תנועות בחשבון | פירוט עסקאות לכרטיס |
| File name | `<date>-תנועות-בחשבון.xlsx` | `BankLeumi <date>(<n>).xls` |
| Really is | An Excel file | A web page (HTML) named `.xls` |
| One file covers | Any period you pick | One card, one month |
| Columns | תאריך, תאריך ערך, תיאור, אסמכתה, חובה, זכות, יתרה בש"ח, הערה, מידע נוסף | תאריך העסקה, שם בית העסק, סכום העסקה, סוג העסקה, פרטים, סכום חיוב |

Drop them all in at once. Overlapping periods and the same file twice are counted once. A newer download of a file already here (the same account or card, a period that covers the old one) offers to replace it, and first lists what changed since: rows added, and rows that changed or are gone, such as a pending card charge. An older download is left out. If a column is read wrongly, correct it in **Check import**.

The reader finds columns by their headers and also knows `.csv`, `.tsv` and the old binary `.xls`, with headers in other languages. That is a fallback tried on invented files only, not support for other banks.

## How it works

**Card statements.** Add them all together with the bank export, one file per card and month is fine. Each statement is matched to its card bill in the bank file by amount, card and charge date, and that bill is then left out. If the amounts differ, the part your statement does not list still counts as a card bill, and the difference is flagged on the Overview and in the Cards tab, with a likely cause when one payment has exactly that amount. Nothing is left out on a guess: the Cards tab lists statements without a bill, bills without a statement, and lets you match by hand. Instalments count in the month each one was paid for.

**Spending and income.** The switch next to the category buttons turns the whole dashboard from what you spend to what you receive. Savings coming back, loans and transfers between your own accounts are not income; the Income view lists them so you can correct any. A payee or rule you mark as savings counts in both directions, and a sum that returns to the cent is guessed to be the same savings.

**Cash flow.** Income above the line, spending below it, and red where spending went beyond income. Divide it by week, month (starting on any day, such as payday), quarter, half year or year, and split either side. Click a step to see what changed against the one before, a year earlier or the average; the listed changes add up to the whole difference. Steps the data covers only partly are marked and left out of averages and counts.

**Income.** One row per source (an employer, a benefit, a tenant, a shop that refunded), grouped by category, with how often it comes, the usual day and amount, the last payment and its last 12 months. The month the bank file ends in gets its own list: what came, what is still to come, and what is late. A source counts as late a few days after its usual day, and as stopped when a whole cycle passes without it. Below, what changed in the period: raises and cuts that held for at least two payments, new sources and stopped ones. Opening the tab switches the dashboard to income.

**Review.** One whole month on one page, against the average of up to six full months before it: what was kept, what was different and why, and what deserves a look: new prices, double charges, payments that did not come, unusually large ones and first-time payees (`public/js/review.js`). Overview says when a month is complete.

**Accounts.** What you have now and where it sits: the bank account's running balance, and every other place money moves to and from (deposits, savings plans, investments, pension and study funds, other accounts of yours, loans), worked out from the transfers. Transfers are grouped by an account number in the text, then by a named fund, broker or lender, then by the kind of place (the bank's own deposits are one place), then by payee; money that comes back from an unknown payee joins the place it was put into. Each account shows what was put in, came back and was gained in the period, and its value now. Without a balance from you, a value is built from the transfers: exact for a place opened during your files, "at least" for one that had money before them. Enter a balance on any date and the rest is built from it. A gain is what came back beyond what went in (a deposit paid back with its interest, a sale above its cost): it becomes a row of its own, Interest & investment gains, and counts as income. Treasury bills (מק"מ) are one account however the bank words them: a bill pays its face value back within a year, so a redemption is matched to its purchase by amount, time and series number, and the difference is the gain (`public/js/bills.js`). Card charges not yet billed and loans you entered count as owed. Click an account to rename it, change its kind, merge it into another, set its balance, or move a payment to another account or a new one; these choices are saved, encrypted, with the category choices. Overview shows the total in place of Left over. **What your savings made** gives each account's yearly return (simple interest, before inflation) from the money whose gain is known: the days it was in, until it was paid back or until a balance you entered. **The totals agree** checks income less spending, as every tab counts them, against the bank's own running balance (`public/js/reconcile.js`): what was kept is either in the bank, in savings, or bought by card and not charged yet. Anything else is shown, with the day the balance jumps.

**An account in another currency.** Add its file like any other (Leumi's foreign-currency export lists the account and its deposits as two tables; both are read). Shekels stay the main currency. The account keeps its own balances, shown in its own money and in shekels, with its deposits and the interest they paid (`public/js/foreign.js`). The page cannot look exchange rates up, so they come from your own conversions: dollars leaving one account and shekels arriving in the other within five days give the rate of that day, and neither side counts as income or spending. Where there is no such pair, enter a rate on any date under the account; each day uses the nearest one. Interest, fees and payments from the account then count in every tab. A transfer that does not say where it went is taken as your own money moving, and can be given another category. Where money went becomes an account in that currency, as it does for shekels: click the USD account and choose one for each transfer, either a new account or one you already have, which then holds a dollar balance of its own beside its shekels. Until you choose, the place is marked as a guess. Choosing an account for a transfer that was taken for a conversion undoes the pairing. Until there is a rate the account is shown but left out of the totals.

**The month still running.** Wherever spending or income is shown over time (Overview, Cash flow, Compare years, Explore, the PDF), a step the data stops in the middle of is drawn lighter or dashed and called "so far". Hovering it also shows what it is likely to come to: what it has so far, plus what the six full steps before it had after the same day, so rent paid on the 1st is not counted twice.

**Notices.** The notices on the Overview can be dismissed with ×. A line below them brings them back, and they return by themselves when your files change.

**PDF.** **Export PDF** (or the browser's Print) turns whatever is filtered into a document: totals, categories, months, biggest and recurring payments, every transaction in order with card purchases nested under their bill, and an index by payee. Choose “Save as PDF” in the print window. It is made by the browser, so nothing is sent anywhere.

**Categories.** Clues are used in this order: the comment, then the payee, then the bank's name for the movement ("purchase via internet"). Keywords and brands in `public/js/lexicon.js` go first. What they cannot read goes to a small multilingual model ([MiniLM](https://huggingface.co/sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2), bundled in the image, runs in your browser, works offline). Its answers are guesses and get a dashed outline.

**Changing categories.** The Categorize tab lists payees with no category first, then the guesses. Click a category anywhere to open the picker: type to find one, or click it. **New category…** at the bottom adds your own, inside one of the existing groups; the tab also lets you change or delete them. Checks have their own list, grouped by similar comment, by amount, or one by one, and can be given a name. Rules can combine text, an amount range and how it was paid. The narrower choice wins: a single payment, then a rule with an amount or payment type, then a payee, then text alone.

**Teaching the model.** Add example phrases to `model/phrases.txt`, then `cd model && npm install && npm run train`, and rebuild the container. It prints a score on `model/heldout.txt`, phrases it never learns from.

**Code.** No build step: plain JavaScript modules in `public/js`. `app.js` starts things up; `app/` holds the screens: `state.js` (what is shown), `data.js` (files to transactions), `filter.js`, `ui.js` and `picker.js` (shared pieces), `choices.js` (changing categories), `frame.js` (filters, tabs and top bar), `lock.js` (the password screens) and one file per tab in `app/views/`. Reading, analysis and charts are in the files next to `app.js`.

**Tests.** `node --test test/*.mjs` (set `SAMPLE=/path/to/export.xlsx` to also read an account export of your own; keep it outside this folder).

**Private data.** Every name, account and amount in the tests and in the made-up data is invented. Keep it that way: `.gitignore` leaves out spreadsheets, reports and saved categories, but it cannot spot a real name pasted into a test. `node scripts/check-repo.mjs` can: it fails on a committed spreadsheet or PDF, an account number, a card number or IBAN that passes its checksum, a Hebrew word in the tests, made-up data, docs or model phrases that is neither in the code's word lists nor in `.github/invented.txt`, and on invisible or direction characters in any file. GitHub runs it with the tests on every push and pull request (`.github/workflows/checks.yml`) and before every Pages publish. If a word it reports is invented, add it to `.github/invented.txt`; if it is real, take it out of the history too.

## GitHub Pages

The workflow in `.github/workflows/pages.yml` runs the tests on every push to `main`, builds the page with the same Dockerfile (every downloaded file is checked against its checksum) and publishes it. To turn it on: in the repository's **Settings → Pages**, set **Source** to **GitHub Actions** (not “Deploy from a branch”, which publishes this README instead), then push or re-run the workflow. To build the same page yourself: `docker build --target pages --output site .`

The published page holds no one's data. Whoever opens it keeps their files and category choices in their own browser, encrypted with their own password; nothing is sent back to GitHub, and the page's security policy forbids it from contacting any address at all. Things to know:

- Your data is tied to the browser and the address. The container at localhost and the page on GitHub do not share anything; move category choices across with **Export encrypted** on one and **Import** on the other.
- All of an account's GitHub Pages sites share one address (`<user>.github.io`, or the account's own domain if it has one, with each repository in a folder), so they, and the account's main site, could read each other's browser storage. That is what the password is for: without it the data is unreadable, and the key exists only in the open tab's memory.
- GitHub can change the page. If that worries you, run the container instead.
