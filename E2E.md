# Local full-match E2E test

The E2E tests run the browser client against a local in-memory signaling server
and a host-built copy of the real `rtc-bridge-go` binary. Mock sensor samples
and button events travel over the real WebRTC data channel to the Python mock
Arduino, which runs the same sensor controller and deterministic game engine as
the hardware entry point. The suite checks a complete physics-based P1 win,
movement and jump state over WebRTC, and automatic P2 bot hits across three
terrain seeds. No Arduino hardware, Vercel deployment, or Turso credentials are
required.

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

Run the end-to-end suite:

```powershell
npm run test:e2e
```

The runner builds `rtc-bridge-go` into a temporary directory, starts local
signaling and Vite servers, and connects Chromium using the generated
two-character room code. The scenarios check a full match driven by mock sensor
events, movement/jump state from raw mock samples, and bot aim against multiple
seeded maps.
Temporary binaries and local servers are cleaned up when each scenario exits.

Bot mode still requires the Arduino or mock-device engine as the authoritative
game host. P1 is controlled by the physical sensors (or mock sensor events in
E2E), while the browser sends deterministic aim, power, and fire commands for
P2 over the reliable WebRTC channel. The bot evaluates candidate trajectories
against the current terrain, but does not move or jump.

The mock game can also be exercised without WebRTC:

```powershell
python ..\rhythm-game\python\mock_device.py
```
