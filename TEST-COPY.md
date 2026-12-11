# Connecting the test copy (new-budget) to a copy of the live Sheet

`https://efrahdev.github.io/new-budget/` is the test copy of the Budget app. It must never touch the live Sheet, the
live notes or the live contacts. These steps give it its own copy of each. Do them once, on a computer, signed in as
the owner. Nothing here changes the live Sheet, its script or the live app.

1. In Google Drive, open **Budget Tracker data** → **File → Make a copy**. Name it **Budget Tracker data (TEST COPY)**.
   The name must contain the word TEST: the set-up in step 5 refuses any other name, so it can never run on the live
   Sheet. If Google offers "Share it with the same people", **untick** it, so your family doesn't see two sheets.
2. (Optional, only if you want to test Contacts.) Open **Budget Tracker contacts** → **File → Make a copy** → name it
   **Budget Tracker contacts (TEST COPY)**. Copy its ID from the address bar (the long part between `/d/` and `/edit`).
3. Open the copied data Sheet → **Extensions → Apps Script**. The copy already has an old copy of the script. Select
   all the code in `Code.gs`, delete it, paste new-budget's `apps-script/Code.gs` and press **Save**.
4. (Only if you did step 2.) Gear icon **Project Settings → Script Properties → Add script property**. Name
   `CONTACTS_SHEET_ID`, value = the ID from step 2 → **Save**. Without it, Contacts are off in the test copy (the page
   says so). The live contacts ID is refused here.
5. Back in the editor, choose **setupTestCopy** in the function list → **Run** → allow access when Google asks (it needs
   Drive to copy your notes). Read the log (**Execution log**):
   - `notes: more to copy (… of … rows done)`: run it again, until it says **done**.
   - `done: N note file(s) copied …`: finished. The log also says whether Contacts are on.
   - `Stopped: …`: read the reason (for example, the Sheet's name lacks TEST), fix it and run again.

   What it does: it removes everything the copy inherited from the live script (sign-ins, sign-in links, entry links,
   phones signed up for alerts, alert keys, the kill code, the old set-up key), points emailed links at new-budget,
   makes a Drive folder **Budget Tracker notes (TEST COPY)**, copies every note file into it (the live files are only
   copied, never changed, moved or binned) and points the copy's Notes tab at the copies. It is safe to run again.
   Until it says done, the copied script answers every request with "not set up" and does nothing on its own.
6. **Deploy → New deployment** → type **Web app** → Execute as **Me**, Who has access **Anyone** → **Deploy**. Copy the
   **Web app URL** (it ends in `/exec`). "New deployment" is right only this first time. After that always use
   **Manage deployments → pencil → New version**, so the address never changes.
7. On your phone, open `https://efrahdev.github.io/new-budget/`. You'll see the amber **TEST COPY** ribbon and the
   title **Budget TEST**. Paste the URL from step 6 into **Script address** and tap **Save address** (the live app's
   address is refused). Then type your email, tap **Email me a sign-in link**, and open the email **on the same phone**.
   The link opens new-budget, not live. The sign-in screen always shows which script address the test copy uses; you
   can change it there under **Change the script address**.
8. Do **not** run `setupReminders` in the copy unless you want to test alerts. If you do, turn alerts on inside the
   TEST app only (the copy never has the live phones' alert sign-ups).

## What does not carry over with a Sheet copy

| Thing | What to do |
|---|---|
| Web app deployment and its URL | Step 6 makes a new one; step 7 gives it to the test app. |
| Timed alert checks (`remindTick`) | Only if you test alerts: run `setupReminders` in the copy. |
| Script Properties (sign-ins, alert sign-ups, kill code, entry links …) | Whatever came along, `setupTestCopy` removes. Sign in again on the test app. Make a kill code or entry links there only to test them. |
| The Users tab and Config (categories, cards, accounts) | Copied with the Sheet. Nothing to do. |
| Note files in Drive | `setupTestCopy` copies them (step 5). |
| Contacts spreadsheet | Step 2 and step 4, or leave Contacts off. |

## Checks while both apps run

- With both apps open on one phone, live still shows your data, stays signed in and syncs.
- Add an entry in TEST: it appears only in the copied Sheet. The live `Entries` tab's last row is unchanged.
- Edit a note in TEST: only the "(TEST COPY)" folder changes. The live file's "Last modified" stays the same.
- Edit a contact in TEST (if you set it up): the live contacts sheet is unchanged.
- Put the phone in flight mode: live still opens.

If the test Sheet gets into a mess, delete it (and its notes folder) and repeat these steps with a fresh copy.
