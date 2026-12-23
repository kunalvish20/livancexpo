# Livance: start here

Project credit · Rahul G

## 1. Database: one file, one run

1. Supabase > Database > Backups: take a backup if this project already has data.
2. Supabase > SQL Editor > New query. Paste all of `sql/LIVANCE_COMPLETE.sql` and press Run.
3. The result says "Livance is ready".

An existing Livance database keeps its bookings, customers, prices and admins. The file is safe to run again, and if any step fails nothing is changed. On an empty project it also adds three administrator emails, shown inside the file. Change them there before running if needed.

## 2. Settings

Copy `.env.example` to `.env.local` and fill it in. Never share or commit `.env.local`.

`KYC_DATA_KEY` encrypts saved identity details. Create it once, use the same value everywhere, and keep a safe copy. Without it saved details can never be opened again.

    node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"

## 3. Run on Windows

Install Node 22 or 24, then in this folder:

    npm ci
    npm run check:env
    npm run dev

Or double-click START-WINDOWS.cmd. Open http://localhost:5173. `npm run check:db` checks the database without changing it.

The supplied example settings are for a local trial: every payment is a REAL ₹1 with no automatic refund, identity checks and signing use the Digio sandbox, and nothing is reserved.

## 4. What the customer does

| Service | Steps |
| --- | --- |
| Meeting room `/book` | Form → payment → sign in |
| Day pass `/book?type=day_pass` | Form → payment → sign in |
| Virtual office `/virtual-office/checkout` | Form → payment → Aadhaar and PAN check → review and sign agreement → sign in |
| Dedicated desk `/dedicated-seats/checkout` | Form → payment → Aadhaar and PAN check → review and sign agreement → sign in |

The customer must sign in with the same email used for the booking.

## 5. Where the admin sees everything

Admin > Clients & KYC lists every client with the stage they have reached. Open a client for contact details, PAN, Aadhaar (last 4 digits), address, documents, payment and timeline. Receipts and agreements open from Livance. Aadhaar and PAN files are fetched from Digio when you open them, are not stored on this server, and may need the Media API to be enabled on your Digio account. Every time details are opened it is recorded.

## 6. Go live

Set these on the hosting account (for example Vercel > Settings > Environment Variables), then deploy.

| Setting | Value |
| --- | --- |
| `PUBLIC_SITE_URL` | `https://livance.co.in` |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | From Supabase |
| `RAZORPAY_MODE` | `live` |
| `CHECKOUT_AMOUNT_INR` | Leave out, so regular prices are charged |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | Live keys |
| `RAZORPAY_WEBHOOK_SECRET` | Same secret as the webhook in Razorpay. Webhook URL: `https://livance.co.in/api/v2/checkout/webhook`, event `payment.captured` |
| `DIGIO_ENV` | `production` |
| `DIGIO_CLIENT_ID`, `DIGIO_CLIENT_SECRET`, `DIGIO_KYC_TEMPLATE` | Production values from Digio |
| `DIGIO_AGREEMENT_LEGAL_APPROVED` | `true`, only after your lawyer approves the agreements |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `EMAIL_FROM` | Your sending mailbox |
| `DESK_MONTHLY_INR_GURUGRAM`, `DESK_MONTHLY_INR_GHITORNI` | Monthly price of one desk |
| `DESK_CAPACITY_GURUGRAM`, `DESK_CAPACITY_GHITORNI` | Desks available |
| `CRON_SECRET` | Random text, 24 characters or more |
| `KYC_DATA_KEY` | From step 2 |

Virtual offices and dedicated desks also need your lawyer-approved agreement PDFs in Supabase > Storage > `livance-signed-agreements` > `templates`: `v1.pdf` (virtual office) and `desk-v1.pdf` (dedicated desk). Without them a paid customer cannot sign.

Do not set the `DIGIO_SANDBOX_*` or `LOCAL_RECEIPT_WORKER` values on the live server. Before announcing, make one real booking of each kind and check it in the admin.

### Test on a Vercel link first

Real ₹1 payments with the Digio sandbox work on a `.vercel.app` address. Test orders go to separate trial tables, no booking is reserved, and the site refuses to sell if a custom domain is connected.

- `PUBLIC_SITE_URL` is the exact test address, for example `https://your-project.vercel.app`, with no path after it.
- `CHECKOUT_AMOUNT_INR=1`, `ALLOW_HOSTED_ONE_RUPEE=true`, `RAZORPAY_MODE=live` with the live keys.
- `DIGIO_ENV=sandbox`, the sandbox `DIGIO_CLIENT_ID` and `DIGIO_CLIENT_SECRET`, `DIGIO_SANDBOX_TEMPLATE=DIGILOCKER_AADHAAR_PAN`.
- The Supabase, SMTP, `RAZORPAY_WEBHOOK_SECRET`, `KYC_DATA_KEY` and `CRON_SECRET` values. Leave out `LOCAL_RECEIPT_WORKER`.
- In Supabase > Authentication > URL Configuration, add the test address to the redirect URLs. In Razorpay, add a webhook for `https://your-project.vercel.app/api/v2/checkout/webhook`, event `payment.captured`.

Every test payment is real and is not refunded automatically. Share the test address only with your team.

To move to livance.co.in: use the production settings in the table above, change `PUBLIC_SITE_URL`, delete `CHECKOUT_AMOUNT_INR` and `ALLOW_HOSTED_ONE_RUPEE`, update the Supabase address and Razorpay webhook, redeploy, then connect the domain.

## 7. If something stops

- `KYC-ORDER`, `KYC-LOOKUP`, `KYC-RESERVE` are database steps. `DIGIO-START` is the call to Digio. After a timeout, check the status before starting again.
- Keep the onboarding tab or the private link from the receipt. An order ID alone does not restore access. Do not pay twice.
- Test Digio without paying at http://localhost:5173/test-check.
- Sample prices for sandbox agreements are in `content/sandbox-terms.json`; the wording is in `client/src/data/virtual-office-docs.json`. Consent letters, electricity bills and tax receipts need the original issued documents and are never created by the sandbox.
