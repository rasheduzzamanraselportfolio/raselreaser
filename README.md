# AmmazanBD – GitHub + Vercel + MongoDB Atlas

```
GitHub Pages  (index.html, login.html, admin/…)   <-- what visitors open
      │  fetch()
      ▼
Vercel API    (/api/login, /api/links, /api/orders …)  <-- holds all secrets
      │
      ▼
MongoDB Atlas (orders, links)
```

The browser never sees the database password. Customer passwords are stored hashed (scrypt),
and the protected Google Drive links are served only to logged-in customers.

---

## Step 0 – Do this first (security)
1. In jsonbin.io, **delete or regenerate your Master Key**. The old one was public on GitHub.
2. Download your current bin as JSON and save it as `backup.json` (keep it on your computer only).

## Step 1 – MongoDB Atlas
1. Sign up at <https://www.mongodb.com/atlas> → create a free **M0** cluster.
2. **Database Access** → add a user (username + strong password).
3. **Network Access** → *Add IP Address* → `0.0.0.0/0` (Vercel has no fixed IP; the password protects it).
4. **Connect → Drivers** → copy the connection string and put your password in it.
   Example: `mongodb+srv://myuser:MyPass@cluster0.abcde.mongodb.net/?retryWrites=true&w=majority`

## Step 2 – Import your data (once, from your computer)
Needs Node.js 18+ (<https://nodejs.org>).
```bash
cd <this project folder>
npm install
cp .env.example .env          # then edit .env: set MONGODB_URI (the other values can stay empty for now)
node scripts/import-jsonbin.js backup.json ../private-DO-NOT-UPLOAD/links.json
```
`links.json` is in the separate **private-DO-NOT-UPLOAD** folder you received. It holds your Google Drive links.
Never upload `links.json`, `backup.json` or `.env` to GitHub (they are already in `.gitignore`).

You should see: `Orders: N imported …` and `Links: 60 imported.`

## Step 3 – Push to GitHub
```bash
git init
git add .
git commit -m "Move to MongoDB + Vercel API"
git branch -M main
git remote add origin https://github.com/arinsworld/arinsworld.github.io.git   # your repo
git push -u origin main --force      # --force replaces the old files
```
Check on GitHub that **no file contains your old jsonbin key** (the old commits still do –
that's why Step 0 matters).

## Step 4 – Deploy the API on Vercel
1. <https://vercel.com> → sign up with GitHub → **Add New → Project** → import your repo → **Deploy**.
2. Project → **Settings → Environment Variables**, add:

| Name | Value |
|---|---|
| `MONGODB_URI` | your Atlas connection string |
| `MONGODB_DB` | `ammazan` |
| `JWT_SECRET` | random 48+ chars: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `ADMIN_PASSWORD` | the password you will use for the admin dashboard (12+ chars) |
| `ALLOWED_ORIGIN` | `https://arinsworld.github.io` |

3. **Deployments → ⋯ → Redeploy** so the variables take effect.
4. Note your Vercel address, e.g. `https://ammazanbd.vercel.app`.

## Step 5 – Point the website at the API
Edit `config.js`:
```js
window.AMMAZAN_API = 'https://ammazanbd.vercel.app';
```
Commit and push. GitHub Pages updates in about a minute.

(Option: you can also give customers the Vercel address itself. It serves the same website. Then
`config.js` can stay as is, but keep `ALLOWED_ORIGIN` set for GitHub Pages.)

## Step 6 – Test
1. Open `https://arinsworld.github.io/admin/orders-dashboard.html` → enter your `ADMIN_PASSWORD`.
2. Create a test order. The login message is copied automatically.
3. Open `login.html` in a private window, log in with that ID/password → library opens, buttons work.
4. Delete the test order → that account can no longer open the library.

## Daily use / how things changed
- **New order**: the server creates the user ID + password and shows it once (auto-copied).
- **Old orders**: passwords are hashed, so they cannot be read back. Use **নতুন পাসওয়ার্ড**
  to create a new one for a customer and send it to them.
- **Logins** lock for 15 minutes after 10 wrong attempts from the same IP.
- **Customer sessions** last 12 hours; admin sessions 8 hours.
- **To change a Drive link**: edit the `links` collection in Atlas (Browse Collections),
  where `_id` is `l01`, `l02` … and `url` is the link. No code change needed.

## Limits worth knowing
- Anyone who is logged in can still share a Drive link with others (true of any link-based product).
  For stronger protection, restrict the Drive folders themselves.
- Atlas free tier and Vercel Hobby are free; Vercel's Hobby plan is for non-commercial use.
  For a paid product, check Vercel's terms or host the API on Render/Railway instead.

## Online reader (read books in the browser)

The Bangla Reader lives in `/reader/` and is part of this same project and the same Vercel deployment
(its API files are in `api/`, its helper in `lib/reader-db.js`; there is nothing separate to deploy).

How a customer uses it:
1. **Read online** – every "Read Now" button opens `books.html`, which lists the PDFs of that Drive folder; "অনলাইনে পড়ুন" opens the book in the page-turning reader.
2. **Download and read** – the download button on `books.html` saves the PDF; "PDF বেছে নিন" (on `index.html` or `books.html`) hands it to the reader.
   The file goes through the browser's IndexedDB only – it is **not uploaded** anywhere.
3. The ✕ button in the reader returns to the page the customer came from.

The reader and every reader API (`/api/files`, `/api/chunk`, `/api/sync`, `/api/text`, `/api/tts`, `/api/reader-config`, `/api/folder`)
need the customer's login. Not logged in → login page → back to the book. Deleting an order locks that customer out of the reader too.

Setup (once):
1. <https://console.cloud.google.com> → create a project → **APIs & Services → Library → Google Drive API → Enable**.
2. **Credentials → Create credentials → API key**. Then **Edit** the key:
   - *Application restrictions*: **Websites** → add `https://ammazanbd.vercel.app/*` (and your GitHub Pages address if customers use it, e.g. `https://arinsworld.github.io/*`)
   - *API restrictions*: **Restrict key** → **Google Drive API** only.
3. Vercel → Settings → Environment Variables: `GOOGLE_API_KEY` = the key, `SITE_URL` = `https://ammazanbd.vercel.app/`. Redeploy (so `npm install` also fetches `msedge-tts`).
4. Every Drive folder/file must be shared as **Anyone with the link → Viewer**.
5. Check `https://ammazanbd.vercel.app/api/health` → `GOOGLE_API_KEY: ok`, `READER_VOICE: ok`, `mongo: connected`.
   Check the natural voice engine at `https://ammazanbd.vercel.app/api/tts?diag=1`.

The reader's own optional settings (cloud library size limits, auto-delete, extra access key) are in `.env.example` and `reader/README.md`.
Cloud copies of books are **off by default** (customers can tick "Save a cloud copy" in the reader); PDFs handed over from the shop are never copied.

> The Google API key that used to be written inside `reader/app.js` has been removed. It was public on GitHub, so
> **delete it in Google Cloud Console and use a new key** for `GOOGLE_API_KEY`.
