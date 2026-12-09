# Privacy

Last updated: 9 December 2026

RasenPlay has no analytics or telemetry of its own, and the maintainers receive no data from the app. Accounts are
run by the admin of the server you sign in to. That server handles sign-in, account details and the shared video
server presets your admin sets; it never receives your Trakt tokens, watch history, cache or personal preferences.

## Stored on your PC

| Data | Where | Removed by |
|---|---|---|
| RasenPlay account session token | Windows Credential Manager (private app storage on mobile) | Signing out |
| Cached account details, the server address and the shared video server presets | `account.json` in the app's data folder | Replaced at your next sign-in or server change; removed by uninstalling with app data removed |
| Trakt sign-in tokens, one pair per account | Windows Credential Manager | Disconnecting Trakt |
| Copy of your Trakt library | `users/<account-id>/library.json` in the app's data folder | Disconnecting Trakt |
| Your default server and other preferences | The app's local storage, scoped per account | Uninstalling with app data removed |
| Recently played list and progress | A per-account local database, `users/<account-id>/rasenplay.sqlite3` | **Settings > Saved on this PC**, or uninstalling with app data removed |
| Saved TMDB and Trakt responses | The same local database | Disconnecting Trakt removes your Trakt data. **Clear cache** removes everything |
| Copy of your Trakt watch history and ratings, used to work out your stats and streak on your PC | The same local database | Disconnecting Trakt, or uninstalling with app data removed |

Data that belonged to the single-user version of RasenPlay, in the old global files, is left untouched and unused.

## Stored on your account server

Your admin's account server keeps your username, display name, profile picture choice, role, active state, sign-in
times and a password hash (never the password itself). It is used only to sign in and manage accounts. It also keeps
the shared video server presets your admin sets, which every account reads. Deactivating an account stops sign-in but
leaves the data on your PC in place.

## Sent to other services

- **Your account server** receives your sign-in, account details, and profile, password or shared video server changes.
- **TMDB** receives requests for movie and TV information.
- **Trakt** receives your requests and any watchlist, list or history changes you make, once you connect it.
- **Nanocrowd** receives requests for vibes, similar titles and audience ratings.
- **MDBList**, only if you add your own API key, receives TMDB ids for the ratings it returns.
- **YouTube** loads in an embedded player when you play a trailer or video, and can see your IP address and whatever else a website normally sees.
- **Video servers your admin sets** load in an embedded player and can see your IP address and whatever else a website normally sees.
- **Sites you open from links**, such as IMDb or YouTube, open in your default browser.

Each service handles your data under its own privacy policy.

## Website

The RasenPlay website uses no cookies or analytics. Cloudflare hosts it and may process standard request data, such as IP addresses, to deliver and protect the site. Downloads come from GitHub.

## Contact

Privacy questions can be raised through [GitHub Issues](https://github.com/MdRasen/RasenPlay/issues).
