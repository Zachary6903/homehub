# Setting up the iPad wall display

Target: iPad 6th generation (2018) on iPadOS 17 with Safari, mounted landscape (1024×768 points).

> **Not yet verified on real hardware.** HomeHub is built for Safari 15+ and was tested in a desktop browser at 1024×768, but not on an actual iPad. Please run through the checklist at the end and note anything that misbehaves.

## 1. Pair the display (once)

1. On a computer, sign in as an admin and open **Admin → Displays → Pair a display**. Name it (e.g. "Kitchen") and click **Get pairing code**.
2. On the iPad, open Safari and go to `http://<truenas-ip>:8088/display`.
3. Choose **Wall display**, type the 6-digit code, then tap **Pair display**. The code works once and expires after 15 minutes.

The iPad now has its own long-lived display session, no one's password. An admin can revoke it at any time under Admin → Displays.

## 2. Make it full screen

1. In Safari, tap **Share → Add to Home Screen**, then **Add**.
2. Open HomeHub from the new Home Screen icon. It runs full screen without Safari's address bar.
3. If the icon asks you to pair again, pair once more inside the Home Screen app. iPadOS keeps Home Screen apps' storage separate from Safari's.

## 3. Keep the screen on and locked to HomeHub

- **Settings → Display & Brightness → Auto-Lock → Never** (keep the iPad plugged in).
- **Settings → Accessibility → Guided Access → On**, and set a passcode. Open HomeHub, then triple-click the Home button and tap **Start**. This stops anyone leaving the app. Triple-click and enter the passcode to exit.
- Optional: **Settings → Accessibility → Guided Access → Display Auto-Lock → Never**.
- Optional: lower **Settings → Display & Brightness** at night. HomeHub's night mode dims what it draws, but it can't control the backlight.

## 4. Sound

Safari doesn't allow web pages to play sound until someone touches the screen. After the display loads, tap anywhere once; the timer page shows a reminder until you do. Timer alarms and event reminders play **only while HomeHub is open and the screen is on**. iPadOS doesn't let web apps ring in the background or while the iPad is asleep, so HomeHub doesn't claim to.

## 5. Display settings

Tap **Settings** on the display, then unlock with an adult's PIN (set PINs in Admin → Family):
- Theme: auto/light/dark, style (Classic, Minimal, Colorful, Seasonal), accent color, background.
- Dashboard layout, and which sections appear in the menu.
- Screensaver: photo frame, clock or nothing, after 2–30 minutes idle; which album.
- Night mode: dim the screen between set times.

The unlock lasts 10 minutes, or tap **Unlocked** in the menu to lock it again right away.

## Hardware checklist (please report results)

- [ ] Pairing works, and the session survives closing and reopening the Home Screen app
- [ ] Dashboard fits the screen in landscape without cutting off the menu; portrait scrolls
- [ ] Touch: buttons respond on the first tap; scrolling lists and the week view is smooth
- [ ] Timer alarm sounds after one tap on the screen
- [ ] Screensaver starts after the idle time and photos cross-fade smoothly
- [ ] Night dim turns on and off at the configured times
- [ ] Wi-Fi off/on: the "Offline" pill appears and data comes back on reconnect
- [ ] Battery/heat after 24 hours plugged in
