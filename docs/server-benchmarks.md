# RasenPlay Server Ranking (2026-11-26)

Measured on Windows with WebView2 and uBlock Origin Lite. See [Server Presets](server-presets.md) for the list format.

**Recommended order:** Vidy, Vidora, Rakan, Ryze, Vidrift, Naafiri.

| Server | Playback quality | Time to first frame |
|---|---|---|
| Vidy | 1080p on both titles | 2-6 s |
| Vidora | 1080p on both titles | 5-10 s |
| Rakan | 720p | 2.8-9.5 s |
| Ryze | 1080p on 2 of 3 titles | 5.7-24.4 s |
| Vidrift | 480p movie / 720p TV | ~2 s |
| Naafiri | 1080p | 22.8-28.3 s |

Vidy, Vidora, and Vidrift timings came from muted browser probing. Their playback quality was verified in the app. Rakan, Ryze, and Naafiri timings came from the in-app race.

- **Other working servers:** VidNest (3-6 s in browser probing), Bard (17.5-27.6 s), Xayah (24.3-30.7 s), and Ekko (27.5-29.2 s). AnyEmbed uses `?s={season}&e={episode}` for TV.
- **Manual playback:** Click Play for 2Embed. MultiEmbed also requires selecting an inner server.
- **Race settings (applied in RasenPlay):** RasenPlay caps concurrent auto-race probes to `RACE_MAX_SERVERS` (6 servers) and uses a `RACE_TIMEOUT_MS` (12 s) initial race window with early completion once all probed servers report.
