# flamoris-studio 1.5.2

Music opens directly in the ComfyUI YuE2 editor. The retired YuE2 and SheetSage2 forms no longer issue discovery or submission requests. Existing request lookup, status, cancellation and owned downloads remain available. No database migration, asset deletion or provider changes.

# flamoris-studio 1.5.1

Video postprocessing now reports an explicit Controller validation rejection as a failed execution with an actionable error. Timeouts, transport failures and invalid acknowledgements remain submission-unknown and are never replayed automatically. SeedVR2 target width and height start blank; choose a proportional enlargement up to 4x. Retains owned inputs, request identities, snapshots and per-account access. No schema migration or provider change; existing unknown requests require evidence-based reconciliation.

# flamoris-studio 1.5.0

Connects native ComfyUI YuE2 to the Music workspace: compose ABC, load and edit an owned ABC result, then generate music with 25 validated controls and independent stage seeds. Preserves existing Music and LTX-Video/SeedVR2/RIFE/SeedVC editors. Matched pure Controller 1.6.0 specifications are pinned for production and tests.

Native mode is default-disabled. Account/CSRF, request UUID/digest, immutable owned outputs, profile/session rechecks and unknown/no-replay fences remain. No DB migration, production setting change, model download or GPU activation. Installed node/model/ROCm and real audio/video/browser acceptance remain separate.

# flamoris-studio 1.4.0

Adds LTX video, SeedVR2 upscale, RIFE interpolation and SeedVC voice conversion workspaces. Matched Controller 1.5.0; operator enablement and live GPU acceptance remain separate.

# flamoris-studio 1.3.3

Speech adds optional Speaker CFG and KV Scale fields, matched descriptor discovery, strict request/build validation and owned snapshots. Blank values preserve Irodori defaults and retained request identity. Older Controllers remain usable with blanks; unsupported overrides are rejected before submission. No database migration. Deploy the matched Generation package before using overrides; source tests do not certify live voice similarity.

# flamoris-studio 1.3.2

Fix Image HTTP 422 after workflow selection by sending only the selected request contract fields. Preserve registered reference handles and declared-graph inputs without leaking editor draft fields into scalar or automatic requests. No database migration or new credentials. Compatible updates from 1.3.1 preserve configuration and stored data. Source tests do not certify actual GPU generation.

# flamoris-studio 1.3.1

Add correlated operational diagnostics and an authenticated Logs screen across Studio. Retain original upstream HTTP status, operation/phase, elapsed time and safe exception locations; connect creative error references to filtered logs. Normal accounts see their own events; operator UUID configuration enables all-account diagnostics. Bounded persistent logging uses the existing thumbnail volume and preserves account, input, request and unknown/no-replay protections. No PostgreSQL migration or new service credential. Compatible updates from 1.3.0 retain current configuration and production data. See [diagnostics](../docs/DIAGNOSTICS.md).

# flamoris-studio 1.3.0

Accept Controller's bounded silent MiniMax H3 video recipes alongside Wan. Apply profile-specific frame, dimension and FPS validation in both backend and form; preserve owned inputs, request/session fences and existing MP4 delivery. No database migration or new service credentials. Real model execution and browser acceptance remain separate.

# flamoris-studio 1.2.2

Fix a reproduced reference-receipt clock comparison that rejected a valid 24-hour input when the generation host was even 0.1 seconds ahead of Studio. Validate the receipt's creation/expiry pair and maximum 24-hour lifetime, allow at most one second of future creation and cap stored expiry so the local lifetime never exceeds the declared duration or 24 hours. Expired inputs and identity, checksum, size, media and provenance mismatches still fail closed. Image/Video upload errors now identify an allowlisted rejection category in Studio itself, even when DevTools evicts the response body. No database migration, quota change, GPU/model update or automatic retry. The concrete clock defect is reproduced; attribution of the operator's intermittent PNG failure remains pending browser acceptance. See [reference-upload recovery](../docs/REFERENCE_UPLOAD_RECOVERY.md).

# flamoris-studio 1.2.1

Creative action buttons now explain incomplete/invalid settings on click instead of silently disabling. This covers Image, Video, Music generation/transcription, Speech, Raw Intelligence, Assistant send/model selection and personality save. Named feedback preserves drafts and existing input, active/unknown request and permission gates; invalid clicks create no new request identity and never submit or retry. In-flight operations still prevent duplicates, and read-only/frozen updates remain protected. The Image badge now says Service ready, and the internal PHASE 1A header marker is removed. See [action feedback](../docs/ACTION_FEEDBACK.md).

Failed reference-image uploads release their byte reservation after upstream deletion and local cleanup are confirmed, provided no execution references the input. Bounded maintenance also rechecks eligible older revoked uploads; unknown results and retained historical previews stay protected. Image/Video upload errors now distinguish storage quota, busy admission, size/format, incomplete transfer, upstream validation and receipt verification, while preserving drafts and never replaying automatically. Reference reservation defaults increase to 2 GiB and 1,024 rows per user, with aggregate limits of 8 GiB and 4,096 rows. Explicit environment overrides remain unchanged; the 8 MiB per-file limit and existing retention remain. No database migration is required. The original intermittent HTTP 422 still requires live acceptance; this release does not claim that its cause is identified. See [reference-upload recovery](../docs/REFERENCE_UPLOAD_RECOVERY.md).

# flamoris-studio 1.2.0

Connect the dedicated Video editor to Controller / Generation 1.2.1 through the existing authenticated internal HTTP boundary. Choose an owned start image, describe motion, set bounded dimensions/frames/FPS and seed, then track one durable request and retrieve an owned MP4 through the existing player, Assets catalog and download/range endpoints. A distinct end-image field appears only for a matching registered FLF2V definition. Preserve existing accounts, Image/Assistant/Music/Speech behavior, input deletion fences and unknown/no-replay. No database migration or new service credential is required. UI support is distinct from model quality and real Studio/browser acceptance. See [Video operation](../docs/VIDEO_OPERATION.md).

# flamoris-studio 1.1.0

Adds declarative image ComfyWorkFlows under Controller #26: installed-node validation, managed image/prompt/model/parameter bindings, dynamic Image fields, and unchanged shared Job/Asset authority. Use the matched 1.1.0 Controller/Generation MCP/Studio and updated 25-tool Hub catalog. Existing profiles and data remain compatible; new schema-10 recipes/definitions require reconciliation before downgrade. Node policy defaults to disabled (`[]`). Source changes do not deploy, infer or attest output quality. See Controller docs/DECLARED_COMFY.md for the registration and trust contract.
