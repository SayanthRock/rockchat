# Free TURN relay (call NAT fix) — setup

ROCK CHAT calls try a direct connection first (free Cloudflare/Google
STUN). Some VPN / strict-NAT / CGNAT networks cannot connect directly;
those calls need a TURN relay. This setup is **free-only, no card**:

1. **ExpressTURN free — 1 TB/month** (primary)
2. **Metered Open Relay free — 20 GB/month, port 80/443 + TURNS** (fallback)
3. App-side hard caps: ExpressTURN 800 GB/month, Metered 15 GB/month,
   2 GB/user/day, plus an owner kill switch in `/admin-control`.
   Cap reached or relay OFF = STUN direct call only, with a Malayalam
   message. **Never add a card/PayPal** to either account — if signup
   asks for a card, stop and skip that provider. Quota ending must stop
   the relay, never create a bill. (Cloudflare Realtime TURN is not used:
   1,000 GB free, then $0.05/GB with no hard spending cap.)

Rough usage: voice ≈ 0.04 GB/hour relayed, relayed video ≈ 0.5–1.0 GB/hour
(adaptive, capped at 2.2 Mbps 1-1). Direct calls use no relay GB and may
run up to ~4.2 Mbps / 1080p on a good network.

## Owner steps (one time, ~10 minutes)

1. Create a free account at expressturn.com and a free Open Relay
   account at metered.ca/tools/openrelay. **Card ചോദിച്ചാൽ നിർത്തൂ.**
2. In Vercel → rockchat project → Settings → Environment Variables,
   add these **names** with the values from the provider dashboards
   (Production + Preview). Values go only in Vercel — never in chat,
   never in code, never `NEXT_PUBLIC_*`:

   ```
   EXPRESSTURN_URLS=turn:HOST:3478
   EXPRESSTURN_USERNAME=
   EXPRESSTURN_CREDENTIAL=
   METERED_TURN_URLS=turn:HOST:80,turn:HOST:443,turns:HOST:443
   METERED_TURN_USERNAME=
   METERED_TURN_CREDENTIAL=
   ```

   Optional cap overrides (GB): `TURN_EXPRESS_CAP_GB`,
   `TURN_METERED_CAP_GB`, `TURN_USER_DAY_CAP_GB`.
3. Publish the latest `firestore.rules` in Firebase Console
   (usage counters + Admin kill switch need it). Until then the relay
   stays OFF safely and calls use direct STUN only.
4. Redeploy on Vercel, then phone-test: voice + video call on Wi-Fi,
   mobile data, and VPN; group call; check `/admin-control` TURN usage.

## How it works

- `GET /api/ice-servers` — signed-in users only. Checks the Admin kill
  switch (`appConfig/public.turnEnabled`) and Firestore usage counters
  before handing out credentials. No credentials configured = STUN only.
- Clients report relay bytes from WebRTC `getStats()` into
  `turnUsage/{month}` and `turnUserUsage/{day}_{uid}` (rules bound each
  increment). Admin Control shows this month's GB and the kill switch.
- Adaptive quality (`lib/call-quality.ts`) protects the free quota:
  voice ≤ 96 kbps (64 group), relayed 1-1 video ≤ 2.2 Mbps, group video
  shares a ~2.4 Mbps uplink budget across peers. Direct (non-relay)
  1-1 video may ramp to ~4.2 Mbps / 1080p30 when the network is clean,
  and steps down fast on loss/jitter. Without TURN env vars set in
  Vercel, strict-NAT/CGNAT/VPN users get STUN-only calls that may fail
  or freeze — setting the six variables above is the single biggest
  call-quality fix available.
- Old `NEXT_PUBLIC_TURN_*` variables are no longer used (they exposed the
  credential in the client bundle) — delete them from Vercel if present.
- ExpressTURN free credentials are static: rotate them monthly in the
  provider dashboard + Vercel env if usage looks abused.
