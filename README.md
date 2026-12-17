# Spending dashboard

See where the money went, from the files **Bank Leumi** lets you download: account movements and card statements. The files are read and kept inside your browser; the container serves the page and remembers your category choices.

```bash
docker compose up -d --build
```

Open http://localhost:8484 (use `PORT=9000 docker compose up -d` for another port). Stop it with `docker compose down`.

**Privacy.** Statements are never sent anywhere, not even to the container. The page's security policy lets it reach one address only, the saved categories. The container has a read-only disk, no request log, and is bound to this computer. The model runs in a worker that can only load files from this container.

**What is kept.** Your files, in this browser's storage for this address (IndexedDB, not encrypted), so a refresh brings them back. **Clear** removes them; **Check import** removes one at a time. Made-up data is not kept. Another browser, a private window or another port starts empty, and a browser may drop the data if the disk fills up or the page goes unused for long, so hold on to the originals.

Your category choices are kept separately, in one JSON file in the Docker volume `categories`. It holds payee names and rule texts, plus date, amount and description for payments you changed one at a time. It survives rebuilds and `docker compose down`; `docker compose down -v` deletes it. The Categorize tab can download a copy, which you can drop in again later, or forget everything.

## The files

Everything comes from Bank Leumi's website, downloaded by hand. There is no other source: no connection to the bank, no other bank, no card company. Only these two exports are used and tested.

| | Account movements | Card statement |
|---|---|---|
| In Hebrew | תנועות בחשבון | פירוט עסקאות לכרטיס |
| File name | `<date>-תנועות-בחשבון.xlsx` | `BankLeumi <date>(<n>).xls` |
| Really is | An Excel file | A web page (HTML) named `.xls` |
| One file covers | Any period you pick | One card, one month |
| Columns | תאריך, תאריך ערך, תיאור, אסמכתה, חובה, זכות, יתרה בש"ח, הערה, מידע נוסף | תאריך העסקה, שם בית העסק, סכום העסקה, סוג העסקה, פרטים, סכום חיוב |

Drop them all in at once. Overlapping periods and the same file twice are counted once. If a column is read wrongly, correct it in **Check import**.

The reader finds columns by their headers and also knows `.csv`, `.tsv` and the old binary `.xls`, with headers in other languages. That is a fallback tried on invented files only, not support for other banks.

## How it works

**Card statements.** Add them all together with the bank export, one file per card and month is fine. Each statement is matched to its card bill in the bank file by amount, card and charge date, and that bill is then left out. If the amounts differ, the part your statement does not list still counts as a card bill, and the difference is flagged on the Overview and in the Cards tab, with a likely cause when one payment has exactly that amount. Nothing is left out on a guess: the Cards tab lists statements without a bill, bills without a statement, and lets you match by hand. Instalments count in the month each one was paid for.

**Spending and income.** The switch next to the category buttons turns the whole dashboard from what you spend to what you receive. Savings coming back, loans and transfers between your own accounts are not income; the Income view lists them so you can correct any. A payee or rule you mark as savings counts in both directions, and a sum that returns to the cent is guessed to be the same savings.

**Cash flow.** Income above the line, spending below it, and red where spending went beyond income. Divide it by week, month (starting on any day, such as payday), quarter, half year or year, and split either side. Click a step to see what changed against the one before, a year earlier or the average; the listed changes add up to the whole difference. Steps the data covers only partly are marked and left out of averages and counts.

**Notices.** The notices on the Overview can be dismissed with ×. A line below them brings them back, and they return by themselves when your files change.

**PDF.** **Export PDF** (or the browser's Print) turns whatever is filtered into a document: totals, categories, months, biggest and recurring payments, every transaction in order with card purchases nested under their bill, and an index by payee. Choose “Save as PDF” in the print window. It is made by the browser, so nothing is sent anywhere.

**Categories.** Clues are used in this order: the comment, then the payee, then the bank's name for the movement ("purchase via internet"). Keywords and brands in `public/js/lexicon.js` go first. What they cannot read goes to a small multilingual model ([MiniLM](https://huggingface.co/sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2), bundled in the image, runs in your browser, works offline). Its answers are guesses and get a dashed outline.

**Changing categories.** The Categorize tab lists payees with no category first, then the guesses. Click a category anywhere to open the picker: type to find one, or click it. **New category…** at the bottom adds your own, inside one of the existing groups; the tab also lets you change or delete them. Checks have their own list, grouped by similar comment, by amount, or one by one, and can be given a name. Rules can combine text, an amount range and how it was paid. The narrower choice wins: a single payment, then a rule with an amount or payment type, then a payee, then text alone.

**Teaching the model.** Add example phrases to `model/phrases.txt`, then `cd model && npm install && npm run train`, and rebuild the container. It prints a score on `model/heldout.txt`, phrases it never learns from.

**Tests.** `node --test test/*.mjs` (set `SAMPLE=/path/to/export.xlsx` to also read an account export of your own; keep it outside this folder).

**Private data.** Every name, account and amount in the tests and in the made-up data is invented. Keep it that way: `.gitignore` leaves out spreadsheets, reports and saved categories, but it cannot spot a real name pasted into a test.
