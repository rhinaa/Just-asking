# 💔 I Have a Question...

A dramatic, mobile-friendly interactive page built with **HTML5, CSS3, and vanilla JavaScript**. It asks a difficult question, lets the visitor pick their reasons, and ends with a final goodbye summary that can be copied to the clipboard.

There is no build step and nothing to install. The Google Font and Twemoji assets load from CDNs.

## Project files

- `index.html` — the page structure and all eight views
- `style.css` — the moody lavender/slate/rose theme, layout, animations, and responsive styles
- `config.js` — the public Supabase project URL, anon key, and table name
- `script.js` — page navigation, evasive buttons, reason collection, timers, copy-to-clipboard logic, and the resilient Supabase save helper

## Preview it locally

Open `index.html` in your browser by double-clicking it.

For a local web server (handy for testing the clipboard button), run this in the project folder:

```bash
python -m http.server 8000
```

Then open <http://localhost:8000> in your browser.

## Supabase setup

`config.js` contains the public Supabase URL, anon key, and table name. The helper `saveRejectionToDB(reasonsArray)` sends a `POST` request to the `rejection_responses` table with this payload:

```json
{
  "reasons": "You are chopped 💀, I'm out of your league 💅"
}
```

Create the table in the Supabase SQL editor:

```sql
create table rejection_responses (
  id bigint generated always as identity primary key,
  reasons text,
  created_at timestamptz default now()
);

alter table rejection_responses enable row level security;

create policy "anon can insert rejection responses"
on rejection_responses
for insert
to anon
with check (true);
```

The schema needs a `reasons` text column. The `anon` INSERT policy lets the public site save responses without exposing a secret key. The anon key in `config.js` is safe to publish; never put a `service_role` key in frontend code.

When reasons are submitted, the sad pause appears immediately and the response is saved in the background. If the config is empty or still contains a placeholder, `saveRejectionToDB` skips the request and returns `false` instead of breaking the page.

## Deploy to GitHub Pages

### 1. Create a new repository

1. Sign in at <https://github.com>.
2. Click the **+** button in the top-right corner, then choose **New repository**.
3. Give it a name, for example `heartbreak-question`.
4. Choose **Public** (free GitHub Pages sites require a public repository).
5. Leave **Add a README file**, **.gitignore**, and **license** unchecked — this project already has its files.
6. Click **Create repository**.

### 2a. Upload the files through the GitHub website

1. On the new repository page, click **Add file** → **Upload files**.
2. Upload `index.html`, `style.css`, `config.js`, `script.js`, and `README.md` from this folder.
3. Click **Commit changes**.

### 2b. Or push with Git

Open a terminal in this project folder and run the commands below. Replace `YOUR-USERNAME` and `YOUR-REPO` with your own details.

```bash
git init
git add .
git commit -m "Add interactive question site"
git branch -M main
git remote add origin https://github.com/YOUR-USERNAME/YOUR-REPO.git
git push -u origin main
```

If Git asks for your name and email first, set them once:

```bash
git config --global user.name "Your Name"
git config --global user.email "you@example.com"
```

### 3. Enable GitHub Pages

1. Open the repository on GitHub.
2. Click **Settings**.
3. In the left sidebar, click **Pages**.
4. Under **Build and deployment**, set **Source** to **Deploy from a branch**.
5. Set **Branch** to **main** and the folder to **/ (root)**.
6. Click **Save**.
7. Wait 1–2 minutes, then refresh the page. GitHub will show the live URL.

Your site will be available at:

```text
https://YOUR-USERNAME.github.io/YOUR-REPO/
```

For example, if your username is `alex` and the repository is `heartbreak-question`, the URL is <https://alex.github.io/heartbreak-question/>.

> If the repository is named `YOUR-USERNAME.github.io`, the site is published at `https://YOUR-USERNAME.github.io/` instead.

## Updating the site later

After making changes, commit and push again:

```bash
git add .
git commit -m "Update the question site"
git push
```

GitHub Pages redeploys automatically after each push to `main`.

## Deployment notes

- All local asset paths are relative (`./style.css`, `./config.js`, and `./script.js`), so the site works correctly from a subpath such as `username.github.io/repo-name/`.
- The heart favicon is embedded as an SVG data URI, so there is no missing `favicon.ico` request.
- Free GitHub Pages sites are public. Do not commit passwords, API keys, or private personal information.
- The page needs an internet connection for Google Fonts and Twemoji. If those CDNs are blocked, the page still works but may use fallback fonts and native emoji.
- If the live site shows a 404 right after enabling Pages, wait a minute or two and refresh. Check the **Actions** tab in the repository if it still does not appear.
