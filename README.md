# Puriflow Logistics: the Driver App

The delivery and field-service app for Puriflow, a water purification and bottled-water business in Gauteng, South
Africa. Drivers run their delivery route from a phone; technicians work their job cards; management assigns work and
sees it happen. It works offline on the road and reports back to Puriflow Operations (the back office).

> **Portfolio copy.** This repository is a snapshot of the code for sharing. Real staff, customer and vehicle details
> are replaced with demo values, and the test suite, internal documents and history are not included. The live system
> is deployed from a private repository.

## What it does

- **Drivers:** a run sheet for the day by route area, customer cards with balances and bottles, fulfilment with
  proof of delivery (signature, photos, counts of bottles out and in), payments collected, fuel slips, delivery notes
  emailed to the customer, and a van count at the end of the day.
- **Technicians:** job cards for installations and services, with parts used, photos, notes and a customer sign-off;
  site surveys with a markup tool.
- **Management:** assigning orders to drivers and technicians, warehouse counts, the workshop, team chat, standard
  operating procedures, training and staff undertakings, and resetting passwords.
- **Sign-in:** login codes with passwords, passkeys (fingerprint or face, WebAuthn), and devices approved by
  management.
- **Works offline:** queued actions are kept on the phone (IndexedDB) and sent when the signal returns; background
  location and web push on Android.
- **Integration:** orders arrive from Puriflow Operations and every outcome goes back to it, signed both ways
  (HMAC webhooks and callbacks).

## How it is built

| Part | Technology |
|---|---|
| `apps/web` | React, React Router, Zustand, Leaflet maps, a PWA; wrapped for Android with Capacitor (`apps/android`) |
| `apps/api` | Node.js, Express, PostgreSQL (59 migrations), Zod validation, JWT sessions, bcrypt, WebAuthn passkeys, Nodemailer and IMAP, web push |
| `packages/shared` | Types and rules shared by the app and the API, and demo seed data |

The Android build is signed in GitHub Actions (`.github/workflows`), with the signing keys held as repository secrets.

## Running it locally

```bash
npm install
cp apps/api/.env.example apps/api/.env   # a local PostgreSQL; change the placeholder secrets
npm run db:migrate && npm run db:seed    # demo areas, vehicles, staff and customers
npm run dev:api                          # the API
npm run dev:web                          # the app, in another terminal
```

The demo logins use the login codes in `packages/shared/src/seed.ts` with the password `change-me-locally`, or a
`SEED_PW_<LOGIN_CODE>` variable when one is set.
