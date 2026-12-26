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

Deploy the matching Generation Controller with training.start, training.score and training.status.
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

## Optional acoustic training

YuE2 trains acoustic adapters with one seeded 2–20 second window per song
(default 8). Choose a window no longer than the shortest track. Text conditions
the entire excerpt. Lyrics are not time-aligned. Markdown notes are checked
for identity but not parsed. The semantic generator and score model are frozen.
Rank 1–8, steps 1–1000, default rank 2 and 96 steps. Checkpoint approval is
controlled by the native music profile. Review older requests before starting
them. Music requests saved before these controls use the same defaults.

## Composer workflow (default for new music datasets)

Enable start on the approved Studio collection and planner on the matching
Controller grant. Install the updated custom nodes, native YuE2 and SheetSage2
as described in the Controller guide. Use only authorized source material.

1. Save up to 100 tracks. Choose Transcribe with SheetSage2 on the receipt.
   The CPU batch occupies the shared generation slot. Sources over 600 seconds
   are excluded. Check individual statuses even when the batch completes.
2. Review ABC, correct notation, lyrics or style and exclude unsuitable songs.
   Save composer training, then start it from the new receipt. Edits live on
   that receipt and leave originals unchanged. Keep edits below the 490 KiB
   manifest limit. Unedited scores are referenced by parent and index.
3. This experimental LoRA targets only the ABC language output projection.
   Rank 1–16, context 512–8192, steps up to 1000 and at least one per selected
   track. Use multiple passes to sample long scores. Prompt text must leave
   at least 64 tokens of context. No singing or waveform training occurs.
4. Enter style, optional lyrics, seed and strength on a completed model. Save
   composition, then Compose ABC. Compare strength 0 with 1 at the same seed.
   Check status after reloading to reopen results. Local edits are temporary
   until saved or downloaded.
5. Download MIDI from reviewed, composed or manually edited ABC. The browser
   converts one tune with abcjs in a worker. Export includes written notes
   without automatic chord backing. It cannot restore a full mix or vocal
   performance. Resolve notation warnings and remove MIDI directives first.

## Optional singing and pronunciation experiment

After a batch completes, select Singing & pronunciation under Training target.
Keep only vocal recordings. Review ABC and enter the lyrics as sung with correct
readings and repetitions. Save singing training, then explicitly start it.
Use one short song, rank 2, two steps and context 4096 for the initial test.
The entire ABC and lyrics prefix must fit with room for at least 64 more tokens.
The encoder estimates whole-mix semantic codes, including accompaniment.
Pronunciation is supervised indirectly. No phoneme alignment or voice isolation.

On a completed singing receipt paste a short ABC section and matching lyrics.
Save an audition and render it. Listen or download the WAV while the matching
ComfyUI history and output remain available. Compare strengths 0 and 1 using
the same seed, duration, style, lyrics and ABC. MIDI retains only written notes.
Enable the separate singing grant and install the optional dependencies described
in the Controller training guide before use. No automatic installation or grants.
