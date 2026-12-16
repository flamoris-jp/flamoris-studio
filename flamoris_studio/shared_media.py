"""Scoped draft and generation operations. The browser cannot assert an external identity."""

import json
import os
import re
import secrets
import uuid

from fastapi import Depends, HTTPException, Request
from fastapi.responses import JSONResponse
from sqlalchemy import select

from .auth import authenticated_user, current_user, database
from .db import Execution, MediaDraft, User
from .external_import import configured_binding, provenance
from .files_media import Source, import_file
from .managed_inputs import owned_input, usable
from .media_directions import Draft

INTERNAL = "/internal/v1/studio/media"


def exact(data, *fields):
    if type(data) is not dict or set(data) != set(fields):
        raise ValueError()


def delegate(request, db, actor):
    token = os.getenv("STUDIO_MEDIA_TOKEN", "")
    if (
        request.url.path != INTERNAL
        or request.cookies
        or request.headers.get("origin")
        or not re.fullmatch(r"[!-~]{32,512}", token)
        or not secrets.compare_digest(
            request.headers.get("authorization", "").encode(),
            ("Bearer " + token).encode(),
        )
    ):
        raise HTTPException(403)
    for uid in json.loads(os.getenv("STUDIO_MEDIA_USERS", "[]")):
        owner = uuid.UUID(uid)
        if configured_binding(owner)[0] == actor and db.get(User, owner):
            return owner
    raise HTTPException(403)


def check_inputs(db, user, draft):
    for m in [*draft.images, draft.clip]:
        if m and m.id:
            item = owned_input(db, m.id, user)
            if not usable(item) or (
                item.mime_type != "video/mp4"
                if m is draft.clip
                else item.mime_type not in {"image/jpeg", "image/png", "image/webp"}
            ):
                raise HTTPException(409, "Expired or incompatible reference")


def mount_media(app, nano, image_submit, video_submit, result, new_input, create_model):
    async def execute(request, db, user, action, payload, external):
        if action == "files" and external:
            return await import_file(request, db, user, Source.model_validate(payload))
        if action == "reuse" and external:
            exact(payload, "assetId")
            item = await new_input(create_model(**payload), request, db, user)
            return {
                "id": item["id"],
                "mime_type": item["mimeType"],
                "size_bytes": item["sizeBytes"],
            }
        if action in ("list", "history"):
            exact(payload, "kind")
            kind = payload["kind"]
            if kind not in ("image", "video"):
                raise ValueError()
            if action == "history":
                rows = db.scalars(
                    select(Execution)
                    .where(
                        Execution.user_id == user,
                        Execution.category == kind,
                        Execution.source == "generation",
                    )
                    .order_by(Execution.submitted_at.desc())
                    .limit(24)
                )
                return {
                    "items": [
                        {
                            "executionId": str(r.id),
                            "state": r.last_known_status,
                            "workflow": r.workflow,
                            "submittedAt": r.submitted_at.isoformat(),
                        }
                        for r in rows
                    ]
                }
            rows = db.scalars(
                select(MediaDraft)
                .where(MediaDraft.owner == user, MediaDraft.kind == kind)
                .order_by(MediaDraft.created_at.desc())
                .limit(50)
            )
            return {
                "items": [
                    {"id": str(r.id), "name": r.name, "claimed": r.claimed}
                    for r in rows
                ]
            }
        if action == "result" and external:
            exact(payload, "executionId")
            value = await result(uuid.UUID(payload["executionId"]), request, db, user)
            if value["category"] not in ("image", "video"):
                raise HTTPException(404)
            return {
                "executionId": value["id"],
                "state": value["state"],
                "assets": [
                    {
                        k: a[k]
                        for k in (
                            "id",
                            "displayName",
                            "mimeType",
                            "sizeBytes",
                            "width",
                            "height",
                        )
                    }
                    for a in value["assets"]
                ],
            }
        if action in ("save", "compile"):
            exact(payload, "name", "draft")
            draft = Draft.model_validate(payload["draft"])
            draft.check()
            name = payload["name"].strip()
            if not 1 <= len(name) <= 80:
                raise ValueError()
            check_inputs(db, user, draft)
            if action == "compile":
                return {"preview": draft.compile(uuid.UUID(int=0), nano)[1]}
            row = MediaDraft(
                owner=user,
                kind=draft.kind,
                name=name,
                values_json=draft.model_dump(mode="json"),
            )
            db.add(row)
            db.flush()
            key = str(row.id)
            db.commit()
            return {"id": key, "name": name}
        if action not in ("get", "preview", "submit"):
            raise ValueError()
        if action == "submit":
            exact(payload, "id", "preview_digest", "accept_google_charge")
            if not external or payload["accept_google_charge"] is not True:
                raise HTTPException(403)
        else:
            exact(payload, "id")
        query = select(MediaDraft).where(
            MediaDraft.id == uuid.UUID(payload["id"]), MediaDraft.owner == user
        )
        row = db.scalar(query.with_for_update() if action == "submit" else query)
        if row is None:
            raise HTTPException(404)
        draft = Draft.model_validate(row.values_json)
        if action == "get":
            return {
                "id": str(row.id),
                "name": row.name,
                "draft": draft.model_dump(mode="json", exclude_none=True),
            }
        check_inputs(db, user, draft)
        model, preview = draft.compile(row.id, nano)
        if action == "preview":
            return {"preview": preview}
        if row.claimed or payload["preview_digest"] != preview["digest"]:
            raise HTTPException(409)
        # Commit before crossing the paid boundary. Uncertain submissions stay claimed.
        row.claimed = True
        db.commit()
        if current_user(request, db) != user:
            raise HTTPException(403)
        send = image_submit if draft.kind == "image" else video_submit
        value = await send(model, request, db, user)
        return {"executionId": value["id"], "state": value["state"]}

    async def handle(request, db, user=None):
        external = user is None
        try:
            body = bytearray()
            async for block in request.stream():
                if len(body) + len(block) > 32768:
                    raise HTTPException(413)
                body.extend(block)
            data = json.loads(body)
            if external:
                exact(data, "actor", "action", "payload")
                actor = provenance(data["actor"])
                user = delegate(request, db, actor)
                request.state.studio_actor = actor
                db.rollback()
            else:
                exact(data, "action", "payload")
            output = await execute(
                request, db, user, data["action"], data["payload"], external
            )
            if external and delegate(request, db, actor) != user:
                raise HTTPException(403)
            return JSONResponse(output, headers={"Cache-Control": "private, no-store"})
        except (ValueError, TypeError, KeyError, AttributeError, RecursionError):
            raise HTTPException(422, "Invalid media draft or reference") from None

    @app.post(INTERNAL, include_in_schema=False)
    async def private(request: Request, db=Depends(database)):
        return await handle(request, db)

    @app.post("/api/generation/media")
    async def browser(
        request: Request, db=Depends(database), user=Depends(authenticated_user)
    ):
        return await handle(request, db, user)
