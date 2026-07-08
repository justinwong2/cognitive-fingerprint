# Cognitive Fingerprint Mobile

Expo React Native phone clone of the desktop dashboard.

The mobile app keeps the same privacy stance as the desktop app, but replaces the desktop typing signal with app-local finger/touch rhythm. It does not collect background phone activity, does not upload mobile vectors, and does not store raw touch coordinates.

## Quick Start

```bash
npm ci
npm run start
```

Then open the app in Expo Go or a simulator.

## Quality Gates

```bash
npm run typecheck
npm run test
npm run check
```

## Mobile Signal Boundary

- `finger`: tap cadence, press duration, tap rate, and long-pause rate.
- `touch`: gesture speed, speed variability, path efficiency, and pause count.
- `usage`: active minutes and session shape.
- `linguistic`: shown as a future/local-only capability; this clone does not inspect typed text.

The current API schema is desktop-oriented. Mobile aggregate vectors are local-only until the API and schema documents explicitly add a supported mobile feature contract.
