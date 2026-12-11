"""Owner-scoped SeedVC operations over the existing generation authority."""
import hashlib
import json
import os
import re
import uuid
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session
from pydantic import Field
from sqlalchemy.exc import IntegrityError
from .auth import authenticated_user, current_user, database
from .db import Execution, ExecutionInput, GenerationRequestRecord
from .gateway import GatewayError
from .generation_requests import existing_request
from .managed_inputs import check_input, owned_input, quota_guard, usable
from .voice_contract import OPERATION, PROOF, TEMPLATE, VoiceParameters


class VoiceSubmission(VoiceParameters):
    requestId: uuid.UUID = Field(strict=False)
    sourceInputId: uuid.UUID = Field(strict=False)
    referenceInputId: uuid.UUID = Field(strict=False)


def configured_route():
    return tuple(os.getenv(key, "") for key in ("STUDIO_GENERATION_ENDPOINT",
        "STUDIO_GENERATION_TOKEN", "STUDIO_GENERATION_NAMESPACE", "STUDIO_VOICE_ENABLED"))


def enabled():
    return os.getenv("STUDIO_VOICE_ENABLED", "false").lower() == "true"


def access(request, db, user, route):
    db.rollback()
    if current_user(request, db) != user:
        raise HTTPException(401)
    if configured_route() != route:
        raise HTTPException(409, "Voice conversion configuration changed")


def available_audio(row, user):
    if (row.owner_user_id != user or not usable(row) or row.mime_type != "audio/wav"
            or not row.size_bytes or row.size_bytes > 8 * 1024**2):
        raise HTTPException(409, "Audio input unavailable")


def mount_voice(app, view, set_status):
    router = APIRouter(prefix="/api/generation/voice")

    @router.get("/discovery")
    async def discovery(request: Request, db: Session = Depends(database), user: uuid.UUID = Depends(authenticated_user)):
        route = configured_route()
        value = await app.state.gateway.discover_voice() if enabled() else {"available": False}
        access(request, db, user, route)
        return value

    @router.post("/jobs", status_code=201)
    async def submit(input: VoiceSubmission, request: Request, db: Session = Depends(database),
                     user: uuid.UUID = Depends(authenticated_user)):
        original = input.model_dump(mode="json", exclude={"requestId"})
        digest = hashlib.sha256(json.dumps([original, PROOF], sort_keys=True, allow_nan=False).encode()).hexdigest()
        cached = existing_request(db, user, input.requestId, digest, OPERATION)
        if cached is not None:
            return view(cached, db)
        references = {"source_audio": owned_input(db, input.sourceInputId, user),
                      "reference_audio": owned_input(db, input.referenceInputId, user)}
        for row in references.values():
            available_audio(row, user)
        db.rollback()
        route = configured_route()
        if not enabled() or (await app.state.gateway.discover_voice()).get("available") is not True:
            raise GatewayError("unavailable")
        access(request, db, user, route)
        quota_guard(db)
        for row in sorted(references.values(), key=lambda item: item.id.int):
            db.refresh(row, with_for_update=True)
            available_audio(row, user)
        execution = Execution(user_id=user, workflow=TEMPLATE, category="speech", operation=OPERATION,
                              request_snapshot={**original, "voiceContract": PROOF, "snapshotVersion": 1})
        db.add(execution)
        try:
            db.flush()
            for role, row in references.items():
                db.add(ExecutionInput(execution_id=execution.id, role=role, input_id=row.id))
            db.add(GenerationRequestRecord(user_id=user, request_id=input.requestId, execution_id=execution.id, request_digest=digest))
            db.commit()
        except IntegrityError:
            db.rollback()
            cached = existing_request(db, user, input.requestId, digest, OPERATION)
            if cached is None:
                raise HTTPException(503, "Voice request admission could not be confirmed") from None
            return view(cached, db)
        try:
            parameters = input.model_dump(exclude={"requestId", "sourceInputId", "referenceInputId"})
            for role, row in references.items():
                parameters[role] = await check_input(app.state.gateway, row)
            workflow = await app.state.gateway.build_voice(parameters)
            access(request, db, user, route)
            for row in references.values():
                db.refresh(row)
                available_audio(row, user)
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
            set_status(db, execution, "busy" if error.code == "busy" else "submission_unknown")
        access(request, db, user, route)
        return view(execution, db)

    @router.get("/requests/{request_id}")
    def request_status(request_id: uuid.UUID, db: Session = Depends(database), user: uuid.UUID = Depends(authenticated_user)):
        cached = existing_request(db, user, request_id, operation=OPERATION)
        if cached is None:
            raise HTTPException(404)
        return view(cached, db)

    app.include_router(router)
