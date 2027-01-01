# Studio 1.8.1

Native YuE2 Music accepts both explicit revisions from the Controller 2.10.1
source contract. Compose and generate must match the same revision, limits and
profile digest. Ownership, replay fences and output validation remain unchanged.
Existing profiles are accepted; changing the configuration requires reapproval.

Retains 1.8.0 training features:

LoRA Training defaults to SheetSage2 batch transcription, score review and
experimental YuE2 composer training for music. Use verified weights to compose
ABC and export MIDI in the browser. Image and acoustic training remain available.
Requires matching Controller 2.10.1 and private grants. See docs/LORA_INTAKE.md.
Optional singing LoRA and private 8–30 second auditions require the matching
Controller singing grant, updated custom nodes and reviewed local resources.
