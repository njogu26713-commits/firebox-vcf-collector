# Deploying Firebox on Vercel

This repository is configured for Vercel as a Vite frontend plus one Express Vercel Function.

## Vercel project settings

Import the repository into Vercel with the repository root as the project root. The checked-in `vercel.json` supplies the build command and frontend output directory, so no custom framework override is required.

Add these environment variables in the Vercel project settings for Preview and Production:

- `MONGODB_URI`: the MongoDB connection string.
- `SESSION_SECRET`: a long random value used to sign session cookies.
- `NODE_ENV`: `production`.
- `ALLOWED_ORIGINS`: optional; set this when the API is called from additional origins, as a comma-separated list. The production dashboard origin (`https://vcf.firebox.live`) is already allowlisted by the API.
- `SMTP_USER`: Gmail address used to send completion alerts.
- `SMTP_PASS`: Gmail App Password (not the regular Google account password). Create one in Google Account security after enabling 2-Step Verification; store it only in Vercel Environment Variables. Do not commit it or paste it into source code.
- `SMTP_HOST`: optional; defaults to `smtp.gmail.com`.
- `SMTP_PORT`: optional; defaults to `465` (implicit TLS).
- `SMTP_SECURE`: optional; defaults to `true` for port `465` and `false` otherwise.
- `SMTP_FROM`: optional; defaults to `SMTP_USER`.
- `SMTP_FROM_NAME`: optional; defaults to `Firebox VCF Collector`.
- `RESEND_API_KEY`: optional Resend API key. When set, Firebox sends through the Resend HTTPS API instead of SMTP.
- `RESEND_FROM`: required with `RESEND_API_KEY`; a sender address on a domain verified in Resend, for example `Firebox VCF <alerts@mail.yourdomain.com>`.
Vercel supplies the public URL and does not require a manually configured `PORT`.

## Runtime layout

- `artifacts/firebox-dashboard/dist/public` is the Vite build output served by Vercel's CDN.
- `api/index.ts` is the single serverless entrypoint for the Express API.
- `/api/*` requests are routed to the Express app.
- Other routes fall back to `index.html` for the client-side SPA router.

The MongoDB connection is cached across warm function invocations to avoid opening a new connection for every request.

## Deploy

Connect the GitHub repository at [vercel.com/new](https://vercel.com/new), add the environment variables, and deploy. After deployment, test the site and an API route such as `/api/auth/me`.
