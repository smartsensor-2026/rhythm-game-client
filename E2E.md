# Local full-match E2E test

The E2E test runs the browser client against a local in-memory signaling server
and a host-built copy of the real `rtc-bridge-go` binary. Browser keyboard
commands travel over the real WebRTC data channel to the Python mock Arduino,
which runs the same deterministic game engine as the hardware entry point.
The test plays a complete physics-based P1 win. No Arduino hardware, Vercel
deployment, or Turso credentials are required.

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

Run the end-to-end match:

```powershell
npm run test:e2e
```

The runner builds `rtc-bridge-go` into a temporary directory, starts local
signaling and Vite servers, connects Chromium using the generated two-character
room code, sends aim/power/fire keys, and checks that P1 wins with P2
at 0 HP. Temporary binaries and local servers are cleaned up when the test exits.

The mock game can also be exercised without WebRTC:

```powershell
python ..\rhythm-game\python\mock_device.py
```
