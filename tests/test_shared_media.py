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


def test_files_to_motion_draft_and_browser_equivalence(clients, monkeypatch):
    import time
    from flamoris_studio import files_media
    from flamoris_studio.media_directions import Draft, checked_direction
    from flamoris_studio.app import NanoRequest

    a, b, gateway, factory = clients
    ca = register(a, "motion@example.test")
    with factory() as db:
        uid = str(db.scalar(select(User.id)))
    actor = {"issuer": "hub", "subject": "maker"}
    token = "t" * 44
    for k, v in {
        "STUDIO_MEDIA_TOKEN": token,
        "STUDIO_MEDIA_USERS": json.dumps([uid]),
        "STUDIO_EXTERNAL_BINDINGS": json.dumps([{"user_id": uid, **actor}]),
        "STUDIO_GENERATION_ENDPOINT": "https://generation.example/api/v1/generation",
        "STUDIO_GENERATION_TOKEN": "z" * 40,
        "STUDIO_VIDEO_POSTPROCESS_ENABLED": "true",
        "STUDIO_FILES_ORIGIN": "https://files.example",
        "STUDIO_FILES_TOKEN": "f" * 40,
        "STUDIO_FILES_FOLDERS": json.dumps(
            {uid: {"root_id": "assets", "prefix": "shots"}}
        ),
    }.items():
        monkeypatch.setenv(k, v)

    def call(action, **payload):
        return b.post(
            INTERNAL,
            headers={"Authorization": "Bearer " + token},
            json={"actor": actor, "action": action, "payload": payload},
        )

    blobs = {
        "shots/start.png": gateway.image,
        "shots/doll.mp4": b"private motion fixture",
    }
    seen = []

    async def read(client, key, source):
        seen.append(source.path)
        return blobs[source.path]

    async def upload(key, data, mime):
        return {
            "input_id": key,
            "source_asset_id": None,
            "source_kind": "upload",
            "media_kind": mime.split("/")[0],
            "mime_type": mime,
            "size_bytes": len(data),
            "sha256": hashlib.sha256(data).hexdigest(),
            "created_at": time.time(),
            "expires_at": time.time() + 3600,
        }

    monkeypatch.setattr(files_media, "download", read)
    gateway.upload_input = upload
    refs = []
    for path, data in blobs.items():
        digest = "sha256:" + hashlib.sha256(data).hexdigest()
        payload = dict(
            root_id="assets",
            path=path,
            size_bytes=len(data),
            revision=digest,
            sha256=digest,
        )
        assert (
            call("files", **{**payload, "path": "shots/../private.png"}).status_code
            == 403
        )
        item = call("files", **payload)
        assert item.status_code == 200, item.text
        assert set(item.json()) == {"id", "name", "size_bytes", "sha256", "mime_type"}
        assert item.json()["sha256"] == digest and data not in item.content
        refs.append(item.json()["id"])
    assert seen == list(blobs)
    draft = {
        "kind": "video",
        "mode": "motion",
        "prompt": "【湖】を背景に【Doll】の動きで踊る。",
        "aspect": "16:9",
        "resolution": "720p",
        "duration": 5,
        "silent": True,
        "images": [{"id": refs[0], "name": "湖", "role": "背景"}],
        "clip": {"id": refs[1], "name": "Doll"},
    }
    key = call("save", name="Motion", draft=draft).json()["id"]
    preview = call("preview", id=key).json()["preview"]
    assert (
        "Video = 【Doll】" in preview["text"]
        and "Image 1 = 【湖】 — environment and lighting" in preview["text"]
    )
    assert preview["output_micro_usd"] == [350000, 350000]
    web = a.post(
        "/api/generation/media",
        headers={"X-CSRF-TOKEN": ca},
        json={"action": "get", "payload": {"id": key}},
    )
    model, check = Draft.model_validate(web.json()["draft"]).compile(
        uuid.UUID(key), NanoRequest
    )
    assert check == preview
    assert (
        checked_direction(model.model_copy(update={"direction": draft})).model_dump()
        == model.model_dump()
    )
    assert gateway.submit_count == 0


def test_image_mask_and_layer_preview_contract():
    from fastapi import HTTPException
    from flamoris_studio.app import NanoRequest
    from flamoris_studio.media_directions import Draft, checked_direction

    base = {"id": str(uuid.uuid4()), "name": "湖", "role": "背景"}
    mask = {"id": str(uuid.uuid4()), "name": "選択"}
    value = {
        "kind": "image",
        "mode": "edit",
        "images": [base, mask],
        "resolution": "1K",
        "aspect": "16:9",
        "prompt": "【湖】に小舟を追加",
    }
    model, preview = Draft.model_validate(value).compile(uuid.uuid4(), NanoRequest)
    assert model.mask_edit and preview["text"].startswith("Edit only the white area")
    assert "Image 2 = 【選択】" in preview["text"]
    assert (
        checked_direction(model.model_copy(update={"direction": value})).prompt
        == model.prompt
    )
    with pytest.raises(HTTPException):
        checked_direction(
            model.model_copy(update={"direction": value, "prompt": "changed"})
        )
    layers = {**value, "mode": "layers", "images": [base]}
    model, preview = Draft.model_validate(layers).compile(uuid.uuid4(), NanoRequest)
    assert model.layers and preview["output_micro_usd"] == [100800, 201600]


def test_omni_default_resolution_and_price():
    from flamoris_studio.app import NanoRequest
    from flamoris_studio.media_directions import Draft
    from flamoris_studio.video import OmniSubmission

    value = {"kind": "video", "mode": "text", "prompt": "Ocean", "aspect": "16:9", "duration": 3}
    model, preview = Draft.model_validate(value).compile(uuid.uuid4(), NanoRequest)
    assert model.resolution == "1080p"
    assert preview["output_micro_usd"] == [312000, 312000]
    payload = model.model_dump(exclude={"resolution"})
    assert OmniSubmission.model_validate(payload).resolution == "1080p"
    for choice in ("360p", "720p"):
        saved = Draft.model_validate({**value, "resolution": choice})
        assert saved.compile(uuid.uuid4(), NanoRequest)[0].resolution == choice
