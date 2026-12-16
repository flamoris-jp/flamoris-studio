"""One paid-request compiler for Studio and signed media calls."""

import hashlib
import json
import re
import uuid
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from .video import OmniSubmission

MEANINGS = {
    "外見": "identity, face and hair",
    "衣装": "clothing",
    "背景": "environment and lighting",
    "ポーズ": "pose",
    "構図": "composition",
    "画風": "visual style",
    "小物": "prop",
    "開始": "opening frame",
    "途中": "intermediate keyframe",
    "終了": "ending frame",
}
VIDEO = {
    "text": "",
    "motion": "Use the video to guide motion and camera for a new shot. ",
    "storyboard": "Animate through the supplied keyframes in order. ",
    "edit": "Edit the attached video. ",
    "extend": "Extend this video seamlessly at the end. ",
    "start": "Use the supplied image as the first frame. ",
    "frames": "Interpolate from the first image to the second as the last frame. ",
    "references": "Use these images as visual references, not fixed keyframes. ",
}
IMAGE = {
    "normal": "",
    "layers": "Separate image 1 into 3 to 6 aligned full-canvas PNG layers. Return a reconstructed clean background first, then transparent isolated subjects and props in original positions and scale. Return one image per layer.",
    "reframe": "Extend image 1 to {} by outpainting the surroundings. Preserve the subject and perspective.",
    "clean": "Remove the selected foreground. Reconstruct the hidden background naturally.",
    "edit": "Edit only the white area of the mask. Preserve all other pixels.",
}
PRICES = {"1K": 33600, "2K": 50400, "4K": 113400}
RATES = {"360p": 23000, "720p": 70000, "1080p": 104000}


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Material(Strict):
    id: uuid.UUID | None = None
    name: str = Field(default="", max_length=32, pattern=r"^[^【】\r\n]*$")
    role: str = Field(default="", max_length=16)


class Draft(Strict):
    kind: Literal["image", "video"]
    prompt: str = Field(max_length=4000)
    aspect: Literal["1:1", "16:9", "9:16", "3:4", "4:3"]
    resolution: str = Field(max_length=8)
    mode: str = Field(max_length=16)
    duration: int | None = Field(default=None, strict=True, ge=3, le=15)
    transparent: bool = Field(default=False, strict=True)
    silent: bool = Field(default=False, strict=True)
    images: list[Material] = Field(default_factory=list, max_length=4)
    clip: Material | None = None

    @model_validator(mode="before")
    @classmethod
    def default_video_resolution(cls, value):
        if isinstance(value, dict) and value.get("kind") == "video":
            return {"resolution": "1080p", **value}
        return value

    def check(self):
        video = self.kind == "video"
        if video:
            if (
                self.mode not in VIDEO
                or self.resolution not in RATES
                or not self.duration
                or self.aspect not in ("16:9", "9:16")
                or self.transparent
                or self.clip
                and (self.mode not in ("motion", "edit", "extend") or self.clip.role)
            ):
                raise ValueError()
        elif (
            self.mode not in IMAGE
            or self.resolution not in PRICES
            or self.clip
            or self.duration
            or self.silent
        ):
            raise ValueError()
        for material in self.images:
            if material.role and material.role not in MEANINGS:
                raise ValueError()

    def compile(self, key, nano):
        self.check()
        video = self.kind == "video"
        names, lines = set(), []
        if not video:
            lines.append(IMAGE[self.mode].format(self.aspect))
        if self.clip:
            if not self.clip.id:
                raise ValueError()
            if name := self.clip.name.strip():
                names.add(name)
                lines.append(f"Video = 【{name}】")
        ids = []
        for material in self.images:
            if not material.id:
                raise ValueError()
            ids.append(material.id)
            name = material.name.strip()
            if name and name in names:
                raise ValueError()
            if name:
                names.add(name)
            if name or material.role:
                lines.append(
                    f"Image {len(ids)}"
                    + (f" = 【{name}】" if name else "")
                    + (" — " + MEANINGS[material.role] if material.role else "")
                )
        if any(
            token not in names for token in re.findall(r"【([^【】]*)】", self.prompt)
        ):
            raise ValueError()
        if not self.prompt.strip() and (
            video or self.mode not in ("layers", "clean", "reframe")
        ):
            raise ValueError()
        prompt = "\n".join(filter(None, [*lines, self.prompt]))
        if video:
            roles = {
                "start": ["start_image"],
                "frames": ["start_image", "end_image"],
            }.get(self.mode, [f"reference_{i}" for i in range(len(ids))])
            model = OmniSubmission(
                requestId=key,
                workflowId="gemini-omni-1.2-flash",
                mode=self.mode,
                prompt=prompt,
                resolution=self.resolution,
                duration=self.duration,
                aspect_ratio=self.aspect,
                silent=self.silent,
                accept_google_charge=True,
                imageInputs=dict(zip(roles, ids, strict=True)),
                videoInputId=self.clip.id if self.clip else None,
            )
            prompt = (
                VIDEO[self.mode]
                + ("Generate silent video. " if self.silent else "")
                + prompt
            )
            low = high = RATES[self.resolution] * self.duration
        else:
            if self.mode == "reframe" and not ids:
                raise ValueError()
            layers = self.mode == "layers"
            model = nano(
                workflowId="nano-banana-3",
                prompt=prompt,
                aspect_ratio=self.aspect,
                image_size=self.resolution,
                transparent=self.transparent and not layers,
                layers=layers,
                mask_edit=self.mode in ("edit", "clean"),
                references=ids,
                accept_google_charge=True,
            )
            rate = PRICES[self.resolution]
            low, high = (rate * 3, rate * 6) if layers else (rate, rate)
        preview = {"text": prompt, "output_micro_usd": [low, high], "id": str(key)}
        preview["digest"] = hashlib.sha256(
            json.dumps(
                [preview, model.model_dump(mode="json")], sort_keys=True
            ).encode()
        ).hexdigest()
        return model, preview


def checked_direction(model):
    """Require local previews to agree with the shared compiler before charging."""
    from fastapi import HTTPException

    if model.direction is None:
        return model
    try:
        draft = Draft.model_validate(model.direction)
        if (draft.kind == "video") != isinstance(model, OmniSubmission):
            raise ValueError()
        compiled, _ = draft.compile(
            getattr(model, "requestId", uuid.UUID(int=0)), type(model)
        )
        if compiled.model_dump() != model.model_dump():
            raise ValueError()
        return compiled
    except ValueError:
        raise HTTPException(
            422, "Media settings or prompt changed. Refresh the draft."
        ) from None
