# Local full-match E2E test

The E2E tests run the browser client against a local in-memory signaling server
and a host-built copy of the real `rtc-bridge-go` binary. Browser commands
travel over the real WebRTC data channel to the Python mock Arduino, which runs
the same deterministic game engine as the hardware entry point. The suite
checks a complete physics-based P1 win and an automatic P2 bot turn. No Arduino
hardware, Vercel deployment, or Turso credentials are required.

Requirements:

- Node.js and npm
- Go
- Python 3
- Chromium installed for Playwright

From this directory, install dependencies and the browser once:

```powershell
npm install
npx playwright install chromium
```

Run both end-to-end scenarios:

```powershell
npm run test:e2e
```

The runner builds `rtc-bridge-go` into a temporary directory, starts local
signaling and Vite servers, and connects Chromium using the generated
two-character room code. One scenario checks a full match; the other selects
bot mode and verifies P2 automatically acts after P1 fires. Temporary binaries
and local servers are cleaned up when each scenario exits.

Bot mode still requires the Arduino or mock-device engine as the authoritative
game host. P1 is controlled by the player, while the browser sends deterministic
aim, power, and fire commands for P2 over the reliable WebRTC channel. The
initial bot estimates a shot from the tanks' relative position and surface
height; it does not move or simulate intervening terrain.

The mock game can also be exercised without WebRTC:

```powershell
python ..\rhythm-game\python\mock_device.py
```
