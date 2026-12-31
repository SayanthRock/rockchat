# Google Analytics (free, privacy-safe)

ROCK CHAT can use Google Analytics 4 (GA4), which is free. It is **off by
default**: with no measurement ID configured, nothing is loaded and no data
is sent anywhere. No ID is hard-coded in this repo.

## Owner setup (one time, free, no card)

1. Go to https://analytics.google.com and create a free GA4 property for
   ROCK CHAT (Admin → Create → Property). If Google asks for payment/card,
   stop — GA4 itself is free.
2. In the property, add a **Web** data stream for
   `https://rockchat-sigma.vercel.app` (add `https://rockchat-app.vercel.app`
   too if you want both domains in one stream).
3. Copy the stream's **Measurement ID** (looks like `G-XXXXXXXXXX`).
   Never paste it in chat, code, or an issue.
4. In Vercel → the `rockchat` project → Settings → Environment Variables,
   add it for Production (and Preview if you want):
   - Name: `NEXT_PUBLIC_GA_MEASUREMENT_ID`
   - Value: your `G-...` measurement ID
5. Redeploy. Open the site, tap **Allow** on the analytics banner, then
   check GA4 → Reports → Realtime — your visit should appear within a
   minute or two. That phone/browser check is the real proof.

## Privacy rules built into the code

- **Opt-in only.** Google's script is not loaded until the visitor taps
  "Allow". Tapping "No thanks" is remembered and Google is never contacted.
- **Do Not Track / Global Privacy Control** visitors get no banner and no
  analytics at all.
- **Consent Mode v2:** ad storage, ad user data and ad personalisation stay
  denied; only analytics storage is granted after opt-in.
- **Google Signals and ad personalisation are off**, IPs are anonymised.
- **Sanitised page views only:** the pathname is sent, never the query
  string or hash (invite links/usernames can live there). No user id,
  email, chat, message, story, or profile data is ever sent.
- A "No thanks" is respected for 30 days, then the banner asks once more
  (older builds stored no date, so those visitors are asked again once).
  To change sooner, clear the site's data in the browser.
- **Counting needs Allow on that phone/browser.** A visit that never
  tapped Allow, tapped "No thanks", or sends Do Not Track / Global
  Privacy Control is not counted — Realtime showing zero for such a
  visit is expected, not a broken tag. In the Google Analytics app,
  also make sure the **current** ROCK CHAT property is selected, not an
  old/deleted one.

## Admin panel numbers (separate, owner setup)

The Admin panel's Google Analytics numbers use the GA Data API and need
their own free setup; the measurement ID above does not enable them.
Without it the panel honestly shows a setup message instead of numbers:

1. Create a Google Cloud service account (free, no card) and enable the
   Google Analytics Data API for its project.
2. In GA4 Admin → Property access management, add the service account
   email as **Viewer** on the ROCK CHAT property.
3. In Vercel env only (never chat/code) set `GA_PROPERTY_ID`,
   `GA_SERVICE_ACCOUNT_EMAIL` and `GA_SERVICE_ACCOUNT_PRIVATE_KEY`,
   then redeploy.

Because it is opt-in, GA numbers will undercount total visitors. That is
expected and honest — do not treat them as exact user counts.
