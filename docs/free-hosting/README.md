# Move the website to free services (about 20 minutes, no coding)

Lovable paused the old database because there were no credits, so sign-in stopped working.
The site now runs on two free services instead:

- **Supabase**: the database, logins and photo storage (free plan).
- **Cloudflare**: puts the website on the internet (free plan). It rebuilds the site by itself whenever new code reaches GitHub.

You only click and paste. Nothing to install, no PowerShell.

> **Old data:** enquiries, quotes and accounts saved in the paused Lovable database can't be
> copied while it's paused. The new database starts empty. If you buy Lovable credits again
> one day, the old data can be exported then.

---

## Part A: Supabase (the database)

1. Go to **supabase.com** and choose **Start your project**. Sign up (the GitHub button is easiest).
2. Choose **New project**:
   - **Name:** `vinod-constructions`
   - **Database password:** press **Generate a password** and save it somewhere safe. You won't need it for these steps.
   - **Region:** South Asia (Mumbai)
   - Press **Create new project** and wait about 2 minutes.
3. **Build the database (one paste):**
   1. Open this file on GitHub:
      `https://github.com/Durga-veer/vinod-3d-architecture/blob/main/docs/free-hosting/supabase-setup.sql`
      and press the **Copy raw file** button (two squares, top right of the file).
   2. In Supabase, in the left menu, open **SQL Editor**, then **New query**. Paste, and press **Run**.
   3. It should say **Success. No rows returned**. Run it **only once**.
4. **Let people sign up without an email check.** Supabase's free email only reaches your own
   address, so client confirmation emails would never arrive.
   Left menu: **Authentication → Sign In / Providers → Email**, turn **Confirm email** OFF, and press **Save**.
5. **Copy three keys.** Left menu: **Project Settings → API Keys**. Keep this tab open for Part B.
   - **Project URL:** shown on **Project Settings → Data API**, or under the **Connect** button at the top. It looks like `https://abcd1234.supabase.co`.
   - **Publishable key:** starts with `sb_publishable_`. If you only see "anon public", use that one.
   - **Secret key:** starts with `sb_secret_`. If you only see "service_role", use that one. **Never share this key.**

## Part B: Cloudflare (the website)

1. Go to **dash.cloudflare.com** and sign up (free).
2. Left menu: **Compute (Workers) → Workers & Pages → Create → Import a repository**.
   Connect GitHub when it asks, and pick **vinod-3d-architecture**.
3. Fill in the form:
   - **Project name:** `vinod-constructions` (exactly this)
   - **Build command:** `npm run build`
   - **Deploy command:** `npx wrangler deploy`
   - Open **Advanced settings → Build variables** and add these two (copied from Part A, step 5):

     | Name                            | Value           |
     | ------------------------------- | --------------- |
     | `VITE_SUPABASE_URL`             | Project URL     |
     | `VITE_SUPABASE_PUBLISHABLE_KEY` | Publishable key |
4. Press **Deploy** and wait 2 to 4 minutes. When it finishes, Cloudflare shows your site address,
   like `https://vinod-constructions.<your-name>.workers.dev`. Copy it.
5. **Add the server keys.** Open the project, then **Settings → Variables and Secrets → Add**.
   Choose type **Secret** for each one:

   | Name                        | Value                                                                   |
   | --------------------------- | ----------------------------------------------------------------------- |
   | `SUPABASE_URL`              | Project URL                                                             |
   | `SUPABASE_PUBLISHABLE_KEY`  | Publishable key                                                         |
   | `SUPABASE_SERVICE_ROLE_KEY` | Secret key                                                              |
   | `PUBLIC_SITE_URL`           | your site address from step 4 (no `/` at the end)                       |
   | `GEMINI_API_KEY`            | optional: the free Google AI key (see `docs/automation/free-ai-key.md`) |

   Press **Deploy** (or **Save and deploy**) after adding them.

## Part C: Connect the two

In Supabase, left menu **Authentication → URL Configuration**:

- **Site URL:** your site address from Part B, step 4.
- **Redirect URLs → Add URL:** the same address followed by `/**`, for example
  `https://vinod-constructions.<your-name>.workers.dev/**`.
- Press **Save**.

## Part D: Become the admin

**Do this right away, before anyone else signs up.** The first account made on the new site
becomes the admin automatically. Everyone after that is a normal client.

1. Open your site address followed by `/auth`.
2. Press **Need an account? Sign up**, and use your own name, phone, email and a new password.
3. You're signed in. Open `/admin`: the dashboard opens.

---

## Later, only if you want them

- **WhatsApp automations:** add the same WhatsApp keys as before (`WHATSAPP_TOKEN`,
  `WHATSAPP_PHONE_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`) in Cloudflare
  **Settings → Variables and Secrets**. In the Meta app, change the webhook address to
  `<your site>/api/webhooks/whatsapp`.
- **Timed messages every 10 minutes:** follow `docs/automation/free-scheduler.md`, using the new site address.
- **"Continue with Google" button:** it's hidden for now because Google sign-in needs its own setup in
  Google Cloud. To turn it on later, set up Google in Supabase (**Authentication → Sign In /
  Providers → Google**), then add the build variable `VITE_GOOGLE_SIGNIN` = `on` in Cloudflare and redeploy.
- **Your own domain** (like `vinodconstructions.in`): Cloudflare project, then **Settings → Domains & Routes → Add**.
  Afterwards, update `PUBLIC_SITE_URL` and the Supabase URLs in Part C to the new domain.

## Good to know

- **Supabase free projects go to sleep after 7 days with no visitors.** You'll get an email.
  Open the Supabase dashboard and press **Restore**. Nothing is lost.
- Every new change pushed to GitHub rebuilds the site on Cloudflare by itself in a few minutes.
- If the database setup ever changes, regenerate the SQL with `node tools/build-supabase-setup.mjs`.
  A test checks that this file is up to date.
