# GreenPledge

Daily eco-challenges with photo proof, verified by the GreenPledge team.
Live site: https://esenbonu.github.io/Green-Pledge/

The site is plain HTML/JS hosted on GitHub Pages. Accounts, photos and all data are stored in
[Supabase](https://supabase.com) (free plan).

## Files

| File | What it is |
|---|---|
| `index.html` | Homepage: daily challenge, live impact numbers, leaderboard, stories, rewards |
| `profile.html` | A member's own page: photo submissions and their status, saved challenges, stories |
| `admin.html` | Admin page: approve/reject photos, log collected kg, feature stories, handle rewards |
| `privacy.html` | Privacy policy |
| `config.js` | **Your Supabase URL and anon key go here** |
| `api.js` | All database / upload code |
| `challenges.js` | The list of challenges and facts (edit to add new ones) |
| `ui.js` | Small shared helpers (messages, formatting) |
| `supabase/setup.sql` | Creates the database tables and security rules |

## One-time setup (about 15 minutes)

### 1. Create the Supabase project
1. Sign up at https://supabase.com and click **New project**. Name: `greenpledge`. Pick a region near Uzbekistan (e.g. Frankfurt). Save the database password somewhere safe.
2. Wait until the project is ready.

### 2. Create the database
1. In Supabase, open **SQL Editor → New query**.
2. Paste the whole content of `supabase/setup.sql` and click **Run**. You should see "Success".

### 3. Auth settings
1. **Authentication → URL Configuration**
   - Site URL: `https://esenbonu.github.io/Green-Pledge/`
   - Redirect URLs: add `https://esenbonu.github.io/Green-Pledge/**`
2. **Authentication → Sign In / Providers → Email**: decide on **Confirm email**.
   - On (default): people must click a link in an email before they can log in. Supabase's built-in email sender only allows a few emails per hour, so if a whole class signs up at once, some will wait.
   - Off: people can use the site immediately after signing up. Recommended while you are growing the site at schools.

### 4. Connect the website
1. **Project Settings → API**: copy the **Project URL** and the **anon public** key.
2. Open `config.js` and paste them in place of `PASTE_YOUR_PROJECT_URL_HERE` and `PASTE_YOUR_ANON_PUBLIC_KEY_HERE`.
   The anon key is meant to be public. **Never** put the `service_role` key in any file.

### 5. Upload to GitHub
On github.com open the `Green-Pledge` repository → **Add file → Upload files** → drag in all files and the `supabase` folder → **Commit changes**.
Then delete the two old files `dataManager.js` and `firebase.js` (open each → ⋯ → Delete file). GitHub Pages updates in 1–2 minutes.

### 6. Make yourself admin
1. Sign up on the live website with your own email.
2. In Supabase **SQL Editor**, run (with your email):
   ```sql
   update public.profiles set is_admin = true
    where id = (select id from auth.users where email = 'YOUR_EMAIL@example.com');
   ```
3. Open your profile: an **Admin** button appears. Or go straight to `/admin.html`.

## Day-to-day use
- **Photos**: Admin → Photos. Approve (choose the XP, 10 by default) or reject. XP is added only on approval.
- **Collection boxes**: after weighing what was collected, Admin → Collections → add date, material, kg. The homepage totals update immediately.
- **Stories**: Admin → Feedback → tick **Feature** to show a message on the homepage.
- **Rewards**: XP is taken when a member redeems. Contact them using the info they gave, then **Mark sent** (or **Cancel** to refund the XP).

## Good to know
- Free Supabase projects pause after about a week with no activity. If the site stops loading data, open the Supabase dashboard and click **Restore**.
- Security rules are enforced by the database, not the browser: members cannot give themselves XP, approve their own photos, see other people's photos, or read the subscriber list.
- Photos are shrunk in the browser before upload (max 1280 px) to save storage; the free plan includes 1 GB.
