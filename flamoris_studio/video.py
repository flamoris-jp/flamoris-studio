"""Owner-scoped Video orchestration; Controller owns execution and media."""

import hashlib
import json
import os
import re
import uuid
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .auth import authenticated_user, current_user, database
from .db import Execution, ExecutionInput, GenerationRequestRecord
from .gateway import GatewayError
from .generation_requests import existing_request
from .managed_inputs import check_input, owned_input, quota_guard, usable
from .video_contract import video_parameters


class VideoSubmission(BaseModel):
    model_config = ConfigDict(extra="forbid")
    requestId: uuid.UUID
    workflowId: str = Field(pattern=r"^comfy-[a-f0-9]{64}$")
    definitionVersion: int = Field(ge=1, le=1, strict=True)
    definitionDigest: str = Field(pattern=r"^[a-f0-9]{64}$")
    additionalParameters: dict = Field(default_factory=dict, max_length=64)
    imageInputs: dict[str, uuid.UUID] = Field(min_length=1, max_length=2)


class OmniSubmission(BaseModel):
    direction: dict | None = Field(default=None, exclude=True)
    model_config = ConfigDict(extra="forbid")
    requestId: uuid.UUID
    workflowId: Literal["gemini-omni-1.2-flash"]
    mode: Literal["text", "start", "frames", "references", "storyboard", "edit", "extend", "motion"]
    videoInputId: uuid.UUID | None = None
    silent: bool = Field(default=False, strict=True)
    prompt: str = Field(min_length=1, max_length=4000, pattern=r"\S")
    duration: int = Field(strict=True, ge=3, le=15)
    resolution: Literal["360p", "720p", "1080p"] = "1080p"
    aspect_ratio: Literal["16:9", "9:16"]
    imageInputs: dict[str, uuid.UUID] = Field(max_length=4)
    accept_google_charge: bool = Field(strict=True)

    @model_validator(mode="after")
    def check_inputs(self):
        count = len(self.imageInputs)
        roles = {"text": [], "start": ["start_image"], "frames": ["start_image", "end_image"],
                 "edit": [], "extend": []}.get(self.mode, [f"reference_{i}" for i in range(count)])
        needs_video = self.mode in {"edit", "extend", "motion"}
        if (not self.accept_google_charge or set(roles) != set(self.imageInputs)
            or needs_video != bool(self.videoInputId) or count + int(needs_video) > 4
            or (self.mode == "references" and not count)
            or (self.mode == "storyboard" and count < 2)
            or (self.mode in {"frames", "storyboard", "extend"} and self.duration > 10)):
            raise ValueError("Invalid Omni mode, consent, images or duration")
        self.imageInputs = {role: self.imageInputs[role] for role in roles}
        return self


def configured_route():
    return tuple(os.getenv(key, "") for key in (
        "STUDIO_GENERATION_ENDPOINT", "STUDIO_GENERATION_TOKEN", "STUDIO_GENERATION_NAMESPACE"))


def access(request, db, user, route):
    db.rollback()
    if current_user(request, db) != user:
        raise HTTPException(401)
    if configured_route() != route:
        raise HTTPException(409, "Video connection changed; refresh before submitting")


def available_image(row, user):
    if (row.owner_user_id != user or not usable(row)
        or row.mime_type not in {"image/png", "image/jpeg", "image/webp"}
        or not row.size_bytes or row.size_bytes > 8 * 1024**2):
        raise HTTPException(409, "Image unavailable; upload or choose another image")


def mount_video(app, view, set_status):
    router = APIRouter(prefix="/api/generation/video")

    @router.get("/discovery")
    async def discovery(request: Request, db: Session = Depends(database), user: uuid.UUID = Depends(authenticated_user)):
        route = configured_route()
        value = await app.state.gateway.discover_video()
        access(request, db, user, route)
        return value

    @router.post("/jobs", status_code=201)
    async def submit(input: VideoSubmission | OmniSubmission, request: Request, db: Session = Depends(database), user: uuid.UUID = Depends(authenticated_user)):
        if isinstance(input, OmniSubmission):
            from .media_directions import checked_direction
            input = checked_direction(input)
        original = input.model_dump(mode="json", exclude={"requestId"})
        if isinstance(input, OmniSubmission):
            if not input.silent:
                original.pop("silent")
            if not input.videoInputId:
                original.pop("videoInputId")
        try:
            request_digest = hashlib.sha256(json.dumps(original, sort_keys=True, allow_nan=False).encode()).hexdigest()
        except (ValueError, TypeError):
            raise HTTPException(422, "Invalid video parameters") from None
        cached = existing_request(db, user, input.requestId, request_digest, "video.generate")
        if cached is not None:
            return view(cached, db)
        # Reject another account's input before any shared upstream call.
        references = {role: owned_input(db, handle, user) for role, handle in input.imageInputs.items()}
        video_id = input.videoInputId if isinstance(input, OmniSubmission) else None
        if video_id:
            if video_id in input.imageInputs.values():
                raise HTTPException(422, "Video and image must be separate inputs")
            references["source_video"] = owned_input(db, video_id, user)

        def verify(row):
            if video_id and row.id == video_id:
                if (os.getenv("STUDIO_VIDEO_POSTPROCESS_ENABLED", "false").lower() != "true"
                    or row.owner_user_id != user or not usable(row) or row.mime_type != "video/mp4"
                    or not row.size_bytes or row.size_bytes > 64 * 1024**2):
                    raise HTTPException(409, "Source video unavailable")
            else:
                available_image(row, user)

        for row in references.values():
            verify(row)
        db.rollback()
        route = configured_route()
        discovery = await app.state.gateway.discover_video()
        access(request, db, user, route)
        omni = isinstance(input, OmniSubmission)
        if omni:
            if discovery.get("omni") is not True:
                raise HTTPException(409, "Gemini video unavailable")
            selected = {"id": input.workflowId, "video": {"mode": input.mode}}
            parameters = {k: v for k, v in original.items() if k not in {"workflowId", "imageInputs", "videoInputId"}}
        else:
            selected = next((item for item in discovery.get("workflows", []) if item["id"] == input.workflowId), None)
            if (discovery.get("available") is not True or discovery.get("managedInputReady") is not True
                or not selected or not selected["selectable"] or selected.get("recipeSchema") != 11
                or selected.get("definitionVersion") != input.definitionVersion
                or selected.get("definitionDigest") != input.definitionDigest):
                raise HTTPException(409, "Video recipe unavailable; refresh and select it again")
            try:
                parameters = video_parameters(selected, original)
            except (ValueError, TypeError, KeyError):
                raise HTTPException(422, "Unsupported video parameters or image roles") from None
        quota_guard(db)
        for row in sorted(references.values(), key=lambda item: item.id.int):
            db.refresh(row, with_for_update=True)
            verify(row)
        snapshot = {**original, "additionalParameters": {key: value for key, value in parameters.items() if key not in references},
                    "videoMode": selected["video"]["mode"], "snapshotVersion": 4}
        execution = Execution(user_id=user, workflow=selected["id"], category="video", operation="video.generate", request_snapshot=snapshot)
        db.add(execution)
        try:
            db.flush()
            for role, row in references.items():
                db.add(ExecutionInput(execution_id=execution.id, role=role, input_id=row.id))
            db.add(GenerationRequestRecord(user_id=user, request_id=input.requestId, execution_id=execution.id, request_digest=request_digest))
            db.commit()
        except IntegrityError:
            db.rollback()
            cached = existing_request(db, user, input.requestId, request_digest, "video.generate")
            if cached is None:
                raise HTTPException(503, "Video request admission could not be confirmed") from None
            return view(cached, db)
        try:
            upstream = dict(parameters)
            for role, row in references.items():
                upstream[role] = await check_input(app.state.gateway, row)
            if omni:
                upstream["references"] = [upstream.pop(role) for role in references]
                workflow = await app.state.gateway.build_omni(upstream)
            else:
                workflow = await app.state.gateway.build_selected(selected, upstream)
            access(request, db, user, route)
            for row in references.values():
                db.refresh(row)
                verify(row)
        except (GatewayError, HTTPException):
            set_status(db, execution, "failed")
            raise
        # The request and every input fence were persisted before this one POST.
        try:
            job = await app.state.gateway.submit(workflow)
            if (type(job) is not dict or type(job.get("job_id")) is not str
                or not re.fullmatch(r"[a-f0-9]{32}", job["job_id"])
                or type(job.get("status")) is not str
                or job.get("operation") != "video.generate" or job.get("workflow_id") != workflow
                or job.get("status") not in {"queued", "running", "completed", "failed", "cancelled", "unknown"}):
                raise GatewayError("upstream_failure")
            execution.upstream_job_id = job["job_id"]
            set_status(db, execution, job["status"])
        except GatewayError as error:
            job = None
            set_status(db, execution, "busy" if error.code == "busy" else "submission_unknown")
        access(request, db, user, route)
        return view(execution, db, job)

    @router.get("/requests/{request_id}")
    def request_status(request_id: uuid.UUID, db: Session = Depends(database), user: uuid.UUID = Depends(authenticated_user)):
        execution = existing_request(db, user, request_id, operation="video.generate")
        if execution is None:
            raise HTTPException(404)
        return view(execution, db)

    app.include_router(router)
    return submit
