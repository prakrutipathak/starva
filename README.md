# Starva Living — PG Management

## Quick start

1. **Install dependencies** (in this folder):
   ```bash
   npm install
   ```

2. **Configure Supabase** — copy `.env.example` to `.env` (already set if using the bundled project).

3. **Create database tables** (required once):
   - Open the Supabase SQL Editor: `https://supabase.com/dashboard/project/<YOUR_PROJECT_REF>/sql/new`
   - Paste and run the full contents of `supabase/schema.sql`
   - **For notifications:** also run `supabase/migrations/20260523_notifications.sql` (or notifications use temporary storage until you do)

   Or, with your Postgres connection string in `.env`:
   ```bash
   DATABASE_URL=postgresql://postgres.[ref]:[password]@... npm run db:setup
   ```

4. **Check database** (optional):
   ```bash
   npm run db:check
   ```

5. **Run the app**:
   ```bash
   npm run dev
   ```

## Android APK (separate folder)

The native Android project is in the sibling folder **`../app`** (not inside this repo’s web app):

```powershell
cd "..\app"
npm.cmd install
npm.cmd run apk:debug
```

See `../app/README.md` for details.

## Default logins (after schema)

The seed accounts are **admin** (owner) and **cook** (cook). Their passwords are
whatever you set in `supabase/schema.sql` before running it (the committed file
ships placeholders — `CHANGE_ME_OWNER` / `CHANGE_ME_COOK`). Set real passwords
there first, or change them later in **Settings → Owner/Cook Password**.

> The actual passwords for this deployment are kept out of git — see
> `CREDENTIALS.local.md` (git-ignored, created locally).

Tenant accounts are created by the owner in **Tenants**.

## What was fixed

- Passwords hashed (bcrypt); login via secure RPC (no password in API responses)
- Supabase tables, views, RLS, audit log
- Room overbooking on tenant edit
- Rent reminders on dashboard (`reminder_days` setting)
- Tenant meal toggle **today only**
- Block AC/fine apply on verified rent
- UPI pay link on tenant rent screen
- Tenant password change in profile
- Login rate limiting, Enter to submit, Esc to close modals
- Env-based config (no hardcoded keys in source)

## SMS reminders (required for tenant alerts)

All owner reminders (custom message, rent bill on generate, rent pending) are sent as **text messages** to each tenant’s mobile number on file.

1. **Tenant phones** — Add a valid 10-digit Indian mobile in **Tenants** (required when adding/editing).

2. **Deploy Edge Function** (once per Supabase project):
   ```bash
   npx supabase functions deploy send-sms --project-ref YOUR_PROJECT_REF
   ```

3. **Set secrets** in Supabase → Edge Functions → `send-sms` → Secrets:
   - `SMS_PROVIDER` = `twilio` | `msg91` | `fast2sms`
   - **Twilio:** `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`
   - **MSG91:** `MSG91_AUTH_KEY`, `MSG91_SENDER_ID` (optional `MSG91_TEMPLATE_ID`)
   - **Fast2SMS:** `FAST2SMS_API_KEY`

4. In-app **message history** (tenant bell) is a log only; delivery is via SMS.

See `supabase/functions/send-sms/index.ts` for provider details.

## Build for production

```bash
npm run build
npm run preview
```
