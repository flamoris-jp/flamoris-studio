"""Owner-scoped native video postprocessing, with one shared generation job fence."""
import hashlib
import json
import os
import re
import uuid
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError
from .auth import authenticated_user, current_user, database
from .db import Execution, ExecutionInput, GenerationRequestRecord
from .gateway import GatewayError
from .generation_requests import existing_request
from .managed_inputs import check_input, owned_input, quota_guard, usable
from .postprocess_contract import OPERATION, PROFILES, RIFE, SEEDVR2


class Submission(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    requestId: uuid.UUID = Field(strict=False)
    sourceInputId: uuid.UUID = Field(strict=False)
    mode: Literal["interpolate", "upscale"]
    width: int | None = Field(default=None, ge=64, le=1920, multiple_of=2)
    height: int | None = Field(default=None, ge=64, le=1920, multiple_of=2)
    seed: int | None = Field(default=None, ge=0, le=4294967295)

    @model_validator(mode="after")
    def mode_fields(self):
        if self.mode == "interpolate" and any(x is not None for x in (self.width, self.height, self.seed)):
            raise ValueError("RIFE preserves dimensions and has no seed")
        if self.mode == "upscale" and (self.width is None or self.height is None or self.width * self.height > 1920*1080):
            raise ValueError("SeedVR2 requires bounded target dimensions")
        return self


def enabled():
    return os.getenv("STUDIO_VIDEO_POSTPROCESS_ENABLED", "false").lower() == "true"


def configured_route():
    return tuple(os.getenv(key, "") for key in ("STUDIO_GENERATION_ENDPOINT", "STUDIO_GENERATION_TOKEN",
        "STUDIO_GENERATION_NAMESPACE", "STUDIO_VIDEO_POSTPROCESS_ENABLED"))


def access(request, db, user, route):
    db.rollback()
    if current_user(request, db) != user:
        raise HTTPException(401)
    if configured_route() != route:
        raise HTTPException(409, "Video postprocess configuration changed")


def available_video(row, user):
    if (row.owner_user_id != user or not usable(row) or row.mime_type != "video/mp4"
            or not row.size_bytes or row.size_bytes > 64 * 1024**2):
        raise HTTPException(409, "Source video unavailable")


def mount_video_postprocess(app, view, set_status):
    router = APIRouter(prefix="/api/generation/video/postprocess")

    @router.get("/discovery")
    async def discovery(request: Request, db: Session = Depends(database), user: uuid.UUID = Depends(authenticated_user)):
        route = configured_route()
        result = await app.state.gateway.discover_postprocess() if enabled() else {"interpolate": False, "upscale": False}
        access(request, db, user, route)
        return result

    @router.post("/jobs", status_code=201)
    async def submit(input: Submission, request: Request, db: Session = Depends(database),
                     user: uuid.UUID = Depends(authenticated_user)):
        template = RIFE if input.mode == "interpolate" else SEEDVR2
        original = input.model_dump(mode="json", exclude={"requestId"}, exclude_none=True)
        digest = hashlib.sha256(json.dumps([original, PROFILES[template]], sort_keys=True, allow_nan=False).encode()).hexdigest()
        cached = existing_request(db, user, input.requestId, digest, OPERATION)
        if cached is not None:
            return view(cached, db)
        source = owned_input(db, input.sourceInputId, user)
        available_video(source, user)
        db.rollback()
        route = configured_route()
        if not enabled() or (await app.state.gateway.discover_postprocess()).get(input.mode) is not True:
            raise GatewayError("unavailable")
        access(request, db, user, route)
        quota_guard(db)
        db.refresh(source, with_for_update=True)
        available_video(source, user)
        snapshot = {**original, "postprocessProfile": PROFILES[template][0], "sourceSha256": source.checksum, "snapshotVersion": 1}
        if input.mode == "upscale":
            snapshot["seed"] = input.seed if input.seed is not None else 42
        execution = Execution(user_id=user, workflow=template, category="video", operation=OPERATION, request_snapshot=snapshot)
        db.add(execution)
        try:
            db.flush()
            db.add(ExecutionInput(execution_id=execution.id, role="source_video", input_id=source.id))
            db.add(GenerationRequestRecord(user_id=user, request_id=input.requestId, execution_id=execution.id, request_digest=digest))
            db.commit()
        except IntegrityError:
            db.rollback()
            cached = existing_request(db, user, input.requestId, digest, OPERATION)
            if cached is None:
                raise HTTPException(503, "Postprocess request admission could not be confirmed") from None
            return view(cached, db)
        try:
            parameters = {"source_video": await check_input(app.state.gateway, source)}
            if input.mode == "upscale":
                parameters.update(width=input.width, height=input.height, seed=snapshot["seed"])
            workflow = await app.state.gateway.build_postprocess(template, parameters)
            access(request, db, user, route)
            db.refresh(source)
            available_video(source, user)
        except (GatewayError, HTTPException):
            set_status(db, execution, "failed")
            raise
        try:
            job = await app.state.gateway.submit(workflow)
            if (type(job) is not dict or type(job.get("job_id")) is not str
                or not re.fullmatch(r"[a-f0-9]{32}", job["job_id"])
                or job.get("operation") != OPERATION or job.get("workflow_id") != workflow
                or job.get("status") not in {"queued", "running", "completed", "failed", "cancelled", "unknown"}):
                raise GatewayError("upstream_failure")
            execution.upstream_job_id = job["job_id"]
            set_status(db, execution, job["status"])
        except GatewayError as error:
            # Only the Controller's explicit validation rejection proves that no
            # generation POST was accepted. Transport/acknowledgement failures
            # remain uncertain and must never trigger an automatic replay.
            state = {"busy": "busy", "validation": "failed"}.get(error.code, "submission_unknown")
            set_status(db, execution, state)
            if error.code == "validation":
                access(request, db, user, route)
                detail = "Video input or settings were rejected before generation."
                if input.mode == "upscale":
                    detail += " SeedVR2 requires proportional enlargement up to 4x; check the target width and height."
                raise HTTPException(422, detail) from None
        access(request, db, user, route)
        return view(execution, db)

    @router.get("/requests/{request_id}")
    def request_status(request_id: uuid.UUID, db: Session = Depends(database), user: uuid.UUID = Depends(authenticated_user)):
        execution = existing_request(db, user, request_id, operation=OPERATION)
        if execution is None:
            raise HTTPException(404)
        return view(execution, db)

    app.include_router(router)
