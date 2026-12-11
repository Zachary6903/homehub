# HomeHub on iPhone and iPad

There's no iPhone app to download, and one can't be added to the releases:

- An iPhone app can only be built on a Mac with Xcode.
- It has to be signed with an Apple Developer account, which costs $99 a year.
- iPhones only install apps from the App Store or TestFlight, not from a file downloaded from GitHub.

What works today, with nothing to install:

1. Run HomeHub somewhere in your home: the Windows or Linux app with **Let other devices on this network connect** turned on, or a HomeHub server.
2. On the iPhone, open Safari and go to HomeHub's address, for example `http://192.168.1.20:8088`.
3. Tap **Share › Add to Home Screen**. HomeHub gets its own icon and opens full screen like an app.

This is how the wall iPad works too. See [IPAD_SETUP.md](IPAD_SETUP.md).

A native iPhone app, or one that runs HomeHub on the phone with no computer at all, is listed in [ROADMAP.md](ROADMAP.md). It would need a Mac and an Apple Developer account.
