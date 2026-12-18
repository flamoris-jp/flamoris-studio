"""Read exactly one pinned Files revision into an owned Studio managed input."""

import asyncio
import hashlib
import json
import os
import re

import httpx
from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field

from .auth import current_user
from .input_uploads import MAX_UPLOAD_BYTES, publish_upload
from .managed_inputs import reserve


class Source(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    root_id: str = Field(pattern=r"^[a-z][a-z0-9_-]{0,47}$")
    path: str = Field(min_length=1, max_length=1024)
    revision: str = Field(pattern=r"^sha256:[a-f0-9]{64}$")
    sha256: str = Field(pattern=r"^sha256:[a-f0-9]{64}$")
    size_bytes: int = Field(gt=0, le=MAX_UPLOAD_BYTES)


def connection():
    origin = os.getenv("STUDIO_FILES_ORIGIN", "")
    key = os.getenv("STUDIO_FILES_TOKEN", "")
    if not re.fullmatch(
        r"https://[A-Za-z0-9.-]+(?::[0-9]{1,5})?", origin
    ) or not re.fullmatch(r"[!-~]{32,512}", key):
        raise HTTPException(503)
    return origin, key


async def exchange_usage():
    origin, key = connection()
    try:
        async with asyncio.timeout(6), httpx.AsyncClient(base_url=origin, trust_env=False, timeout=5) as client:
            async with client.stream("GET", "/api/v1/exchange/usage", headers={
                "Authorization": "Bearer " + key, "Accept-Encoding": "identity"
            }) as response:
                response.raise_for_status()
                data = json.loads(await read_limited(response, 4096))
        return usage_fields(data)
    except (httpx.HTTPError, TimeoutError, ValueError, TypeError, KeyError):
        raise HTTPException(503, "Files exchange unavailable") from None


def usage_fields(data):
    fields = ("active", "job_limit", "history", "reserved_bytes", "quota_bytes",
              "free_bytes", "reserve_bytes", "file_bytes", "grace_seconds")
    if any(type(data[k]) is not int or not 0 <= data[k] <= 2**53-1 for k in fields):
        raise ValueError()
    if data["blocked_by"] not in (None, "job_limit", "reserved_bytes", "disk_space"):
        raise ValueError()
    if type(data["automatic_copies"]) is not bool:
        raise ValueError()
    immediate = data.get("cloud_on_ack", False)
    if type(immediate) is not bool:
        raise ValueError()
    return {k: data[k] for k in (*fields, "blocked_by", "automatic_copies")} | {"cloud_on_ack": immediate}


def scope(user, source):
    origin, key = connection()
    folders = json.loads(os.getenv("STUDIO_FILES_FOLDERS", "{}"))
    folder = folders.get(str(user))
    parts = source.path.split("/")
    if (
        not isinstance(folder, dict)
        or not folder.get("prefix")
        or source.root_id != folder.get("root_id")
        or not source.path.startswith(folder["prefix"].rstrip("/") + "/")
        or any(not p or p.startswith(".") or len(p.encode()) > 240 for p in parts)
        or re.search(r"[\\:\x00-\x1f\x7f]", source.path)
    ):
        raise HTTPException(403)
    return origin, key


async def read_limited(response, bound):
    if response.headers.get("content-encoding"):
        raise ValueError()
    buf = bytearray()
    async for chunk in response.aiter_bytes(65536):
        if len(buf) + len(chunk) > bound:
            raise ValueError()
        buf.extend(chunk)
    return bytes(buf)


async def download(client, key, source):
    binding = source.model_dump()
    async with client.stream(
        "POST",
        "/api/v1/transfers/download",
        json=binding,
        headers={"Authorization": "Bearer " + key, "Accept-Encoding": "identity"},
    ) as res:
        if res.status_code != 200:
            raise ValueError()
        value = json.loads(await read_limited(res, 65536))
    lease = value["_transport"]
    path = lease["path"]
    auth = lease["authorization"]
    if (
        value["file"] != binding
        or value["direction"] != "download"
        or not re.fullmatch(r"/api/v1/binary/[a-f0-9-]{36}", path)
        or path.split("/")[-1] != value["transfer_id"]
        or not re.fullmatch(r"FilesTransfer [A-Za-z0-9_-]{43}", auth)
    ):
        raise ValueError()
    size = source.size_bytes
    etag = '"' + source.sha256 + '"'
    async with client.stream(
        "GET",
        path,
        headers={
            "Authorization": auth,
            "If-Match": etag,
            "Accept-Encoding": "identity",
            "Range": f"bytes=0-{size - 1}",
        },
    ) as res:
        if (
            res.status_code != 206
            or res.headers.get("etag") != etag
            or res.headers.get("x-files-sha256") != source.sha256
            or res.headers.get("content-range") != f"bytes 0-{size - 1}/{size}"
            or res.headers.get("content-length") != str(size)
        ):
            raise ValueError()
        data = await read_limited(res, size)
    if (
        len(data) != size
        or "sha256:" + hashlib.sha256(data).hexdigest() != source.sha256
    ):
        raise ValueError()
    return data


async def import_file(request, db, user, source):
    app = request.app
    mime = {
        "png": "image/png",
        "jpg": "image/jpeg",
        "jpeg": "image/jpeg",
        "webp": "image/webp",
        "mp4": "video/mp4",
    }.get(source.path.rsplit(".", 1)[-1].lower())
    if not mime or (
        mime == "video/mp4"
        and os.getenv("STUDIO_VIDEO_POSTPROCESS_ENABLED", "").lower() != "true"
    ):
        raise HTTPException(415)
    origin, key = scope(user, source)
    db.rollback()
    if app.state.input_upload_lock.locked():
        raise HTTPException(409)
    async with app.state.input_upload_lock, asyncio.timeout(90):
        try:
            async with httpx.AsyncClient(
                base_url=origin, timeout=25, follow_redirects=False, trust_env=False
            ) as client:
                data = await download(client, key, source)
        except (httpx.HTTPError, ValueError, TypeError, KeyError):
            raise HTTPException(409, "Files revision unavailable or changed") from None
        if current_user(request, db) != user or scope(user, source) != (origin, key):
            raise HTTPException(403)
        row = reserve(
            db,
            user,
            None,
            app.state.input_limits,
            mime_type=mime,
            upload_bytes=len(data),
        )
        row.checksum = source.sha256[7:]
        db.commit()
        result = await publish_upload(app, db, row, data)
        db.rollback()
        if current_user(request, db) != user:
            raise HTTPException(403)
        return {
            "id": result["id"],
            "name": source.path.split("/")[-1],
            "mime_type": mime,
            "size_bytes": len(data),
            "sha256": source.sha256,
        }
