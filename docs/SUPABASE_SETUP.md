# StashBook Supabase Setup & Deployment Guide

This guide details how to configure, link, and deploy the complete StashBook backend to your remote Supabase project.

---

## 1. Required Environment Configuration (`.env.supabase`)

Create or update `.env.supabase` in your project root with the 5 required connection values:

```bash
SUPABASE_PROJECT_REF=
SUPABASE_URL=
SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
SUPABASE_DB_URL=
```

### Where to Obtain These Values from the Supabase Dashboard

Log in to [Supabase Dashboard](https://supabase.com/dashboard) and select your new project:

1. **`SUPABASE_PROJECT_REF`**:
   - Go to **Project Settings** (gear icon at bottom left) -> **General**.
   - Under **General settings**, copy **Reference ID** (e.g., `nrtpgyuubffjksyqcvvd`).

2. **`SUPABASE_URL`**:
   - Go to **Project Settings** -> **API**.
   - Under **Project URL**, copy the URL (e.g., `https://nrtpgyuubffjksyqcvvd.supabase.co`).

3. **`SUPABASE_ANON_KEY`**:
   - Go to **Project Settings** -> **API**.
   - Under **Project API keys**, copy the `anon` `public` key.

4. **`SUPABASE_SERVICE_ROLE_KEY`**:
   - Go to **Project Settings** -> **API**.
   - Under **Project API keys**, reveal and copy the `service_role` `secret` key.
   - *Security Note*: Never expose this key in client-side code or git.

5. **`SUPABASE_DB_URL`**:
   - Go to **Project Settings** -> **Database**.
   - Under **Connection string**, select **URI** (or **Session pooler** if IPv4 only).
   - Replace `[YOUR-PASSWORD]` with the database password you chose when creating the project:
     `postgresql://postgres:[YOUR-PASSWORD]@db.[PROJECT-REF].supabase.co:5432/postgres`

---

## 2. Supabase CLI Authentication & Linking

### A. Authenticate CLI
Run in PowerShell:
```powershell
npx supabase login
```
*A browser window will open asking you to authorize the Supabase CLI. Click **Confirm**.*
Alternatively, you can generate a Personal Access Token from **Account -> Access Tokens** and pass it via:
```powershell
$env:SUPABASE_ACCESS_TOKEN="your_personal_access_token"
```

### B. Link Remote Project
```powershell
npx supabase link --project-ref <YOUR_PROJECT_REF>
```
*Enter your database password when prompted.*

---

## 3. Apply Schema, RLS & Storage Migrations

Apply all 3 migrations directly to your remote empty project:
```powershell
npx supabase db push
```

This applies:
- `20260911000001_schema_and_rls.sql`: Creates all 23 application tables, indexes, constraints, and Row Level Security (RLS) policies isolating tenant data by `public.get_user_business_id()`.
- `20260911000002_auth_sync_trigger.sql`: Creates automatic synchronization trigger from `auth.users` to `public.users`.
- `20260911000003_storage_buckets.sql`: Creates `stashbook-assets` storage bucket with business-path RLS.

---

## 4. Deploy Edge Functions & Secrets

### A. Set Edge Function Secrets
Set your payment, communication, and webhook secrets on the remote Supabase project:
```powershell
npx supabase secrets set RAZORPAY_KEY_ID="rzp_test_..." RAZORPAY_KEY_SECRET="..." RAZORPAY_WEBHOOK_SECRET="..." CASHFREE_APP_ID="..." CASHFREE_SECRET_KEY="..." CASHFREE_WEBHOOK_SECRET="..." WHATSAPP_API_TOKEN="..." WHATSAPP_PHONE_NUMBER_ID="..." RESEND_API_KEY="..." SENDER_EMAIL="billing@stashbook.io"
```

### B. Deploy Edge Functions
Deploy all 6 business functions:
```powershell
npx supabase functions deploy payments
npx supabase functions deploy webhooks
npx supabase functions deploy communications
npx supabase functions deploy public-quotations
npx supabase functions deploy sequence
npx supabase functions deploy sync
```

---

## 5. Frontend Configuration

Update `public/js/supabase-config.js` or set environment variables:
- `STASHBOOK_SUPABASE_URL`: Your remote project URL.
- `STASHBOOK_SUPABASE_ANON_KEY`: Your remote public anon key.

For local frontend development against remote Supabase:
```powershell
node server.js
```
The app will connect directly to Supabase Auth and remote PostgreSQL without touching Render or the local database.
