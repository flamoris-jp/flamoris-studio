# LoRA training intake

Save dataset records an immutable request. Start training is a separate explicit
GPU action. Studio uses only authenticated Controller HTTP. Both services must
grant access. Use Check status after navigation or a lost response.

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
  "Portraits":{"kind":"image","start":true,"path":"/mnt/training/portraits"},
  "Album":{"kind":"music","start":true,"path":"/mnt/training/album"}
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

## Start and monitor

Deploy the matching Generation Controller with training.start and training.status.
Follow its docs/STUDIO_TRAINING.md for dataset grants, ComfyUI installation and
storage. Keep start omitted or false on review-only folders. Never expose these
internal HTTP operations publicly. The Controller must see the same immutable
files, although absolute mount paths can differ.

In Recent receipts, verify the run name, folder, count and settings. Start
training submits that exact snapshot. The current screen polls queued and running
jobs every eight seconds. After reloading, use Check status. A completed job
shows the ComfyUI-relative adapter path and verified SHA-256. No automatic
registration, copying, promotion or deletion takes place. A busy Controller
can be tried again. If status is unknown, reconcile with the operator before
making another run. A failed receipt is terminal. Use a new name after fixing
the underlying problem.

YuE2 trains acoustic adapters with one seeded 2–20 second window per song
(default 8). Choose a window no longer than the shortest track. Text conditions
the entire excerpt. Lyrics are not time-aligned. Markdown notes are checked
for identity but not parsed. The semantic generator and score model are frozen.
Rank 1–8, steps 1–1000, default rank 2 and 96 steps. Checkpoint approval is
controlled by the native music profile. Review older requests before starting
them. Music requests saved before these controls use the same defaults.
