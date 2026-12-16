import hashlib
import json
import uuid

import httpx
import pytest
from sqlalchemy import select
from test_studio import clients, register

from flamoris_studio.db import User
from flamoris_studio.files_media import Source, download
from flamoris_studio.shared_media import INTERNAL

__all__ = ["clients"]


@pytest.mark.parametrize("corrupt", [False, True])
@pytest.mark.asyncio
async def test_files_verified_stream(corrupt):
    blob = b"fixture"
    digest = "sha256:" + hashlib.sha256(blob).hexdigest()
    src = Source(
        root_id="assets",
        path="shots/lake.png",
        size_bytes=len(blob),
        revision=digest,
        sha256=digest,
    )
    transfer = str(uuid.uuid4())
    lease = "FilesTransfer " + "a" * 43

    def handler(req):
        if req.method == "POST":
            assert json.loads(req.content) == src.model_dump()
            assert req.headers["authorization"] == "Bearer private"
            return httpx.Response(
                200,
                json={
                    "direction": "download",
                    "file": src.model_dump(),
                    "transfer_id": transfer,
                    "_transport": {
                        "path": "/api/v1/binary/" + transfer,
                        "authorization": lease,
                    },
                },
            )
        assert req.headers["authorization"] == lease
        assert req.headers["range"] == "bytes=0-6"
        return httpx.Response(
            206,
            content=b"changed" if corrupt else blob,
            headers={
                "Content-Range": "bytes 0-6/7",
                "ETag": '"' + digest + '"',
                "X-Files-SHA256": digest,
            },
        )

    async with httpx.AsyncClient(
        base_url="https://files.example", transport=httpx.MockTransport(handler)
    ) as client:
        if corrupt:
            with pytest.raises(ValueError):
                await download(client, "private", src)
        else:
            assert await download(client, "private", src) == blob


def test_shared_account_preview_and_submission(clients, monkeypatch):
    a, b, gateway, factory = clients
    ca = register(a, "editor@example.test")
    cb = register(b, "other@example.test")
    with factory() as db:
        uid = str(db.scalar(select(User.id).where(User.email == "editor@example.test")))
    actor = {"issuer": "hub", "subject": "creator"}
    token = "a" * 40
    for k, v in {
        "STUDIO_MEDIA_TOKEN": token,
        "STUDIO_MEDIA_USERS": json.dumps([uid]),
        "STUDIO_EXTERNAL_BINDINGS": json.dumps([{"user_id": uid, **actor}]),
        "STUDIO_GENERATION_ENDPOINT": "https://generation.example/api/v1/generation",
        "STUDIO_GENERATION_TOKEN": "z" * 40,
    }.items():
        monkeypatch.setenv(k, v)

    def web(client, csrf, action, **payload):
        return client.post(
            "/api/generation/media",
            headers={"X-CSRF-TOKEN": csrf},
            json={"action": action, "payload": payload},
        )

    def call(action, payload, identity=actor, secret=token):
        b.cookies.clear()
        return b.post(
            INTERNAL,
            headers={"Authorization": "Bearer " + secret},
            json={"actor": identity, "action": action, "payload": payload},
        )

    draft = {
        "kind": "image",
        "mode": "normal",
        "aspect": "16:9",
        "resolution": "1K",
        "prompt": "Mountain lake",
    }
    saved = web(a, ca, "save", name="Lake", draft=draft)
    assert saved.status_code == 200, saved.text
    key = {"id": saved.json()["id"]}
    assert web(b, cb, "get", **key).status_code == 404
    assert call("get", key, secret="wrong").status_code == 403
    assert call("get", key, identity={**actor, "subject": "other"}).status_code == 403
    assert call("get", key).json()["draft"]["prompt"] == "Mountain lake"
    preview = call("preview", key).json()["preview"]
    assert preview["output_micro_usd"] == [33600, 33600]
    assert (
        call(
            "submit",
            {**key, "preview_digest": preview["digest"], "accept_google_charge": False},
        ).status_code
        == 403
    )
    calls = []

    async def ready():
        return True

    async def build(params):
        calls.append(params)
        return "built"

    gateway.nano_ready = ready
    gateway.build_nano = build
    pay = {**key, "preview_digest": preview["digest"], "accept_google_charge": True}
    assert call("submit", {**pay, "preview_digest": "changed"}).status_code == 409
    assert not calls
    submitted = call("submit", pay)
    assert submitted.status_code == 200, submitted.text
    assert call("submit", pay).status_code == 409
    assert len(calls) == 1
    assert (
        web(a, ca, "history", kind="image").json()["items"][0]["executionId"]
        == submitted.json()["executionId"]
    )
    assert (
        call(
            "save",
            {
                "name": "Take 2",
                "draft": {
                    **draft,
                    "kind": "video",
                    "mode": "text",
                    "duration": 5,
                    "resolution": "720p",
                },
            },
        ).status_code
        == 200
    )
    assert web(a, ca, "list", kind="video").json()["items"][0]["name"] == "Take 2"
