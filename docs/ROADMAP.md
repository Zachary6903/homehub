# Roadmap and known limitations

## Not yet verified

These parts are written and covered by automated tests where possible. They have **not** been checked in the real environment yet:

- **The rest of the iPad checklist.** On the wall iPad, pairing, the dashboard fit, touch input and the timer alarm sound have been checked. The remaining items in [IPAD_SETUP.md](IPAD_SETUP.md) haven't been checked yet: screensaver, night dimming, photo frame and long-running stability.
- **Live calendar accounts.** The Google, Microsoft, iCloud and CalDAV connectors are written against each provider's documented API but haven't been run against a real account, and there are no automated tests for them yet. Automated tests cover ICS parsing and recurrence, local calendars and privacy masking.
- **Home Assistant.** The integration hasn't been run against a real Home Assistant server and has no automated tests yet.

## Known limitations

- **No background alarms.** Timers and event reminders ring only while HomeHub is open on screen. iPadOS doesn't let web apps play sounds or show notifications in the background. The UI says this.
- **Google projects in *Testing* mode** issue refresh tokens that expire after 7 days, so you'd have to reconnect every week. Publish the OAuth app (it can stay unverified for personal use) to avoid this. See [CALENDAR_SETUP.md](CALENDAR_SETUP.md).
- **Repeating events from iCloud/CalDAV** can't be edited from HomeHub. Single events and Google/Microsoft series can. Edit those series in their original app.
- **HEIC photos** may fail to import, depending on the variant. Use *Most Compatible* on the iPhone, or JPEG.
- **Offline edits aren't queued.** When the server can't be reached, the display keeps showing the last known data, but changes fail until it's back.
- **One household per install.**
- **No push notifications to phones.** Use the calendar provider's own reminders. HomeHub passes reminder times on to connected calendars.
- **Recipe import** reads schema.org `Recipe` data. Sites without it can't be imported automatically; add those recipes by hand.

## Possible next steps

1. Verify on a real iPad and fix anything Safari-specific.
2. Build and run the image on TrueNAS, then connect real calendar accounts.
3. Queue offline changes and send them when the connection returns.
4. Web Push notifications for phones that install HomeHub (iOS 16.4+ Home Screen apps), so reminders can arrive in the background.
5. Optional CalDAV series editing (RRULE with EXDATE/RECURRENCE-ID write-back).
6. Read-only import from a photo library folder on a schedule, instead of only on demand.
7. More dashboard widgets, such as transit times and a package tracker, if a no-account data source is available.
8. A native iPhone app, or a standalone Android app that runs HomeHub on the phone with no computer. iPhone needs a Mac and an Apple Developer account; standalone Android needs the server and its database and photo libraries running on Android.
9. Code-signing for the Windows installer, so SmartScreen does not warn (needs a paid certificate).
