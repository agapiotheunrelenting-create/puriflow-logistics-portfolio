# Puriflow Logistics: the Driver App

The delivery and field-service app for Puriflow, a water purification and bottled-water business in Gauteng, South
Africa. Drivers run their route from a phone, technicians work their job cards, and management assigns the work and
sees it done. It keeps working offline and reports back to Puriflow Ops.

> **Portfolio copy:** the code as it runs, with demo staff, customers and vehicles. Tests, internal documents and
> history are not included.

## What it does

- **Drivers:** the day's run sheet by area, deliveries with proof (signature, photos, bottles out and in), payments
  collected, fuel slips, delivery notes emailed to the customer, and a van count at day end.
- **Technicians:** job cards for installations and services, with parts, photos and the customer's sign-off; site
  surveys with a markup tool.
- **Management:** assigning work, warehouse counts, the workshop, team chat, procedures, training and password resets.
- **Sign-in:** login codes, passkeys (fingerprint or face) and approved devices.
- **Offline first:** actions queue on the phone and send when the signal returns; background location and push on
  Android.

## How it is built

React and Zustand with Leaflet maps (a PWA, wrapped for Android with Capacitor); a Node.js, Express and PostgreSQL API
(59 migrations) with Zod, JWT, bcrypt and WebAuthn; shared TypeScript rules in `packages/shared`. Orders arrive from
Puriflow Ops and outcomes return to it over signed webhooks.

## Run it locally

```bash
npm install
cp apps/api/.env.example apps/api/.env   # local PostgreSQL; change the placeholder secrets
npm run db:migrate && npm run db:seed    # demo data
npm run dev:api                          # then, in another terminal: npm run dev:web
```

Demo logins use the codes in `packages/shared/src/seed.ts` with the password `change-me-locally`.
