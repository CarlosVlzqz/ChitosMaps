# Phase 1 setup and acceptance

This phase prepares both mobile targets and the saved-place backend. Location sharing and alarms still require the app to be visible. The native plugin currently supplies storage. The foreground GPS adapter uses Capacitor Geolocation. Background monitoring, native alarm delivery and reboot recovery belong to Phase 2.

## MongoDB Atlas

The API keeps using the original JSON file when `MONGODB_URI` is **unset**. A configured but unavailable Atlas deployment returns an error for saved places. The API never silently writes to a different store. The location routes use memory only and the two existing server-side device codes remain required.

1. Create a free Atlas cluster and a database user with read/write access limited to the `chitos` database. Restrict network access to the backend's egress address. The phones only contact the HTTPS API.
2. Install the driver on the backend and compile the API from the repository root.

   ```sh
   npm --prefix api/atlas install
   npm run build -w api
   ```

3. Set `MONGODB_URI` through the backend's secret configuration. Use Atlas's Node.js SRV URI and default TLS validation. Keep it out of Angular, Capacitor, shell history and logs. Deploy `api/atlas` with `api/dist` and install its dependencies.
   Run `npm --prefix api/atlas run check` in that environment. This verifies read access to `chitos.places` without fetching pins, printing credentials or modifying data. Write access is checked separately during the device test.
4. For an existing JSON deployment, stop place writes, back up the private JSON file, and run the following **once** in the configured backend environment before switching traffic.

   ```sh
   npm --prefix api/atlas run import-places
   ```

   This reads `api/data/places.json`, validates the entire list, and inserts missing IDs into `chitos.places`. It preserves names, coordinates and original IDs and leaves existing Atlas documents untouched. Skip the import for a new installation. Repeat only to recover an interrupted cutover, since a later import could reintroduce intentionally deleted places.
5. Start the API with the same two device codes and verify both accounts see the expected places. Check creation and deletion with a disposable pin. Retain the backup privately. The old JSON file no longer receives writes after cutover.

The client checks place revisions on resume, after mutations, and about once a minute while visible. A matching revision omits the list from the response. Nest still reads the small collection to calculate the revision. Partner-only requests skip place storage entirely. A private API reverse proxy should avoid logging authorization headers, request bodies, and query strings.

## Android first

Android sync requires Node 22.12+ and the workspace and mobile packages. You can prepare the project while Android Studio downloads. Building the APK requires the Android SDK and JDK 21. Xcode is optional until iOS development starts. The separate `mobile` package targets Capacitor 8. Its first installation and the Atlas driver installation require registry access. Review exact resolved versions and retain generated lockfiles for subsequent builds.

Run these from the repository root after installing the root workspace packages. Set `CHITOS_API_ORIGIN` to the public HTTPS origin of your Nest server without a path or trailing slash. This is public build configuration. Never put an authentication code or a database URI here.

```sh
npm --prefix mobile install
CHITOS_API_ORIGIN=https://map.example.org npm --prefix mobile run sync
```

Replace the example domain with the HTTPS host reachable from your phone. Sync builds a separate Angular bundle in `mobile/dist/browser`, creates the Android project if missing, disables Android app backups and runs `cap sync android`. Re-run sync when web assets, the API origin or plugin dependencies change. Confirm that Capacitor discovers Geolocation, LocalNotifications and ChitosStorage during sync.

Once Android Studio is installed, run `npm --prefix mobile run android` to open the generated project.

## Signing and optional iOS setup

- **Android** — Use a physical device with USB debugging for testing. Use Android Studio's signed APK workflow for private releases. Keep the signing key and passwords outside this repository and back them up securely for future updates.
- **iOS** — After installing full Xcode, use `CHITOS_API_ORIGIN=https://map.example.org npm --prefix mobile run sync -- ios` with your API origin, then `npm --prefix mobile run ios`. Use `-- all` to sync both targets together. Select a Personal Team in Xcode, enable automatic signing and use a connected iPhone with Developer Mode enabled. If the proposed identifier `app.chitos.maps` is unavailable, choose a unique identifier before first sync. Free provisioning requires periodic re-signing. No paid membership is assumed.

Native credentials are scoped to the API origin. Android protects local data with an Android Keystore key. iOS keeps the device code in Keychain and the cache in protected, backup-excluded app files. Access after reboot may require the first device unlock. The browser retains credentials and cached places only for that tab session. It needs connectivity to load the app shell initially. A cached device can read previously synchronized pins while offline until logout or an online authentication rejection.

## Acceptance checks on each physical device

- Sign in separately on Android and iOS. Relaunch and verify session restoration. Confirm location sharing starts off. Check that the built application uses the intended HTTPS backend.
- Verify location denial, approximate location where available, precise access, notifications denied and notifications allowed. Recheck after changing permissions in Settings. No background permission should be required for this phase.
- Check one destination and a radius of 500 m, 3 km or 5 km. Restart offline and verify the saved selection, cached list and local search. Monitoring should say it is off. The app must prevent offline edits and never replay them.
- Reconnect and verify the latest list, including a deletion by the other user. Confirm that partner positions are absent after an offline relaunch. Sign out and restart offline. Check that neither places nor the device code return.
- Check the foreground map, explicit Photon search, tap-to-move draft, recenter, test alarm, sharing and stop controls. No physical or visual checks are implied by a successful TypeScript build.

## Next phase decisions

- One selected destination per device. Keep the 500 m default and offer larger train radii. At 300 km/h a direct approach covers 3 km in 36 seconds and 5 km in 60 seconds. Tunnels, update latency and the distance from tracks to the pin can affect the warning.
- Restore only explicitly enabled sharing and active alarms after app or device restart when permitted. Stopping or signing out must cancel restoration. Never store location history. Require truthful status when recovery is blocked by device settings, OS termination, first unlock or permissions.
- Validate locked screens, minimization, another foreground app, overnight stationary and moving sessions, power saving, signal loss, stale and inaccurate fixes, high-speed crossings, termination, reboot, permissions, silent mode and Do Not Disturb on both phones before redesign work.
- Keep OpenStreetMap initially. Use dark appearance for the later UI work. Omit visited status and offline editing. Keep the web version functional in the foreground.
