# Sign-up tool

A reusable sign-up and form tool that runs on **GitHub Pages + Firebase**, both free. Use it for office hours, presentation days, event RSVPs with a seat limit, meal trains, or plain surveys.

- **Respondents** open a link, fill out the form, and are done. No account and no sign-in.
- Slots have a **capacity** (1 for an appointment, 30 for a workshop). Full slots disappear from the list, and the database itself refuses an extra sign-up, even if two people click at the same moment.
- A **live calendar** under each form shows open and filled slots. Per form, you choose whether it shows names (and up to 3 answers, like "what you're bringing") or just "taken."
- After signing up, each person gets a **private edit link** to change or cancel. Their browser also remembers it.
- **Admins** sign in with Google at `admin.html` to build forms, generate batches of slots, see responses, download CSV, and add co-admins.

## Files

| File | What it is |
|---|---|
| `index.html`, `respond.js` | The page respondents see: `…/?f=FORM_ID` |
| `admin.html`, `admin.js` | Your dashboard: `…/admin.html` |
| `lib.js`, `style.css` | Shared code and styles. Change `--accent` in `style.css` to recolor everything. |
| `config.js` | **You paste your Firebase settings here.** |
| `firestore.rules` | Database security rules. **You paste these into Firebase.** |
| `apps-script/Code.gs` | Optional: sends confirmation emails. **You paste this into Google Apps Script.** |
| `tests/` | Optional automated tests for the security rules and the email script |

## Setup (about 15 minutes)

### 1. Firebase project
1. Go to <https://console.firebase.google.com>, click **Create a project**, and name it (e.g., `signups`). Google Analytics isn't needed. The free **Spark** plan is enough, and no billing is required.
2. On the project home page, click the **web icon (`</>`)** to add a web app. Give it a nickname; you don't need Firebase Hosting.
3. Copy the `firebaseConfig` values it shows into **`config.js`**, replacing each `PASTE_…` value.

### 2. Firestore database
1. In the left menu: **Build → Firestore Database → Create database**.
2. Choose a location (e.g., `nam5 (United States)`) and start in **production mode**.
3. Open the **Rules** tab, delete what's there, and paste in the whole of **`firestore.rules`**.
4. Check that the email near the top is **the Google account you'll sign in with** (currently curbyalexander@gmail.com), then click **Publish**.

### 3. Google sign-in (for admins only)
1. **Build → Authentication → Get started → Sign-in method → Google → Enable**, pick a support email, and save.
2. Go to **Authentication → Settings → Authorized domains → Add domain** and enter `YOUR-GITHUB-USERNAME.github.io`.

### 4. GitHub Pages
1. Create a new repository (e.g., `signups`). It can be public: nothing secret is in these files.
2. Upload every file in this folder to the repository root (drag and drop on the repo page works). The `tests` folder is optional.
3. **Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)` → Save.**
4. After a minute your site is live at `https://YOUR-GITHUB-USERNAME.github.io/signups/`.

### 5. First form
1. Open `https://YOUR-GITHUB-USERNAME.github.io/signups/admin.html` and sign in with Google.
2. Click **New form** and pick a template: Appointments, Presentation sign-up, Event RSVP, Day sign-up / meal train, Survey, or Blank.
3. Add slots one at a time, or use **Generate many slots at once**:
   - *Office hours:* Jan 11–Apr 30, Mon/Wed, 2:00–4:00 PM, 15 minutes each, capacity 1.
   - *Meal train or presentation days:* pick the dates and leave the times blank for one slot per day.
4. Under **How people pick a slot**, choose:
   - **List of every slot** for a handful of options; or
   - **Month calendar**, best for many slots like office hours. People see one month at a time with the days that have openings highlighted, pick a day, then pick from that day's open times. Taken and past times show as unavailable.
5. Click **Save form**. Then use **Copy link** on the Forms list and send it out.

## Changing a form's look

Each form has a **Look** section in the editor, with a live preview:

- **Color:** pick a preset (TCU purple, navy, crimson, gold and more), or choose any color with the picker or a color code like `#4d1979`. Text and button colors adjust automatically so they stay readable, even on light colors like gold.
- **Header:** solid color, gradient, light, minimal, or a **photo**. For a photo, paste a link to an image that starts with `https://`; wide photos work best, and the photo is darkened slightly so the title stays readable.
- **Font:** Modern (Inter), Simple (Arial), Classic (Libre Baskerville), Friendly (Nunito), Bold (Archivo) or Elegant (Playfair Display).
- **Background:** match the person's device (light or dark mode), always white, tinted with your color, or always dark.
- **Corners:** rounded, square or extra round.

Each template starts with its own look, and **Duplicate** copies the look along with the questions. To change the admin page's own color, edit `--accent` at the top of `style.css`.

## Button text

Under **Submit button text** in the editor you can change what the form's button says, like "Submit survey", "Vote" or "RSVP". Leave it blank for the default: "Sign up" on forms with slots, "Submit" on forms without. On forms without slots, the confirmation also says "response" instead of "sign-up" (for example "Change my response").

## Question types

Short answer, paragraph, email, multiple choice, checkboxes, dropdown, scale 1–5, date, plus:

- **Grid (matrix):** a table of rows (the things being rated, like "Content", "Pace") and columns (the choices, like "Poor" to "Excellent"). People pick one column in each row. If the question is required, every row needs an answer. On a phone, each row becomes its own small card.
- **Ranking:** people put a list of items in order, by dragging or with the ↑ ↓ arrows (the arrows work on phones and with a keyboard). "Keep this order" accepts the order as shown. Tick **Shuffle the starting order** so the first item isn't favored.

On the Responses page, grid and ranking questions get a summary above the table: counts per row and column for a grid, and the overall order with each item's average rank for a ranking. In the CSV, each grid row and each ranked item gets its own column (a ranking column holds that item's position, 1 = top), so they're easy to sort or average in Excel or Google Sheets.

The Survey template includes one of each as an example.

## Confirmation emails

Each form can email people a copy of their response: their slot, their answers, and their private link to change or cancel. They get a new copy if they change it. The emails are sent free from your Gmail by a small Google Apps Script.

### Connect it (once, about 10 minutes)

1. Go to <https://script.google.com>, signed in to the Gmail account the emails should come from, and click **New project**. Name it "Sign-up emails."
2. Delete the sample code, paste in all of **`apps-script/Code.gs`**, and save (Cmd+S or Ctrl+S).
3. In the toolbar, choose **testSetup** in the function menu and click **Run**. Google asks for permission:
   - Choose your account. If you see "Google hasn't verified this app," click **Advanced**, then **Go to Sign-up emails (unsafe)**. Google shows this for any personal script; this one is your own.
   - Click **Allow**. The script asks to send email as you, connect to an external service (your Firestore database), and see your email address (to send you the test).
   - You should get an email titled "Test: sign-up confirmation emails are ready."
4. Click **Deploy → New deployment**. Click the gear next to "Select type" and choose **Web app**. Set **Execute as** to **Me** and **Who has access** to **Anyone**, then click **Deploy**.
5. Copy the **Web app URL**, which ends in `/exec`. Opening it in a browser should show "Confirmation emails are on."
6. In **`config.js`**, paste that URL between the quotes after `emailScriptUrl`, and commit the change. Allow about 10 minutes for the site to pick it up.

### Turn it on for a form

In the form editor, under **Confirmation email**, tick **Email people a copy of their response** and save. The form needs an Email question. Make it required if everyone should get a copy.

### Good to know

- **Daily limit:** Google allows a regular Gmail account 100 email recipients a day. After that, responses still save, and the page tells people to keep their private link instead.
- **Cancelling** doesn't send an email.
- **Misuse limits:** the script only emails a response saved in the last 15 minutes, once per save, and at most 5 times to one address in 6 hours.
- **If emails don't arrive:** check spam, then look at **Executions** in the Apps Script project for errors.
- **If you change `Code.gs` later:** paste in the new version, then use **Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy**. That keeps the same URL. If your site's address changes, update `SITE_URL` at the top of the script the same way.

## Day-to-day use

- **Close or reopen a form** from the Forms list. A closed form stops new sign-ups and changes.
- **Responses**: a table of everyone's answers, sorted by slot, plus **Download CSV** (opens in Excel or Google Sheets).
  - **Copy edit link** gets a person's private link so you can send it to them if they lost it.
  - **Remove** deletes a sign-up and frees its slot.
- **Duplicate** a form to reuse it next semester. The copy starts closed, so you can adjust dates first.
- **Alerts**: while `admin.html` is open in a browser tab (it can be in the background), you get a pop-up on the page whenever someone signs up, changes or cancels. Click **Turn on desktop notifications** once on the Forms page to also get your computer's notifications; on a Mac, the browser itself must be allowed to show notifications under System Settings → Notifications.
  - Each form shows a badge for what's new since you last opened its Responses page, like "2 new · 1 cancelled". The tab title and the Forms tab show the total.
  - On the Responses page, new and changed sign-ups are highlighted, and cancellations since your last visit are listed by name.
  - "Last visit" is remembered per browser, so your laptop and phone keep separate counts.
- **Admins** tab: add a colleague's Google email to let them create forms and read responses too.

## Privacy and limits, in plain terms

- **Anyone with a form's link** can see the form and its calendar. If the form shows names, they see the names and the answers you marked "Show on the public calendar." Every other answer is visible only to admins.
- **A private edit link is the key to that person's sign-up.** Anyone holding it can change or cancel that one sign-up, so tell people not to share it.
- Because no sign-in is required, someone could fill slots with fake entries. If that happens:
  - On the Responses page, remove the fake entries or use **Free them** to clear held spots that have no response.
  - Closing the form stops it immediately.
- **Confirmation emails are optional** and come from your Gmail address, so respondents will see it. The email holds the person's answers and private link. Because there's no sign-in, someone could type another person's address into a form, and that person would get the email.
- The free plan's daily read and write limits are far beyond what classes and events use. See Firebase's pricing page for current numbers.
- A form can have up to 400 slots, each holding up to 500 people.

## Optional: testing the security rules

The `tests` folder checks the rules against Firebase's local emulator: capacity limits, private responses, edit-link ownership, closed forms, and admin-only actions. It needs Node.js and Java 21 or newer:

```
cd tests
npm install
npm test
```

The confirmation email script has its own test, which needs only Node.js and sends nothing. From the main folder:

```
node tests/email.test.mjs
```
