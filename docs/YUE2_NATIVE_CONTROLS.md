# YuE2 native Music controls: isolated source component

The dedicated `web/src/YuE2NativeControls.tsx` component is a source-only companion
to [Controller PR #47](https://github.com/flamoris-jp/flamoris-generation-controller/pull/47).
It is not mounted in the existing Music editor and has no API/storage/submission
path. Existing Music, Video and Speech contracts, common gateway and runtime
configuration remain unchanged.

The component groups all 25 native YuE2 request/stage parameters into song/score,
composition, music generation and audio synthesis. It preserves three independent
explicit browser-safe seeds, nullable automatic semantic CFG versus explicit
zero, text/byte bounds, operator duration/step ceilings and approved sampler/
scheduler options. Numeric drafts retain strings until valid; empty/invalid seeds
never silently become zero. Non-ASCII text uses Unicode scalar/UTF-8 limits
matching Python, not JavaScript UTF-16 length.

Provided ABC is editable and preserved while toggling planning modes. Only the
provided mode sends that ABC; generated/off requests send an empty string and
leave routing to Controller. External ABC directives are rejected before making
a payload. This is bounded text handling, not full ABC parsing or MIDI conversion.
The synthetic fixture in `web/src/fixtures/yue2-native-controls.ts` is generated
from Controller's preparation descriptor with generic operator limits. Tests
check field coverage/defaults, independence, bounds and component interaction.

Before mounting this component, match an enabled retained Controller music
recipe and authenticate/validate its discovery descriptor at the Studio backend.
Do not accept limits/capability claims directly from a browser. Reuse existing
account/CSRF, request UUID/digest/unknown fences, immutable owned input snapshots,
seed persistence and response-time publication checks. Account changes must remount
the controlled editor and discard late callbacks as the existing Music editor
does. No second execution authority, direct provider calls, or silent fallback.
Real node/checkpoint execution, ABC/audio capture, output manifest/downloads,
MIDI conversion, STEM separation and browser submission remain separate gates.
