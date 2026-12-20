# ROCK CHAT Web

Premium responsive messaging UI starter for the ROCK CHAT ecosystem.

## Current milestone

This repository contains a responsive Next.js chat-dashboard prototype with:
- Desktop three-column messaging layout
- Mobile conversation navigation
- Searchable conversation list
- Local message composer and in-memory message state
- Contact details panel
- Premium dark visual system

**Important:** This is a UI prototype, not a production messaging service. Messages are held in browser memory and are not synchronized or persisted. Authentication, Firestore, Storage, push notifications, calls, and end-to-end encryption are not implemented yet.

## Requirements

- Node.js 20.9+
- npm

## Run locally

```bash
npm install
npm run dev
```

Open http://localhost:3000.

## Build

```bash
npm run build
```

## GitHub

Create or use the `rockchat` repository and push this project.

## Vercel

Import the GitHub repository into Vercel. Framework preset: Next.js. Build command: `npm run build`.

## Firebase next milestone

1. Create a Firebase Web App in the existing ROCK CHAT Firebase project.
2. Add its public web configuration to Vercel environment variables using `.env.example`.
3. Implement Firebase Auth (Google provider) and Firestore repositories.
4. Add Firestore Security Rules before enabling real user data.
5. Add Storage rules before accepting uploads.

Never put Firebase Admin credentials or service-account private keys in browser environment variables.

## Phase 1
Email login/sign-up, profiles/contacts, DM rooms, settings/privacy, block, delete own messages. Publish updated firestore.rules in Firebase Console after merge. See docs-PHASES.md for Storage/FCM/Android/CI blockers.
