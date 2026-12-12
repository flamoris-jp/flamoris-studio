# Video postprocessing (SeedVR2 / RIFE)

The Video workspace offers Generate, SeedVR2 Upscale and RIFE Interpolate.
Select an existing owned video Asset, reuse the current result, or upload
a bounded MP4. The shared Video request fence prevents automatic replay.
Enable STUDIO_VIDEO_POSTPROCESS_ENABLED only with the corresponding approved
Controller profiles. Controller validates actual geometry, frame counts, source
and output sizes, and audio identity. No model installation or live acceptance
is implied.

SeedVR2 target width and height start blank. Choose even dimensions with the
same aspect ratio as the source, larger than the source and at most 4x each
source dimension. For example, a 256x160 clip can target 512x320. A fixed
1920x1080 target is not valid for that source.

An explicit Controller validation rejection fails the execution and displays
an input/settings error. The same request identity returns the retained failure
without submitting again. Transport failures, timeouts and invalid submission
acknowledgements remain submission-unknown and must be reconciled before retry.
Updating Studio does not automatically clear older unknown requests or infer
their outcome from an empty GPU queue.
