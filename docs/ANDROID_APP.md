# HomeHub for Android

The Android app opens the HomeHub in your home on an Android phone or tablet, full screen and without the browser's address bar. That HomeHub can be the Windows or Linux app with network sharing turned on, or a HomeHub server such as the TrueNAS install.

**It doesn't run HomeHub by itself.** Your family's calendar, lists and photos live on the computer or server running HomeHub, and the phone shows them over your home Wi-Fi. No internet is needed, just the same Wi-Fi as that computer, which has to be on.

## Install

1. On the phone, download `HomeHub-<version>.apk` from the release page.
2. Open it. Android asks you to allow installing apps from your browser or file manager: allow it for this install. You can turn it off again afterwards.
3. Open **HomeHub**. It looks for HomeHub on your Wi-Fi and connects by itself. If it finds more than one, tap yours. If it finds none, type the address shown by the desktop app's **Address for other devices…**, for example `192.168.1.20:8088`.
4. Sign in as a family member, or choose **Wall display** to pair it as a display.

## Using it

- **Back button:** goes back inside HomeHub. On HomeHub's first page it opens a small menu:
  - **Keep the screen on**, for a tablet on the wall.
  - **Choose a different HomeHub**.
  - **Close HomeHub**.
- **Photos:** photo upload uses Android's file picker.
- **Links to other websites** open in your normal browser.
- **Connecting your own Google or Outlook calendar:** do this in the phone's browser rather than in the app. Open HomeHub's address in the browser, sign in, then go to **Settings › My calendars**. The provider's sign-in page opens in the browser, and it has to come back to the same place.
- **Timers and reminders** only sound while the app is open on screen. Android pauses apps in the background, so HomeHub can't ring with the app closed.

## Updates

Install the newer APK over the old one; your sign-in is kept. Updates must be signed with the same key as the version you have, so always use the official APK from the releases page.

## What was tested

Installed on an LG Stylo 5 (Android 10). It found the HomeHub server on the Wi-Fi by itself and opened the sign-in page, and the back-button menu worked.

Not tested:
- Signing in, photo upload and display pairing inside the app.
- Other Android versions or tablets.

## Building (developers)

Needs JDK 17 and the Android SDK (platform 35). Put `sdk.dir=…` in `android/local.properties`. Signing uses `android/keystore.properties`, which isn't in git:

```
storeFile=C:/path/to/homehub-release.jks
storePassword=…
keyAlias=homehub
keyPassword=…
```

Then run `gradlew assembleRelease` in `android/`. The APK is written to `android/app/build/outputs/apk/release/`.
