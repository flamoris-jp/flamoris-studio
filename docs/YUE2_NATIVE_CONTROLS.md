# Native YuE2 composition and music in Studio

As of 1.5.2, Music opens directly in the native YuE2 editor. The legacy
generation and transcription forms have been removed. Existing requests
retain status, cancellation, recovery and downloads. Existing
LTX, SeedVR2, RIFE and SeedVC screens/routes remain present. Native YuE2 is disabled
unless `STUDIO_MUSIC_NATIVE_ENABLED=true` and the authenticated Controller exposes
matched schema-15 `music-compose` / `music-native-generate` descriptors/capabilities.
No production setting is changed by source installation.

Studio imports only the matched pure Music DTO/control specifications from the
pinned Controller library, never its runtime/provider implementations. Discovery
checks exact schemas, stage controls, output roles, explicit operator bounds,
profile digest and available capability routes; raw graphs/model paths are not
sent to the browser. Existing schema-5 Music remains separately opt-in.

The dedicated controls cover all 25 request/stage fields. Composition, music
generation and audio synthesis have independent explicit browser-safe seeds and
sampling controls. Nullable automatic semantic CFG differs from explicit zero.
Provided ABC is editable and survives planning-mode toggles; off/generated modes
send empty ABC. All text uses Unicode scalar/UTF-8 bounds. Existing owned ABC
results can be loaded from the normal authenticated download route, with bounded
streaming and fatal UTF-8 validation, then edited for another generation.

`/api/generation/music/native/discovery`, `/jobs` and `/requests/{uuid}` preserve
Studio accounts/session/CSRF, owner-scoped opaque executions, shared request UUID
uniqueness and request digest checks. All explicit seeds and profile identity are
saved before the single upstream submission. Profile/session/configuration are
rechecked after build. Unknown submission retains its fence and is only recovered
through owner-checked read-only lookup; neither browser nor server replays it.
Signing out clears the native browser UUID with other workspaces; server records
remain. Account remount/authorization checks discard late results and drafts.

Composition requires ABC + metadata. Scored generation requires WAV + ABC +
metadata; off-mode generation requires WAV + metadata. Exact role/MIME/index
validation precedes catalog publication. Preview, cancellation, download and
Assets ownership reuse existing routes. There is no DB migration, provider call,
GPU switching, new job authority or hidden fallback in Studio.

Synthetic tests cover the dedicated editor, score edits, all parameter mappings,
unknown recovery, account exit, Controller HTTP/asset transfers, descriptor
mismatch, CSRF/cross-account denial, request idempotency and changed profile after
build. Together with existing LTX/SeedVR2/RIFE/SeedVC tests they qualify source
integration only. Exact node/checkpoint approval, real model/ROCm execution,
audio/video quality and browser acceptance remain joint operational work.
