# Nano Banana in Image

An optional paid panel appears when the shared Controller advertises the configured
Gemini Nano Banana 3 provider. Configure credentials only at that service.
Any Studio user with generation access can incur charges if enabled.
Existing local forms do not send data to Google.

Select up to four managed images, describe the edit, choose aspect and resolution,
and press **Googleで有料生成** to send one paid request to Google. There is no additional checkbox.
Prices are indicative output-only USD estimates. Job status and saved PNG results
use the ordinary Image and Assets paths. A dispatched operation cannot be recalled.
Check history before any new submission after an interrupted connection.

## Video

An independently enabled Gemini Omni Flash tab is available in Video.
Use a prompt, a start image, two ordered frames, or up to four reference
images from uploads or Assets. The frame instructions guide generation
without guaranteeing exact matches. The duration range is 3–15 seconds,
or 3–10 for start and end frames. Choose 360p, 720p, or upscaled 1080p (default).
Google Files temporarily stores generated clips for retrieval. Postprocessing retains its own duration limits.
Press **Googleで有料生成** to send one paid request with a fresh request ID.
The displayed output estimate excludes inputs and other charges.

## From Image to Video

Choose **動画に使う ↗** on a PNG, JPEG or WebP result up to 8 MiB.
Choose the start or end frame in Video. Existing frames are marked for replacement,
and you can keep the current draft. The operation uses the signed-in account’s
managed input API. No generation request or consent is transferred. Editing either
frame preserves the other frame and the motion prompt. Switching workspaces preserves
the Nano Banana draft in memory until sign-out or reload. Review the output estimate
and press the paid generation button when ready. Both workspaces use the shared generation
service and the ordinary Studio account. No second application or login is needed.

## Working with named materials

Assign a short unique name and role to each source, then use the insertion buttons
to mention it in the prompt. Check the expanded instructions and attachment order
before generating. Names are instructions to the model and do not guarantee identity
or exact keyframe timing. Agent context is optional and text-only. Review the answer
before applying it to the draft. Applying a suggestion never starts generation.
Browser presets are scoped to the Studio account and include text, roles and settings.
Reselect the media after loading a preset. Avoid sensitive details on shared devices.

## Image tools

Paint the area to change, undo or erase strokes, then transfer the original and
mask (white for edits, black for preservation) to the image draft. PNG cutouts and
backgrounds can also be downloaded locally. Outpainting requests a wider or taller
composition. Automatic separation requests 3–6 raster layers including a repaired
background and transparent foregrounds. Inspect the multi-image estimate before
submitting. The provider may return a different count or imperfect edges.

## Video tools

Capture the paused frame as PNG for download, image editing or either video endpoint.
Storyboard uses 2–4 ordered images for a 3–10 second clip. For motion guidance,
use a clip of up to 3 seconds plus up to three images. Editing keeps the source
duration and extension requests 3–10 additional seconds. Use an owned managed
H.264 constant-frame-rate MP4 of up to 10 seconds (8 MiB upload limit).
Managed video uploads require STUDIO_VIDEO_POSTPROCESS_ENABLED. Prepared inputs
are limited to 12 MiB combined. Silent output strips the generated soundtrack.
Local audio audition follows playback in this browser only. It does not upload,
condition generation or mix the audio into the exported file.

Deploy the matching Generation Controller media tools before enabling these Studio
changes. The existing generation confirmation remains the submission boundary.

## Shared Studio media

Image and Video have an explicit shared-draft panel alongside local presets.
Saving creates an account-owned snapshot with ordered managed input IDs, names,
roles, prompt and settings. It does not copy originals or grant permanent storage.
Use an empty set of references for a reusable settings-only draft. Opening a draft
replaces the editor state without starting a job. The panel shows the newest 50
for that media kind. Local presets and unsaved edits stay on the device.
If references have expired, reselect them or import a fresh Files snapshot.

The signed Generation tool `studio.media` uses the private Studio HTTP endpoint.
The ordinary Controller operations still exist. IDs from those operations are
not Studio IDs. Use the shared action for Studio ownership, history and pricing.

1. Call Files stat on a local file on the configured instance. Pass exactly
   root_id, path, revision, sha256 and size_bytes in the files action payload.
   Both digests include their sha256: prefix. Check the returned hash and size.
   No URL, binary body, transfer credential or upload chunk goes in a tool call.
   Use PNG, JPEG, WebP or MP4 up to 8 MiB each. Video constraints above apply.
2. Use save with name and draft. Example payload with Studio input placeholders
   (replace them with returned UUIDs before use):

```json
{
  "name": "Lake shot",
  "draft": {
    "kind": "video",
    "mode": "motion",
    "images": [{"id": "<image UUID>", "name": "Lake", "role": "背景"}],
    "clip": {"id": "<clip UUID>", "name": "Dance"},
    "prompt": "Use the movement from 【Dance】 at 【Lake】.",
    "aspect": "16:9",
    "resolution": "1080p",
    "duration": 5,
    "silent": true
  }
}
```

3. list takes kind, get and preview take id. For image edit or clean, order the
   original first and mask second. Preview validates the references and returns
   the expanded instructions, estimated output range in millionths of USD and a
   digest. Estimates are output-only and do not include input costs.
4. Only on explicit approval, submit the draft id, preview_digest and
   accept_google_charge set to true. Each draft is claimed once before dispatch.
   On interruption, inspect history by kind and result by executionId before
   considering a new draft. History shows the 24 most recent executions per kind.
   Reuse a result by passing its assetId to reuse. Results contain only metadata.
   This never automatically pushes results to Files or deletes source files.

### Operator setup

- Apply Alembic revision 20261216_14. Install the paired Generation MCP build
  with its matching Controller pin and the 26-tool Hub catalog. Refresh only
  the tools in the private Hub configuration. Preserve existing signing and
  client bindings. Confirm authenticated provenance before enabling access.
- Keep POST /internal/v1/studio/media on a private HTTPS origin. Block public
  ingress. Set FLAMORIS_STUDIO_MEDIA_ORIGIN in Generation MCP to the origin
  without a path. Provision a distinct random service secret through the private
  secret store as FLAMORIS_STUDIO_MEDIA_TOKEN there and STUDIO_MEDIA_TOKEN in
  Studio. Never reuse the Controller, Hub, Google or Files credentials.
- STUDIO_EXTERNAL_BINDINGS must map the signed issuer and subject to the account.
  STUDIO_MEDIA_USERS is a JSON array of explicitly enabled Studio user UUIDs.
  Enabling a binding gives that client access to that account's image/video
  drafts, results and job submission. Enable only trusted personal identities.
- Enable the Files direct binary transfer service on a private HTTPS origin.
  Set STUDIO_FILES_ORIGIN to that origin, STUDIO_FILES_TOKEN to the private
  service credential and STUDIO_FILES_FOLDERS to a per-user JSON map such as
  `{"<Studio UUID>":{"root_id":"assets","prefix":"production/inbox"}}`.
  Only descendants of that folder can be read. No arbitrary origins, peer
  routing, redirects, automatic retries or fallback to conversation payloads.
  Enable STUDIO_VIDEO_POSTPROCESS_ENABLED=true for video.
- Before paid acceptance, test a small PNG and MP4 using files, save and
  preview, verify both in the browser and test an unauthorized account.
  Verify a changed revision fails. Disabling these grants stops new access
  without deleting existing drafts, inputs, assets or original Files media.
