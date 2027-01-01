# FLAMORIS Studio

Version 1.8.1 matches Controller 2.10.1 for both explicitly supported native YuE2 ComfyUI source revisions. Music remains subject to the configured contract and per-job approval checks.

Version 1.8.0 [Image and YuE2 LoRA training](docs/LORA_INTAKE.md) supports account-scoped image training, SheetSage2 batches, YuE2 composer LoRA, ABC to MIDI export and optional acoustic training with a matching Controller.

> **LoRA training rights** — Use only images, recordings, lyrics, scores, and other material you have the right to use for AI training. Permission to publish or monetize a work does not by itself grant permission to train on it. Check the applicable licenses, service terms, and contributor permissions before submitting a dataset. Leave out any material whose training rights are unclear.

Version 1.7.7 shows Dropbox cleanup on receipt separately from the local staging grace period. Local capacity does not measure the Dropbox account balance.

Version 1.7.6 adds Files exchange capacity under Logs for STUDIO_DIAGNOSTICS_OPERATORS. Configure STUDIO_FILES_ORIGIN and STUDIO_FILES_TOKEN as in docs/NANO_BANANA.md. Requires the private Files 0.5.2 GET /api/v1/exchange/usage route. Refresh to recheck local admission limits.
Version 1.7.5 adds [optional Google image and video generation](docs/NANO_BANANA.md) in Image and Video. Pick a result as the start or end frame of a new clip. Assets and sign-in are shared.

Version 1.5.2 removes the legacy YuE2 and SheetSage2 input forms from Music. Existing results remain accessible.

Version 1.5.1 handles explicit postprocessing input rejection as a failed request and requires target dimensions for SeedVR2. Unknown transport outcomes retain their replay fence.

Version 1.5.0 connects [native YuE2 composition and music](docs/YUE2_NATIVE_CONTROLS.md) to the Music workspace alongside LTX, SeedVR2, RIFE and SeedVC. Native operation remains opt-in; software CI does not establish real GPU/browser acceptance.

Controller #26 adds [declarative image ComfyWorkFlow registration](https://github.com/flamoris-jp/flamoris-generation-controller/blob/main/docs/DECLARED_COMFY.md) with installed-node validation and descriptor-driven Studio Image controls. Prepared source target: Controller / Generation MCP / Studio 1.1.0 plus the matched Hub catalog; live acceptance remains pending.

The dedicated [Raw Intelligence editor](docs/RAW_INTELLIGENCE.md) executes the
shared non-MCP intelligence execution adapter. The standalone **Assistant**
workspace and contextual Image panel keep Agent conversations separate.

Creative control center for FLAMORIS, connecting intelligence, generative AI, and production tools.

FLAMORIS Studio is the web-based creative control plane for the FLAMORIS ecosystem.

It coordinates AI capabilities through narrow backend contracts while avoiding ownership of GPU runtime state or large production files. Raw Intelligence calls the shared vendor adapter; Agent Support calls the Agent HTTP API. Generation uses the authenticated Controller HTTP API directly; its external MCP facade shares the same Controller authority.

Studio is **multi-user by design**. Authenticated users must be isolated from one another: prompts, execution references, results, and asset downloads are user-scoped even when an upstream generation service is shared.

Phase 1 uses a Python FastAPI backend with PostgreSQL-backed local accounts and secure, server-side cookie sessions. React, TypeScript, and Vite provide the browser UI. Studio-owned user/execution/asset catalog metadata is stored in PostgreSQL; generated media binaries remain outside the database.

**This source contains the authenticated multi-user shell, Image and bounded Video generation, opt-in native Speech and Music slices, and the per-user Generated results catalog with metadata/details, download, and confirmed deletion.** Runtime/model qualification and additional provider contracts remain separate acceptance gates.

Assistant model selection in Studio 1.0.4 uses the Agent-authorized catalog without an additional remote-transmission consent checkbox. Existing conversations, model switching and request fences are retained; no Agent upgrade or DB migration is needed.

Assistant and the Image assistant share the signed-in account’s remembered model selection in this browser. Reopening or reloading restores only an authorized picker choice; session starts and model switches remain explicit.

See [assistant settings and model integration](docs/ASSISTANT_SETTINGS.md) for the opt-in extension and migration gates.

## Current integration boundaries

[Architecture cleanup](docs/ARCHITECTURE_CLEANUP.md) records the implemented internal Intelligence/Agent paths and custom ComfyWorkFlow retirement under [FLAMORIS AI #18](https://github.com/flamoris-jp/flamoris-ai/issues/18). The former composition/reference-image proposal is preserved in pinned Git history; it is not current implementation guidance.

The [multimodal result catalog and bounded retrieval](docs/MULTIMEDIA_RESULTS.md)
preserves explicit output roles and supported media metadata, renders controlled
audio/video, and provides owner-checked immutable single ranges/attachment downloads.
Additional generation providers remain gated; shared-user Agent support is implemented and requires configured grants and operational acceptance.

## Direction

Studio grows through complete vertical slices rather than broad placeholder scaffolding.

Phase 1 covers:

- Intelligence
- Image
- Music
- shared job submission / status / result presentation
- generated-result preview and user download
- multi-user authentication/session boundary and per-user execution/asset isolation

Native no-reference Japanese Speech and Music have dedicated opt-in editors.
The [Video editor](docs/VIDEO_OPERATION.md) discovers the bounded Controller Wan
I2V/FLF2V profile, uses owned start/end images and exposes the existing MP4
preview/download flow. The current real-machine receipt covers an external I2V
trial; Studio browser and model-quality acceptance remain separate.

The UI uses dedicated editors for each generation type rather than one universal prompt form.

The Image editor includes user-owned Styles stored in PostgreSQL. A Style saves
positive and negative prompts; applying it leaves an editable draft. The editor
also exposes size presets, ordered optional LoRAs, sampler, scheduler, denoise,
and a random seed action. Generated result details show Studio's original request
snapshot and offer **Use settings** to return to the Image editor. The recipe
picker accepts the original builtin text-to-image/LoRA recipes and the current registered checkpoint ComfyWorkFlow profiles. The [reference-image editor](docs/REFERENCE_IMAGES.md) connects img2img, IPAdapter appearance/style and prepared-map ControlNet through Controller HTTP. Legacy custom definitions and v3 execution remain retired; restoring an unsupported selection preserves the draft and requires explicit reselection.

Image submissions serialize only the fields supported by the selected request
contract. Declared-graph image inputs remain in declared requests; selecting a
builtin or registered reference template does not send draft-only `imageInputs`.

Existing owned Assets and immutable PNG/JPEG/WebP inputs retain their bounded
upload, preview and deletion APIs. Uploads remain limited to 8 MiB and 24 hours.
The two retained builtin txt2img recipes still reject attached references. Registered reference profiles declare their own initial/appearance/style/control image roles, with one picker per required role. Historical executions and uncertain input
references keep their ownership and deletion fences. Source cleanup deletes no
stored inputs or assets and is separate from the subsequent registered reference profiles.

**Clear inputs** resets the Image draft: both prompts, Style selection/name,
all reference attachments, Workflow and additional parameters, LoRAs, seed and advanced
settings. It restores 512 × 512, 20 steps, CFG 7, Euler/normal, denoise 1 and the
first discovered model; valid numeric defaults use the existing per-user autosave.
The reference picker closes and focus returns to the positive prompt. The action
is disabled during submission, reference operations and Style writes. Saved
Styles, uploaded snapshots, generated assets and current execution tracking remain
available; clearing the draft does not cancel or resubmit a job.
Upload support implements the image portion of #30 through #58; audio upload is
outside this contract.
See [architecture cleanup](docs/ARCHITECTURE_CLEANUP.md) for retained behavior.
The old custom Image/v3 runbooks have been removed from current documentation.
Pinned historical references and retained-data rules are in
[architecture cleanup](docs/ARCHITECTURE_CLEANUP.md).

The [native Speech editor](docs/SPEECH_OPERATION.md) submits one Japanese speech
recording with text, optional voice description, duration, steps and seed. It
requires an independent Studio opt-in and the exact configured Irodori CLI or resident HTTP contract.
Reference audio is available with the matched resident HTTP profile. Optional Speaker CFG and KV Scale overrides are available with the matched descriptor. A durable
owner-scoped request identifier prevents replay after an uncertain submission;
the browser retains only that identifier until the outcome is terminal. WAV
playback and download use the existing owned Asset routes. Configured resources
do not certify an actual model/GPU run or output quality.

The [Music editor](docs/YUE2_NATIVE_CONTROLS.md) supports ComfyUI YuE2 composition,
ABC editing and music generation. Legacy [Music contracts](docs/MUSIC_OPERATION.md)
remain available for compatibility. Existing requests can be checked without
replay and owned results retain audio playback and ABC/MIDI/JSON downloads.

Examples include:

- Intelligence: prompt, system instruction, temperature, max tokens, attachments
- Image: positive/negative prompt, dimensions, steps, CFG, seed, model and LoRA
- Music: style, lyrics, symbolic plan / ABC, duration, seed and generation parameters

## Architecture boundary

**FLAMORIS Studio is a creative control plane, not a runtime authority or project-file server.**

```text
FLAMORIS Studio
      |
      +-- shared flamoris_intelligence -> configured local vendor/runtime API
      |
      +-- AI Agent HTTP API -> internal execution adapter
      |
      +-- Controller JSON/binary HTTP API
             retained image / music / speech / asset operations
```

Studio does not directly manage GPU-heavy runtimes.

Runtime activation, shutdown, switching, and GPU exclusivity belong to `flamoris-gpu-node-manager`.

Generation Controller owns retained generation recipes, providers, jobs, inputs and generated assets. Generation MCP hosts one Controller runtime and its authenticated internal HTTP adapter on the same listener; the external MCP facade uses that same object. Studio uses no MCP handshake or Hub route for generation.

Language/reasoning/coding inference belongs to Runtime/API/vendor execution. `flamoris-intelligence-mcp` is an external facade and is not an internal Studio gateway.

Studio remains authoritative only for Studio-specific UI state, presentation, orchestration, and Studio-side access control.

Upstream generation job/asset IDs are not authorization tokens. Studio must scope access to the authenticated user and must not expose another user's prompt, execution metadata, result, or asset merely because the upstream identifier is known.

## Generation connection

Set `STUDIO_GENERATION_ENDPOINT` to the exact protected Controller API base, for example `https://generation.example.test/api/v1/generation` or a trusted loopback tunnel `http://127.0.0.1:8765/api/v1/generation`. Set the private `STUDIO_GENERATION_TOKEN` to the host's separate `FLAMORIS_CONTROLLER_TOKEN` (32–512 printable ASCII credential characters). `STUDIO_GENERATION_NAMESPACE` must be empty. Missing configuration makes generation unavailable; legacy `/mcp`/Hub endpoints are rejected with no fallback.

The service credential grants the trusted backend the bounded API surface; Studio enforces all account/CSRF/ownership and response-time rechecks. No browser credential, raw upstream ID, arbitrary URL, environment proxy or redirect is used. Submit failures are never automatically retried. No database schema change is required. See [generation contract](docs/GENERATION_CONTROLLER.md).

## Jobs and results

Studio presents execution through a common user-facing flow:

```text
submit
  -> job reference
  -> status
  -> result
```

Controller remains authoritative for generation execution state; Studio retains owned references and its request/publication fences.

Result presentation is media-aware:

- text -> text / Markdown
- image -> image preview
- audio -> audio player
- video -> video player

The Generated results page lists each signed-in user's stored output references, offers metadata/details and download, and supports confirmed individual or selected-item deletion. Deletion calls Controller `assets.delete` and then hides the Studio catalog entry; failure leaves it visible for retry. The operation removes the Controller-managed copy, not necessarily the original provider output. Previously materialized outputs remain accessible after a Controller host restart once its durable asset support is deployed. Uncertain/active reservations remain durable; materialization still requires the retained matched provider execution mapping and resources. A restart never authorizes resubmission.

Generated media must also be retrievable by the user from the Studio UI. Studio should expose a safe download path backed by the owning asset authority rather than leaking provider-local filesystem paths.

## Assets

The optional [external generation import](docs/EXTERNAL_GENERATION_IMPORT.md)
uses exact operator-provisioned external identity grants and trusted Generation
job/asset provenance to add completed external outputs to the owner's normal
Assets gallery. The explicit import is metadata-only, durable and idempotent;
existing preview/download/deletion authorization remains in effect.

Result synchronization stores metadata before any binary retrieval.
New generated assets receive a persisted Studio filename containing their media
kind, UTC submission time, output ordinal and a Studio asset suffix. Display and
download names match across restarts; safe provider names remain metadata, and
existing catalog names are preserved. Names contain no prompts or upstream IDs.
Gallery thumbnails are generated lazily through their own endpoint; a slow/failed preview
does not remove the row. Completed executions can retry metadata synchronization
after a Studio restart. If an upstream listing is temporarily unavailable, already
cataloged results remain visible with `catalogSync: unavailable` on the result
response. Tombstones prevent deleted entries from being reimported.

Inline preview remains limited to at most 64 MiB (or the lower configured Studio
limit). Images with unknown size or above 512 KiB use Controller
`assets.prepare` and `assets.read` for preview, thumbnail and download, with bounded materialization and digest-checked chunks. Smaller
images use binary HTTP `assets.get`; downloads above the inline limit also use
bounded transfer. The matched Controller API must support these operations. Studio checks
ownership, reads at most 256 KiB per chunk, verifies chunk/final digests, and
caps concurrent transfers at two per process. Thumbnail/inline-preview requests
wait up to 30 seconds for a shared slot, with at most 24 pending previews per
process; queue overflow/timeouts return 429 with Retry-After. Cached thumbnails
bypass the transfer queue. Preparation is serialized across previews and downloads
to respect Controller's one-prepare limit; this stage waits up to 30 seconds.
Downloads retain immediate transfer-slot busy rejection. The UI
retries failed image loads twice with delays, then offers Reload preview. The aggregate transfer cap defaults
to 1 GiB and may be lowered with `STUDIO_MAX_TRANSFER_BYTES`. Deploy the matched Controller bounded-transfer API before large downloads can
work. External MCP tool registration is independent of this internal path. Small image retrieval retains a bounded 300-second HTTP read timeout and
logs operation name, failure class and elapsed time without exposing private paths.
Unmaterialized provider outputs still cannot be downloaded after their live
execution mapping is lost.

Studio treats generated outputs and future client-side media as asset references, not raw filesystem paths.

This distinction is intentional:

```text
AssetRef != FilePath
```

In early phases, result assets may come from `flamoris-generation-mcp`.

Later, `flamoris-studio-client` will make large desktop-local projects and media available through explicit asset references without requiring permanent storage on the Studio server.

## Diagnostics

The authenticated **Logs** screen filters retained request/service errors by correlation ID, severity and component. Editors show an error reference; diagnostics retain upstream HTTP status and exception locations without recording prompts or credentials. Accounts see their own events; configured operators can read all events. See [diagnostics and operator configuration](docs/DIAGNOSTICS.md).

## Deployment

For a generic Docker/Compose deployment, see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). The public setup does not assume a particular FLAMORIS host. PostgreSQL, thumbnail storage, bind address/port, Controller API, reverse proxy, and secrets are supplied by the deployment environment.

[Real-machine acceptance](docs/REAL_MACHINE_ACCEPTANCE.md) records the reviewed source baselines, historical two-user Image/result checks, and the fresh-install Studio 1.0.3 Assistant conversation/model-switching acceptance. Fresh Controller generation and remaining account/provider checks stay separate. CI success and merged source do not certify a deployment or live provider result.

The optional [scoped Image assistant](docs/SCOPED_ASSISTANT.md) connects authenticated accounts to operator-granted Agent principals for text advice and explicit Image draft attachment. Apply migration `20261003_05` and configure the private endpoint/token/account mapping before enabling it. Agent owns conversations/inference; the panel does not submit generation or apply edits.

## Architecture

Phase 1 architecture and implementation boundaries are defined in [docs/STUDIO_ARCHITECTURE.md](docs/STUDIO_ARCHITECTURE.md).

## Current and next phases

### Phase 1

Implemented foundations in this source include:

- authenticated multi-user Studio shell;
- PostgreSQL-backed Studio ownership/catalog metadata;
- raw Intelligence through the shared non-MCP adapter and Agent support through Agent HTTP;
- direct authenticated Controller HTTP gateway and shared external-MCP admission;
- Image and bounded Video generation submit / status / result flow;
- opt-in native no-reference Speech and ComfyUI YuE2 composition and generation;
- media-aware image preview and generated-result catalog;
- per-user download and confirmed deletion;
- cross-user execution/asset isolation.

Still tracked in Phase 1:

- Raw Intelligence and Agent HTTP cutover acceptance on the operator-selected deployment;
- Image/Speech/Music installed-provider and output-quality acceptance;
- existing bounded transfers, input authorization and account fences on the selected deployment;
- matched Controller host/Studio configuration and single-authority operational cutover;

### Phase 2

- additional Speech profiles and reference audio, after qualified contracts
- additional Video contracts and model-quality qualification
- prompt presets
- history

### Phase 3

- `flamoris-studio-client`
- local project discovery
- local asset bridge

### Later phases

- AudioAnalyzer
- Kinetic Typography
- Lyrics / Timeline
- Cutwork integration
- Kachinco integration
- FLAMORIS 2D integration

## Related repositories

- [FLAMORIS Intelligence MCP](https://github.com/flamoris-jp/flamoris-intelligence-mcp) — external MCP facade and package distribution for the shared non-MCP intelligence adapter
- [FLAMORIS Generation MCP](https://github.com/flamoris-jp/flamoris-generation-mcp) — external generation facade and co-hosted Controller HTTP adapter
- [FLAMORIS Studio Client](https://github.com/flamoris-jp/flamoris-studio-client) — local bridge for desktop files, media and production tools
- [FLAMORIS Commons](https://github.com/flamoris-jp/flamoris-commons) — shared foundations and repository policy

## Philosophy

Use it however you like.

Commercial use is welcome and does not require permission.

FLAMORIS software is provided as-is and does not include guaranteed individual support. If you run into trouble, let your AI assistant read the repository, documentation, issues, tests, logs, and source code and help you solve it.

If FLAMORIS helps you or you find it interesting, your support helps fund development and keeps the project growing. 🌱  
<sub>Mostly GPU bills.</sub>

## License

Code and documentation in this repository are licensed under the [Apache License 2.0](LICENSE), unless otherwise noted.

AI models, model weights, datasets, generated media, prompts supplied by third parties, and other non-code assets may use separate licenses and terms.

---

## 日本語

FLAMORIS Studioは、FLAMORISのAI・生成系・制作ツールをつなぐWebベースのCreative Control Centerです。

Studioは最初からマルチユーザー前提です。共有されたMCP/runtimeを利用する場合でも、prompt・execution・result・生成assetへのアクセスはユーザーごとに分離します。

Studio自身はGPU runtimeのauthorityにも、大容量プロジェクトファイルの保管場所にもなりません。

Phase 1では、認証済みmulti-user shell、Image生成、Raw Intelligence、Agent Assistant、opt-inのSpeech・ComfyUI版YuE2の作曲／音楽生成、Generated一覧・取得・削除、bounded transferとmanaged inputの認可まで実装されています。内部Intelligenceは共有adapter、AgentはHTTP APIを使います。Generationも認証付きController HTTP APIへ直接接続し、外部MCPと同じ実行予約を使います。実機導入と各providerの受け入れは別途必要です。

生成結果は単なる画面表示で終わらせず、asset authorityを経由して安全にユーザーが取得できることを最初から要件に含めます。

将来は `flamoris-studio-client` を通じてローカル環境にある大容量project / media / production toolsへ接続します。Studio側は可能な限りファイルパスではなくasset referenceを扱います。

勝手に使ってください。  
改造しても、組み込んでも、面白いものや変なものを作ってもOKです。

## Updater installation

Before filling the form, read [input values and post-install setup](docs/FIRST_SETUP.md) for each field's purpose, value source, generation behavior and remaining app configuration.

See [repository-owned distribution](docs/UPDATER.md) for release 1.0.6 (including updates from 1.0.5), its catalog and post-install configuration. Publication and actual-host acceptance remain separately verified.


Linked external generations can appear automatically in Assets while the gallery is open. Configure an individual Hub credential, signed Generation provenance and the operator-provisioned Studio account binding; shared anonymous connections cannot establish ownership. Assets offers All/Image/Video/Music/Speech/Other filters. Music bundles show WAV cards; owned ABC/MIDI/metadata downloads are in the detail dialog. See [external import](docs/EXTERNAL_GENERATION_IMPORT.md) and [multimedia results](docs/MULTIMEDIA_RESULTS.md).

### Local Omni wait management

An operator-provisioned external binding also permits its Studio owner to inspect and detach only their own stopped Omni submission without an acknowledgement ID. Review in Assets or the Image/Video notice. Requires Generation 2.2.5. Detaching frees local capacity only. Remote execution and charges remain unknown. Check the provider before any manual resubmission.
