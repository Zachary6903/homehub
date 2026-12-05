# Connecting calendars

There are two places to connect calendars:

- **Settings → My calendars** (any adult or admin): connect **your own** calendar. Sign in to HomeHub on your own phone or computer first; this option isn't offered on shared wall displays, so calendar passwords and sign-ins are never typed on the family screen. When you connect, choose who sees the event details: **Everyone**, **Others see "Busy"**, or **Only me**. The calendars belong to you (they show in your color), and only you and HomeHub administrators can change or disconnect them.
- **Admin → Calendars → Add calendar** (admins): connect household calendars such as a shared family calendar, school or sports. Admins also see everyone's own connections here and can fix or remove them.

You can connect as many accounts as you like.

Google and Outlook sign-in need a one-time setup by an admin first (see below). Until then, adults see "Your HomeHub administrator needs to set this up first" for those two. iCloud, CalDAV and ICS links work straight away.

| Provider | How HomeHub signs in | Two-way? | One-time setup |
|---|---|---|---|
| Google Calendar | Google's own sign-in page (OAuth with PKCE) | Yes | Create a free Google OAuth client (about 10 minutes) |
| Outlook.com / Microsoft 365 | Microsoft's own sign-in page using a short code (device code flow) | Yes | Create a free Azure app registration (about 5 minutes) |
| iCloud | Apple ID + **app-specific password** | Yes | Generate an app-specific password |
| Other CalDAV (Nextcloud, Fastmail, Synology, Radicale…) | Username + password or app password | Yes | None |
| ICS / webcal link | The secret link | Read-only | None |

HomeHub never needs your calendars to be made public. Passwords, links and tokens are stored **encrypted** on your server (AES-256-GCM, with the key in `config/secret.key`) and never sent to the displays.

## How syncing works

- Each account is checked every 10 minutes (sooner after you change something), from 90 days ago to about 13 months ahead.
- Unchanged calendars are skipped cheaply (CalDAV ctag, ICS ETag/Last-Modified).
- If a provider is down, HomeHub retries with growing delays. If the provider rejects the sign-in, the account shows **Needs sign-in**: click **Reconnect**.
- Events created in HomeHub on a connected calendar are written to that provider and appear on everyone's phones.
- Editing repeating events:
  - Google and Microsoft: change "this event" or the whole series (series edits change the title, description and location).
  - iCloud/CalDAV: HomeHub can create repeating events, but existing repeating series can only be changed in the original app.
- Assigning family members to an event is HomeHub-only information, so it also works on read-only calendars.

## Google Calendar

You create your own OAuth "client" so the connection belongs to you, not to a third party. It's free.

1. Go to https://console.cloud.google.com and create a project (e.g. "HomeHub").
2. **APIs & Services → Library**: search for **Google Calendar API** and click **Enable**.
3. **Google Auth Platform** (formerly "OAuth consent screen"):
   - **Branding**: app name "HomeHub" and your email.
   - **Audience**: User type **External**. Under **Test users**, add the Google account of every family member who will connect.
   - **Data access**: add the scope `https://www.googleapis.com/auth/calendar`.
4. **Clients → Create client** → Application type **Desktop app**. Copy the **Client ID** and **Client secret**.
5. In HomeHub: **Admin → Calendars → Google / Microsoft setup**. Paste both values and keep **Desktop app (copy-paste)** selected (redirect `http://127.0.0.1`). Save.
6. **Add calendar → Google Calendar → Continue to Google**:
   1. Click **Open Google sign-in**, choose the account and allow calendar access. Google warns that the app isn't verified; that's expected for your own private client, so continue.
   2. Google then opens a page at `http://127.0.0.1/?state=…&code=…` that **won't load**. That's expected.
   3. Copy that whole address from the address bar, paste it into HomeHub and click **Finish**.

**Important: Testing mode expires sign-ins weekly.** While your Google project is in **Testing**, Google expires refresh tokens after 7 days, and the account will show *Needs sign-in*. To avoid that, go to **Audience** and click **Publish app**. You don't need Google's verification for a private family app: users just see the "unverified app" warning when connecting, and it's limited to 100 users.

*Alternative:* if HomeHub has an HTTPS address (for example via Tailscale Serve), create a **Web application** client instead, with redirect URI `https://<your-homehub-address>/api/oauth/google/callback`, and choose **Web app (HTTPS only)** in HomeHub. Google then sends you straight back to HomeHub with no copy-paste.

## Outlook.com / Microsoft 365

1. Go to https://entra.microsoft.com (or portal.azure.com) → **App registrations → New registration**.
   - Name: HomeHub
   - Supported account types: **Accounts in any organizational directory and personal Microsoft accounts**
   - Redirect URI: leave empty
2. **Authentication → Advanced settings → Allow public client flows → Yes**, then Save.
3. **API permissions → Add a permission → Microsoft Graph → Delegated**: add `Calendars.ReadWrite` and `offline_access` (`User.Read` is already there).
4. **Overview**: copy the **Application (client) ID**.
5. In HomeHub: **Admin → Calendars → Google / Microsoft setup**. Paste the ID. Tenant: `common` (works for personal and work accounts), `consumers` (personal only) or your organization's tenant ID. Save.
6. **Add calendar → Outlook / Microsoft 365 → Get sign-in code**. On any device, open the link shown (microsoft.com/devicelogin), enter the code and sign in. HomeHub finishes automatically.

Work or school accounts may need an IT administrator to approve the app.

## iCloud

Apple doesn't offer OAuth for calendars, so HomeHub uses CalDAV with an **app-specific password**. This is a separate password that can only access iCloud data like calendars and that you can revoke at any time. Never use your main Apple ID password.

1. Go to https://account.apple.com → **Sign-In and Security → App-Specific Passwords** (two-factor authentication must be on).
2. Create one named "HomeHub". It looks like `abcd-efgh-ijkl-mnop`.
3. In HomeHub: **Add calendar → iCloud Calendar**. Enter your Apple ID email and the app-specific password **directly in the HomeHub form**. Don't send it in chat or email.

If you later revoke it, the account shows *Needs sign-in*: click **Reconnect** and enter a new one.

## Other CalDAV servers

Use **Add calendar → Other CalDAV server** with the server's CalDAV address, for example:
- Nextcloud: `https://cloud.example.com/remote.php/dav`
- Fastmail: `https://caldav.fastmail.com/dav/` (use an app password)
- Synology Calendar: `https://<nas>:5001/caldav/`

Servers on your home network work too.

## ICS links (school, sports, holidays)

**Add calendar → Calendar link (ICS)**, then paste an `https://` or `webcal://` link. These calendars are read-only. Private links (for example Google's "secret address in iCal format") are stored encrypted, but anyone who has the link can read that calendar. Prefer a real two-way connection for personal calendars.

## Privacy options per calendar

Click a calendar in Admin → Calendars:

| Setting | Effect |
|---|---|
| **Everyone** | All family members and displays see full details |
| **Others see "Busy"** | Chosen people see details; everyone else and all wall displays see a "Busy" block |
| **Only chosen people** | Hidden entirely from everyone else and from wall displays |
| **Hide on these displays** | Remove the calendar from specific displays (e.g. work calendar off the kitchen iPad) |
| **Show in HomeHub** | Turn a calendar off without disconnecting the account |

Masking happens on the server; hidden details are never sent to the browser.
