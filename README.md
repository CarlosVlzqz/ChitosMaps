# Chitos Maps

See [Phase 1 setup](PHASE1.md) for optional MongoDB Atlas storage, the Android and iOS build steps, and device checks. Background monitoring is pending.

Angular and Leaflet in web/, NestJS in api/. Use Node 22.12+ on the Node 22 line and npm. Run from the repository root. Set TRIP_A and TRIP_B in your backend environment to different random device codes from your password manager (16–128 letters, digits, underscores or hyphens).

```sh
npm install
npm test
npm run dev
```

Open http://localhost:4200 in two tabs and enter a different code in each. Keep the codes private and reuse the same environment variables after restarts. Each code represents one person. Anyone with a code can edit the shared list and see the other person's shared location. Codes stay in session storage until exit or tab closure.

## Two phones

Run `npm run build && npm start` with those variables set. Nest serves the built app and API on 127.0.0.1 port 3000. Put an HTTPS reverse proxy on the same host and open its URL on both phones. For example, with Caddy and a domain pointing to your server, replace the hostname in this Caddyfile.

```
map.example.org {
  reverse_proxy 127.0.0.1:3000
}
```

Use one server process for sharing. Keep api/data/places.json on persistent storage when using the default JSON backend. Pins opens around your location and the three closest saved places. Mexico City is the fallback when GPS is unavailable. Location sharing with your partner starts only when you enable it in Find. OpenStreetMap tiles require internet access and the tile provider receives requests for the viewed area.

## Try it

1. Search by name or address and select a result, enter coordinates such as `19.4326, -99.1332`, hold or right-click the map, or choose **Pin center**. Adjust the name and tap the map to move the preview. Save and check the other tab after its next place sync (up to about one minute while visible). Swipe up on the panel handle to see all pins. Tap a pin to center it or × to remove it for both devices.

   Saved pin matching and coordinate parsing run locally. Submitting a text search sends the query and GPS position (or map center) rounded to one decimal degree to the public Photon service at photon.komoot.io. This service may rate-limit requests. Map tiles load separately from OpenStreetMap.

2. Select a destination and the default 500 m radius. Turn on the alarm and grant GPS access. In browser location simulation, start outside the circle and move inside. Expect a repeating tone and full-screen alert. Dismiss it, move beyond 600 m and return to test rearming. Starting inside also triggers an alert. Vibration depends on device support.
3. Enable sharing on A. Select Partner on B to center on A. Stop sharing and check B after the next poll. Closing A without stopping leaves the last fix available for up to a minute after measurement. No location history is stored. Updates depend on browser GPS events, so even stationary devices can appear offline.

This is a foreground web app. Keep the screen awake, tab visible and audio enabled. GPS errors, tunnels, fast travel and suspended tabs can cause missed alerts. It cannot locate an offline phone or use a crowdsourced tracker network. Reliable locked-screen operation would require native mobile background location and notification support.

## Train alarm

Save a station pin. Use **Test alarm** to check sound and vibration without GPS, then dismiss it. Select one station and a radius, then tap **Start alarm**. For faster trains consider 3–5 km. Allow location access. You can leave sharing off. The selection is cached locally. Reloading stops monitoring until you start it again.

The app requests a screen wake lock where supported. Keep the tab visible and check the GPS status. Only reported positions up to 30 seconds old count. A train may cross the entire zone between readings. Dismissal silences the current alert while monitoring continues. Stop the alarm to change destinations. Removing a selected station stops monitoring.
