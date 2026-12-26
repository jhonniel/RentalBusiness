# Deployment

The application deploys to **Vercel** as a Nuxt 3 / Nitro app. Data, auth, and storage run on **Supabase**. Email uses **Resend SMTP and/or Gmail SMTP** (`EMAIL_PROVIDER=auto|resend|gmail`).

Server functions run in Vercel region `icn1` (Seoul), set in `vercel.json`, because the Supabase project is in AWS `ap-northeast-2` (Seoul). Keep the two regions together: every page makes several database calls, and a far-away function region (such as the default `iad1`, US East) adds about 200 ms to each one.

## Environments

| Name | Purpose |
| --- | --- |
| Local | `.env` on the developer machine |
| Preview | Vercel preview deployments |
| Production | Vercel production + production Supabase project |

Never point a local or preview app at production service-role keys unless that is an explicit, temporary operations task.

## Required environment variables

Copy `.env.example`. Set these in the Vercel project settings:

**Public**

- `NUXT_PUBLIC_SITE_URL` (production: `https://jryrentals.online`, no trailing slash, no `www`)
- `NUXT_PUBLIC_GOOGLE_SITE_VERIFICATION` / `NUXT_PUBLIC_BING_SITE_VERIFICATION` (optional ownership codes from Google Search Console and Bing Webmaster Tools; public)
- `NUXT_PUBLIC_SUPABASE_URL`
- `NUXT_PUBLIC_SUPABASE_ANON_KEY`
- `NUXT_PUBLIC_SUPABASE_KEY` (same value; used by `@nuxtjs/supabase`)

**Server only**

- `SUPABASE_SERVICE_ROLE_KEY` / `NUXT_SUPABASE_SERVICE_ROLE_KEY`
- `EMAIL_PROVIDER` / `NUXT_EMAIL_PROVIDER` (`auto` preferred; or force `resend` / `gmail`)
- `RESEND_API_KEY` / `NUXT_RESEND_API_KEY` (Resend API key; used as the Resend SMTP password)
- `SMTP_USER` / `SMTP_PASS` (Gmail address + App Password when using Gmail)
- `SMTP_FROM` / `NUXT_SMTP_FROM` (default `JRY Rentals <noreply@jryrentals.online>`; domain must be verified in Resend)
- `SMTP_HOST` / `SMTP_PORT` (optional overrides; defaults depend on the active provider)
- `PAYMENT_PROVIDER_KEY` / `NUXT_PAYMENT_PROVIDER_KEY`
- `PAYMENT_WEBHOOK_SECRET` / `NUXT_PAYMENT_WEBHOOK_SECRET`
- `CRON_SECRET` / `NUXT_CRON_SECRET`
- `GROQ_API_KEY` / `NUXT_GROQ_API_KEY` (optional free Groq key; maintenance chat uses business knowledge without it)
- `GROQ_BASE_URL` / `GROQ_MODEL` (optional; defaults to Groq `openai/gpt-oss-20b`)

## Local

```bash
cp .env.example .env
npm install
npm run dev
```

Replace placeholder Supabase values before using authentication. Apply every file in `supabase/migrations/` in timestamp order. Run `supabase/seed.sql` only in development.

## Vercel

1. Import the Git repository.
2. Framework preset: Nuxt.
3. Node.js 20.19+ or 22.12+.
4. Add environment variables for preview and production.
5. Deploy.

`vercel.json` sets security headers and two daily cron paths (`/api/cron/daily` and `/api/cron/expire-pending`). Hobby rejects hourly cron expressions. Recurring expenses run on Cloudflare instead (see Cron). Vercel auto-detects Nuxt 3.

Terms, Privacy, and Cookie Policy text live in `supabase/terms-jry-v1.txt`, `supabase/privacy-jry-v1.txt`, and `supabase/cookies-jry-v1.txt`. Nitro bundles those files from an absolute project path so `/api/terms/current`, `/api/privacy/current`, and `/api/cookie-policy/current` work on Vercel. Do not rely on `process.cwd()` at runtime.

Add every required variable in **Project → Settings → Environment Variables** for Production and Preview, then redeploy. `GET /api/health` reports `ready: false` until Supabase, service-role, cron, webhook, and SMTP values are present. Missing `NUXT_PUBLIC_SUPABASE_URL` / `NUXT_PUBLIC_SUPABASE_KEY` makes `@nuxtjs/supabase` throw on every SSR refresh (`Your project's URL and Key are required`). The app now boots with a rejected placeholder so the storefront still renders; catalog and sign-in stay unavailable until the real keys are set.

## Supabase

Apply all files in `supabase/migrations/` in order. Development seed: `supabase/seed.sql`. Archive of stale draft and pending bookings needs `20261223180000_rental_archive_stale.sql` pasted in the Supabase SQL editor. Scheduled daily sales need `20261223190000_product_daily_sales.sql`. Each daily sale badge needs `20261224160000_product_daily_sale_badge.sql`. Binding two add-ons into one rentable group needs `20261224170000_addon_bindings.sql`. Customer referral invites need `20261225150000_customer_referrals.sql`. Profile avatar choices need `20261225160000_profile_avatars.sql`. Unique invite codes need `20261225170000_unique_invite_codes.sql`. The accumulating referral wallet needs `20261225180000_referral_wallet.sql`.

Product photos, payment QR images, maintenance images, add-on reference images, and identity documents are uploaded through APIs into Supabase Storage (S3). The server compresses accepted images to JPEG with `sharp` before the object is written. Identity documents are also checked for blur; a photo that is too soft is rejected and is not stored. The Government ID camera also looks for a card in the frame, fills that card with a light blue 75% opacity shape on the live preview as the ID moves or tilts, opens the live camera in a larger modal on web, and opens a larger preview modal as soon as the ID or selfie photo is taken, including when a missing or blurry ID must be retaken before upload. Admin **Show details** reads the government ID on the server; apply `supabase/migrations/20261226120000_identity_details.sql` before that panel can save the reading. Do not commit catalog photos to `public/`. Serve public files from the `product-images`, `payment-qr-images`, `maintenance-images`, and `addon-images` buckets. Profile avatars are chosen in the app and are not uploaded.

Add these Auth redirect URLs:

- `http://localhost:3000/confirm`
- `{NUXT_PUBLIC_SITE_URL}/confirm`

### Google sign-in

Enable the Google provider in Supabase Authentication. Create an OAuth client in Google Cloud (Web application) and set:

- Authorized JavaScript origins: `http://localhost:3000` and `{NUXT_PUBLIC_SITE_URL}`
- Authorized redirect URIs: `https://<project-ref>.supabase.co/auth/v1/callback`

Paste the Google Client ID and Client Secret into the Supabase Google provider. Do not put those secrets in Nuxt or the browser. The app sends users to Google, then back to `/confirm` on the current origin.

Google sign-in also needs these dashboard values or the button will fail even when the app is correct:

1. Supabase → Authentication → Providers → Google: enabled, with the Google Client ID and Client Secret.
2. Supabase → Authentication → URL Configuration → Redirect URLs:
   - `http://localhost:3000/confirm`
   - `https://jryrentals.online/confirm`
   - `https://jryrentals.vercel.app/confirm` (older address; it redirects to the main domain)
3. Google Cloud OAuth client (Web application):
   - Authorized JavaScript origins: `http://localhost:3000`, `https://jryrentals.online`, and `https://jryrentals.vercel.app`
   - Authorized redirect URI: `https://msmlarhbkhtkuripjpvl.supabase.co/auth/v1/callback`

`/confirm` is client-only so the Google PKCE code is exchanged in the browser, not during SSR.

Apply migrations with the Supabase CLI or SQL editor against the matching project. Do not edit production schemas by hand. Do not seed production.

## Domain and search engines

The main address is `https://jryrentals.online`. `jryrentals.vercel.app` redirects to it in the Vercel dashboard, and `vercel.json` redirects `www.jryrentals.online` to it.

1. Vercel → Settings → Environment Variables (Production): set `NUXT_PUBLIC_SITE_URL=https://jryrentals.online`, then redeploy. Search tags, `robots.txt`, and the sitemap already use the main domain without this, but links in emails, QR pages, and auth redirects read this value.
2. Supabase → Authentication → URL Configuration: set the Site URL to `https://jryrentals.online` and keep `https://jryrentals.online/confirm` in Redirect URLs.
3. Google Search Console: add `jryrentals.online` as a property. Verify it with the DNS record Google gives, or put the code from the "HTML tag" option in `NUXT_PUBLIC_GOOGLE_SITE_VERIFICATION` and redeploy. Then submit `https://jryrentals.online/sitemap.xml` under Sitemaps.
4. Bing Webmaster Tools: import the site from Search Console, or set `NUXT_PUBLIC_BING_SITE_VERIFICATION`.
5. After a deploy, check `https://jryrentals.online/robots.txt` ends with `Sitemap: https://jryrentals.online/sitemap.xml`, and that `https://www.jryrentals.online/` answers with a redirect to the main domain.

## Email SMTP (Resend and Gmail)

You can configure **both** providers. When both are ready, the app **tries Resend first and fails over to Gmail** if Resend errors:

| `EMAIL_PROVIDER` | Behavior |
| --- | --- |
| `auto` (default) | Resend first when configured, then Gmail failover; Gmail-only if Resend is missing |
| `resend` | Resend first; still fails over to Gmail when Gmail is also configured |
| `gmail` | Gmail only (no Resend attempt) |

**Resend:** create an API key in the [Resend dashboard](https://resend.com/api-keys). Set `RESEND_API_KEY` and a verified `SMTP_FROM`. Defaults are `smtp.resend.com:465` with username `resend`.

**Gmail:** set `SMTP_USER`, `SMTP_PASS` (App Password), and `SMTP_FROM`. Defaults are `smtp.gmail.com:587`.

Receipt confirmations, signup confirmation, reminders, and waiver invites go through the active SMTP path. Failed sends are stored on `email_logs` and do not undo a paid payment or issued receipt.

Signup confirmation mail is sent by the Nuxt API (not by Supabase Auth). Password-reset mail is still sent by Supabase Auth — point Custom SMTP at Resend or Gmail in the Supabase dashboard if you want those on the same provider. Keep `http://localhost:3000/confirm` and `{NUXT_PUBLIC_SITE_URL}/confirm` in the Auth redirect allow list.

## Payments

The webhook URL is `{NUXT_PUBLIC_SITE_URL}/api/payments/webhook`. Send `x-lumen-payment-signature: sha256=<hmac-hex>` over the raw JSON body.

Customers pay by sending the rental total to the active bank or QR methods published in Admin → Payments. Those details come from `/api/payment-methods`. Do not send customers to `/payments/sandbox`. Set `PAYMENT_WEBHOOK_SECRET` before calling the webhook. `PAYMENT_PROVIDER` and `PAYMENT_PROVIDER_KEY` stay available for a future live adapter.

## Cron

`vercel.json` schedules two paths (Hobby limit):

- `/api/cron/daily` at `0 16 * * *` (midnight `Asia/Manila`, UTC+8) — keep Supabase awake every 3 days, expire unconfirmed requests, reminders, overdue, and a weekly SQL backup emailed to `jryrentals@gmail.com`
- `/api/cron/expire-pending` at `0 4 * * *` (noon `Asia/Manila`) — `draft` or `pending` requests older than 24 hours become archived and cancelled

Recurring expenses are **not** in the Vercel daily job. A Cloudflare Worker runs them (see below).

The individual `/api/cron/*` paths stay available for manual runs.

Vercel sends `Authorization: Bearer $CRON_SECRET`. Local, manual, and Cloudflare runs use the same header (or `x-cron-secret`). Missing or placeholder secrets return 503. Wrong secrets return 401. Jobs are idempotent and use the service-role client.

### Cloudflare cron (recurring expenses)

`cloudflare/recurring-expenses/` is a small Cloudflare Worker with a Cron Trigger at `0 16 * * *` (Cloudflare cron is UTC, so this is midnight `Asia/Manila`, the same time as before). Each run sends `POST {SITE_URL}/api/cron/recurring-expenses` with `Authorization: Bearer <CRON_SECRET>`. It tries up to 3 times when the site is busy or unreachable (waiting 5 s, then 10 s) and fails the run in Cloudflare's logs if it still did not work. It does not retry a wrong secret (401) or a site that is not set up (503). The Worker has no database access; what is due and what gets posted is decided by the app, and posting the same date twice is blocked by `unique(recurring_expense_id, occurs_on)`.

Deploy (once, from your computer; needs a free Cloudflare account):

```bash
cd cloudflare/recurring-expenses
npx wrangler@4 login
npx wrangler@4 secret put CRON_SECRET   # paste the same value as CRON_SECRET in Vercel
npx wrangler@4 deploy
```

- `SITE_URL` is a public setting in `cloudflare/recurring-expenses/wrangler.toml` (`https://jryrentals.online`). Change it there if the site address changes, then deploy again.
- The secret lives only in Cloudflare (`wrangler secret put`), never in `wrangler.toml` or in Git. If you rotate `CRON_SECRET` in Vercel, run `secret put` again with the new value.
- Check it: Cloudflare dashboard → Workers & Pages → `jry-recurring-expenses` → Settings → Trigger Events should list `0 16 * * *`; Logs show `Recurring expenses posted` after each run. To try it right away, run `npx wrangler@4 dev --test-scheduled`, then open `http://localhost:8787/__scheduled?cron=0+16+*+*+*` (it calls the live site with your secret, so only do it when you mean to post due expenses). Admins can also press **Post due** on Admin → Expenses at any time.
- Deploy the Worker **before** this change reaches production. Until it is deployed, nothing posts recurring expenses automatically (the Vercel daily job no longer does). Running the Worker and the old Vercel job together would be harmless (the same date is never posted twice), but the Vercel job no longer runs them.

## Health

`GET /api/health` should return `status: ok` after each deploy. Treat `ready: true` as the production readiness check: Supabase, service-role, cron, webhook, and email SMTP secrets must be set and must not contain `placeholder`. The `resendConfigured` flag is true when the active provider (Resend and/or Gmail) is fully configured.

Vercel also sends HSTS and the shared security headers. The Nitro app adds CSP, `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, and `Permissions-Policy` on every response.

## Checks before promoting a phase

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm audit --omit=dev
```
