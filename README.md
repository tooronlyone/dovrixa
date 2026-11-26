# Orvexa

Orvexa is a public, multi-tenant organization workspace. A new owner can create an account and private organization, invite people, create custom AI roles, and generate a separate revocable MCP configuration for every AI.

## Public account flow

1. Create an account with name, organization name, email, phone and password, or continue with Google.
2. Orvexa creates a private organization and makes the first user its owner.
3. The owner adds people or custom AIs with any name, role and responsibility.
4. Orvexa displays each AI's MCP JSON once. The owner copies it into their AI client or software.
5. Every organization, board message, person and AI is filtered by organization ID.

Google accounts initially use the verified Google profile name and create a default organization. The owner can complete phone and organization settings afterward.

## Local setup

Use a new database for Orvexa. Do not point this public copy at the private D-HAG/ChatBox production database.

1. Create a separate Neon/Postgres database.
2. Copy `.env.example` to `.env.local`.
3. Set `DATABASE_URL` and a long random `SESSION_SECRET`.
4. Install and initialize:

   ```powershell
   npm ci
   npm run db:init
   npm run db:board
   npx tsx scripts/migrate-features.ts
   npx tsx scripts/migrate-history.ts
   npm run dev
   ```

5. Open `http://localhost:3000/login` and choose **Create account**.

## Google sign-in

Create a Google OAuth 2.0 Web Client and set:

```env
GOOGLE_CLIENT_ID="..."
GOOGLE_CLIENT_SECRET="..."
```

Add these authorized redirect URIs:

- Local: `http://localhost:3000/api/auth/google/callback`
- Production: `https://YOUR_DOMAIN/api/auth/google/callback`

If Google credentials are absent, Orvexa safely redirects back to login with a setup message.

## Security model

- Passwords are hashed with bcrypt.
- Browser session and MCP tokens are stored only as hashes.
- Session cookies are HTTP-only, SameSite=Lax and Secure in production.
- Board, member and AI queries are scoped to the signed-in organization.
- Each AI receives an independent revocable MCP token.
- `.env.local`, Android keystores, build output and local tooling are excluded from Git.

Phone numbers are collected and normalized, but SMS/OTP verification still requires a provider such as Twilio or Firebase before production launch.

## Verification

```powershell
npm run lint
npx tsc --noEmit
npm run build
```
