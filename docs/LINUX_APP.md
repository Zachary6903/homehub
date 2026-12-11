# HomeHub for Linux

This is the same app as [HomeHub for Windows](WINDOWS_APP.md), built for 64-bit Linux (x86-64). It runs entirely on your computer and works offline. It can also share itself with phones and tablets on the same Wi-Fi. Everything in the Windows guide applies, apart from the points below.

## Install

Pick one:

- **Ubuntu, Debian, Mint, Pop!_OS:** download `homehub_<version>_amd64.deb`, then run:
  ```
  sudo apt install ./homehub_<version>_amd64.deb
  ```
  HomeHub then appears in your apps menu.
- **Any other distribution:** download `HomeHub-<version>-x86_64.AppImage`, make it executable (`chmod +x HomeHub-*.AppImage`), and run it. AppImages need FUSE 2. On Ubuntu 24.04 and newer that's `sudo apt install libfuse2t64`.

If the AppImage closes straight away with a message about the "SUID sandbox", your system blocks the sandbox AppImages normally use. This happens on Ubuntu 24.04 and newer. Use the .deb instead, which sets the sandbox up properly.

## Differences from Windows

- **Tray icon:** GNOME doesn't show tray icons unless the "AppIndicator" extension is installed, which Ubuntu includes. Without a tray icon, press **Alt** in the HomeHub window to show its menu. It has the same choices as the tray menu, including **Quit HomeHub**. Closing the window keeps HomeHub running. Open it again from your apps menu.
- **Start when I log in** adds HomeHub to `~/.config/autostart`.
- **Your data** is kept in `~/.config/HomeHub/HomeHub data`.
- **Firewall:** most desktop distributions don't block incoming connections. If `ufw` is turned on, allow HomeHub's port so other devices can connect, for example `sudo ufw allow from 192.168.0.0/16 to any port 8088 proto tcp`.
- **Photos** are resized with the WebAssembly build of the image library. The native one crashes inside the app on Linux. Uploading is a little slower, but there's no other difference.

## What was tested

- Built in Ubuntu 26.04 under WSL 2 on Windows 11, from the unpacked package.
- The app started, its window loaded the setup page with the code filled in, and setup completed.
- Signing in worked, and an uploaded photo was resized into full-size and thumbnail copies.

Not tested:
- Installing the .deb with `apt`, or running the AppImage file itself.
- A real Linux desktop: GNOME or KDE tray behaviour, and autostart.
- Sharing to other devices.

## Building (developers)

Build on Linux or in WSL, so that npm installs the Linux versions of the native packages:

```
npm ci
npm run desktop:dist:linux
```

The packages are written to `desktop/release/`.
