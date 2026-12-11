# HomeHub for Windows

HomeHub for Windows is HomeHub as a normal Windows program. There's no server or NAS to set up. Everything runs on the PC and is kept on the PC, and it works without an internet connection.

## Install

1. Download `HomeHub-Setup-<version>.exe` and run it.
2. Windows may show **"Windows protected your PC"**. The installer isn't code-signed, because a signing certificate costs money. Click **More info › Run anyway**.
3. Pick where to install it. The default is your user folder, so no administrator rights are needed.
4. HomeHub opens on the setup screen. The setup code is filled in for you. Enter your household name, your name and an administrator password.

## Everyday use

- **Closing the window doesn't quit HomeHub.** It keeps running in the tray, next to the clock, so timers, reminders and other devices keep working. When a timer finishes or a reminder is due, the window comes back to the front.
- Right-click the HomeHub tray icon for these options:
  - **Open HomeHub** and **Full screen**. You can also press F11 for full screen, which suits a kitchen PC or a touch-screen monitor.
  - **Let other devices on this network connect**: see below.
  - **Start HomeHub when I sign in to Windows**: starts it hidden in the tray.
  - **Open data folder (backups)**.
  - **Quit HomeHub**.

## Using it from phones, tablets and a wall iPad

By default, only this PC can open HomeHub. To use it from other devices in the house:

1. Right-click the tray icon and choose **Let other devices on this network connect**. Confirm.
2. If Windows asks about the firewall, allow HomeHub on **Private networks** only.
3. Choose **Address for other devices…** to get the address, for example `http://192.168.1.20:8088`. Open it on the phone, tablet or iPad.
4. Sign in with your HomeHub name and password. To set up a wall display, pair it in **Admin › Displays**.

Other devices only work while this PC is on and HomeHub is running. They need to be on the same Wi-Fi as the PC, but they don't need the internet. HomeHub can't be reached from the internet. Only turn this on for your home network, not public Wi-Fi.

## Offline

All of HomeHub runs offline: the calendar, tasks, chores, lists, meals, timers, photos, family and settings. The only things that need the internet are:

| Feature | What happens without the internet |
|---|---|
| Weather | Shows the last forecast it saved, then catches up when you're back online. |
| Google, Outlook, iCloud and other calendar subscriptions | Saved events still show. Under Calendars, the account says "Offline · will sync when connected". HomeHub checks every couple of minutes and catches up on its own. |
| Recipe import from a website | Not available offline. Typing a recipe in yourself works. |
| Connecting a new Google or Outlook account | Needs the internet while you sign in. |

## Where your data is

Everything is stored in `%APPDATA%\HomeHub\HomeHub data`. That includes the database, photos and the automatic nightly backups. **Uninstalling HomeHub keeps this folder.** Delete it yourself if you want to remove the data too.

To move HomeHub to another PC:

1. Make a backup in **Admin › Backups**.
2. Install HomeHub on the new PC and complete setup.
3. Restore the backup there.

## Compared with the TrueNAS version

It's the same HomeHub, with the same features, both running the same server code. Use the TrueNAS version if you want HomeHub available all the time without leaving a PC on. Use the Windows app if you don't have a server.

## iPhone

There's no iPhone app yet. An iPhone can use HomeHub in Safari, either from the Windows app with network sharing turned on, or from the TrueNAS install. Use **Share › Add to Home Screen** to get an app icon. A native iPhone app that works with no PC at all would need a Mac to build it and an Apple Developer account ($99/year).

## Building the installer (developers)

```
npm install
npm run desktop:dist
```

This builds the web app and the server, assembles `desktop/stage`, then writes `desktop/release/HomeHub-Setup-<version>.exe`. To run the app without installing it, use `npm run desktop:start`.

What was tested: the installer was built and installed on Windows 11, and setup completed in the installed app with the window's internet blocked. Closing the window kept HomeHub running in the background, and a finishing timer brought the window back.

What was not tested:
- The tray menu items, clicked by hand.
- Network sharing to a real phone or iPad.
- Unplugging the PC from the network entirely. The no-internet handling for calendar sync is covered by automated tests that simulate a failed connection.
