# LoRA training intake

Studio records requests for operator review. It does not start a GPU, upload
media, register shared definitions, install weights or call an MCP. Successful
receipt does not imply a trained model. The current Controller rejects internal
training submissions. YuE2 needs a separate trusted trainer.

## Configuration

On the Linux Studio host, mount only operator-approved, read-only collections.
Configure the following in the service environment. The inbox must be an existing
private local directory outside the web root, with hard links supported, writable
only by Studio. Do not place it within a dataset. Mount data separately from
any user-controlled ancestors. Keep these manifests private like the originals.

- STUDIO_TRAINING_INBOX=/var/lib/flamoris-studio/training
- STUDIO_TRAINING_DATASETS is JSON keyed by Studio user UUID. Example

~~~json
{"00000000-0000-0000-0000-000000000001":{
  "Portraits":{"kind":"image","path":"/mnt/training/portraits"},
  "Album":{"kind":"music","path":"/mnt/training/album"}
}}
~~~

Use short dataset labels starting with a letter or digit and containing only
letters, digits, spaces or . _ ( ) -. Missing grants deny access. No path is
accepted from the browser. Only grant collections the account can read in full.
The scan is nonrecursive except for Tracks and Lyrics, limited to 2000 regular
files. No ZIP extraction. Stage large collections server-side before use.

## Submission

Open LoRA Training, select a dataset, name the run and select files.

- Image accepts up to 32 PNG/JPEG/WebP images, 8 MiB each, 128 MiB total,
  4096 pixels per edge. Set a single square crop (32–2048 pixels) and caption
  per source, checkpoint filename, preview, resolution, rank, steps and seed.
- YuE2 accepts up to 100 WAV/MP3/FLAC tracks, 1 GiB each, 8 GiB total.
  Pair by exact stem with _Lyrics.txt and _Style.txt in the collection root.
  Tracks/name.wav and Lyrics/name.md are also recognized. Markdown is attached
  as notes, not interpreted as both fields. Text must be nonempty UTF-8 up to
  1 MiB. Missing fields require explicit confirmation per track. Audio signature
  checks are preliminary. Decode, duration, training parameters and model
  compatibility remain trainer responsibilities.

Submission hashes the files synchronously. Allow enough upstream timeout for
the largest collection. Identical requests return the same ID. After a timeout
check recent receipts. Change the run name to intentionally repeat a request.
The last 30 receipts are displayed per account. Plan operator retention before
the 256-record limit. Moving records removes their replay protection.

## Operator handoff

Read INBOX/OWNER_UUID/REQUEST_ID.json. Verify the owner and current grant,
resolve dataset by label, verify all relative paths, byte counts and SHA-256
again against the approved read-only mount. Stop on any change. Review rights,
captions and shared recipe visibility. For lora-sheet-v1, parameters is the
registration graph and sources[].media gives sheet, sheet2, etc. in order.
Follow the Controller LORA_TRAINING guide using an authorized external operator.
For yue2-lora-review, each sources entry binds media and available lyrics,
style and notes by digest. Review parameters.allow_missing in the same order.
This is an intake format, not a native YuE2 command. Keep an external execution
ledger keyed by request ID and reconcile unknown submissions before any retry.
