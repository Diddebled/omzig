# Omzig switch

A password-protected page on Vercel (https://omzig-control.vercel.app) that turns Omzig on the laptop on and off.

- The page stores the switch position in Upstash Redis. It never talks to the laptop.
- `scripts/control-agent.ts` runs on the laptop. Every 5 s it reports whether Omzig is running and reads the switch, then starts or stops `nub run dev` in the tmux session `dev`. While Omzig should be on it holds `caffeinate -i`, and after `CONTROL_IDLE_HOURS` (default 3) with no open connections it turns Omzig off and flips the switch.
- A macOS LaunchAgent (`~/Library/LaunchAgents/com.omzig.control-agent.plist`) starts the agent at login. Its log is `~/Library/Logs/omzig-control-agent.log`.

## Settings

Vercel project `omzig-control` (root directory `control`), production env:

| Name | What |
|---|---|
| `CONTROL_PASSWORD` | The page password. 5 wrong tries lock sign-in for a minute. |
| `SESSION_SECRET` | Signs the 30-day sign-in cookie. Changing it signs everyone out. |
| `AGENT_KEY` | Shared with the laptop as `CONTROL_AGENT_KEY` in `.env`. |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | Set by the Upstash integration. |

Laptop `.env`: `CONTROL_URL`, `CONTROL_AGENT_KEY`, `CONTROL_IDLE_HOURS`. The agent also reads `OMZIG_DIR` (the checkout to run, default this repo) and `CONTROL_TMUX_SESSION` (default `dev`).

## Deploy

```sh
cd control && vercel deploy --prod
```

Tests: `nubx vitest run control scripts/control`.
