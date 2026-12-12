import hashlib
import time
import uuid
import pytest
from flamoris_studio.postprocess_contract import descriptor, qualified, checked_build, RIFE, SEEDVR2
from flamoris_studio.video_postprocess import Submission
from flamoris_studio.gateway import GatewayError
from test_studio import clients, register
from test_input_uploads import uploading


def test_descriptor_and_build():
    caps = {"capabilities": [{"id": "video.postprocess", "provider_id": "comfyui", "runtime_id": "comfyui", "available": True, "workflow_templates": [RIFE, SEEDVR2]}]}
    health = {"healthy": True, "managed_input_support": {"ready": True}}
    assert qualified({"descriptors": [descriptor(RIFE), descriptor(SEEDVR2)]}, caps, health) == {"interpolate": True, "upscale": True}
    parameters = {"source_video":"a"*32}
    assert checked_build({"schema_version":13,"template":RIFE,"parameters":parameters,"prompt":None,"workflow_id":"b"*32},RIFE,parameters) == "b"*32
    with pytest.raises(GatewayError):
        checked_build({"schema_version":14},RIFE,parameters)


def test_owner_replay_and_upload(clients, monkeypatch):
    a,b,gateway,factory = clients
    ca,cb = register(a,"post-a@example.test"),register(b,"post-b@example.test")
    monkeypatch.setenv("STUDIO_VIDEO_POSTPROCESS_ENABLED","true")
    original = uploading(gateway,factory)
    async def upload(key,data,mime):
        raw = await original(key,data,mime)
        raw["media_kind"] = "video"
        return raw
    gateway.upload_input = upload
    made = a.post("/api/generation/inputs/upload",content=b"synthetic mp4 fixture",headers={"Content-Type":"video/mp4","X-CSRF-TOKEN":ca})
    assert made.status_code == 201, made.text
    assert made.json()["thumbnailUrl"] is None
    body = {"requestId":str(uuid.uuid4()),"sourceInputId":made.json()["id"],"mode":"interpolate"}
    submissions = []
    async def discover(): return {"interpolate":True,"upscale":True}
    async def build(template,parameters):
        assert template == RIFE and len(parameters["source_video"]) == 32
        return "a"*32
    async def submit(workflow):
        submissions.append(workflow)
        return {"job_id":"b"*32,"workflow_id":workflow,"operation":"video.postprocess","status":"queued"}
    gateway.discover_postprocess,gateway.build_postprocess,gateway.submit = discover,build,submit
    path = "/api/generation/video/postprocess/jobs"
    assert b.post(path,json=body,headers={"X-CSRF-TOKEN":cb}).status_code == 404
    result = a.post(path,json=body,headers={"X-CSRF-TOKEN":ca})
    assert result.status_code == 201,result.text
    assert result.json()["operation"] == "video.postprocess"
    assert a.post(path,json=body,headers={"X-CSRF-TOKEN":ca}).json() == result.json()
    assert len(submissions) == 1
    assert a.delete("/api/generation/inputs/"+body["sourceInputId"],headers={"X-CSRF-TOKEN":ca}).status_code == 409


@pytest.mark.parametrize("values", [
    {"mode": "interpolate", "width": 1920},
    {"mode": "upscale", "width": 1920, "height": 1920},
    {"mode": "upscale", "width": 1919, "height": 1080},
    {"mode": "upscale", "width": 1920},
])
def test_reject_invalid_mode_parameters(values):
    with pytest.raises(ValueError):
        Submission.model_validate({"requestId": str(uuid.uuid4()), "sourceInputId": str(uuid.uuid4()), **values})


def test_use_existing_video_result_without_downloading_source(clients, monkeypatch):
    from test_video import setup
    a, b, gateway, factory, ca, cb, body, calls, submissions = setup(clients)
    monkeypatch.setenv("STUDIO_VIDEO_POSTPROCESS_ENABLED", "true")
    generated = a.post("/api/generation/video/jobs", json=body, headers={"X-CSRF-TOKEN":ca})
    assert generated.status_code == 201, generated.text
    asset = a.get("/api/executions/" + generated.json()["id"] + "/result").json()["assets"][0]
    async def snapshot(asset_id):
        key = uuid.uuid4().hex
        receipt = {"input_id": key, "source_asset_id": asset_id, "mime_type": "video/mp4",
                   "media_kind": "video", "size_bytes": 10, "sha256": hashlib.sha256(b"0123456789").hexdigest(),
                   "created_at": time.time(), "expires_at": time.time() + 80000}
        gateway.input_records[key] = receipt
        return receipt
    async def forbidden(*args, **kwargs):
        pytest.fail("Video snapshot should stay upstream; no preview download")
    gateway.create_input, gateway.prepare_asset, gateway.read_asset = snapshot, forbidden, forbidden
    assert b.post("/api/generation/inputs", json={"assetId":asset["id"]}, headers={"X-CSRF-TOKEN":cb}).status_code == 404
    made = a.post("/api/generation/inputs", json={"assetId":asset["id"]}, headers={"X-CSRF-TOKEN":ca})
    assert made.status_code == 201, made.text
    assert made.json()["mimeType"] == "video/mp4" and made.json()["thumbnailUrl"] is None
    assert made.json()["sourceAssetId"] == asset["id"]
    assert made.json()["available"]


@pytest.mark.parametrize("code,expected", [
    ("validation", "failed"), ("busy", "busy"),
    ("unavailable", "submission_unknown"), ("upstream_failure", "submission_unknown"),
    ("invalid_ack", "submission_unknown"),
])
def test_submit_rejection_preserves_request_and_unknown_fences(clients, monkeypatch, code, expected):
    from sqlalchemy import select
    from flamoris_studio.db import Execution, GenerationRequestRecord

    a, b, gateway, factory = clients
    csrf = register(a, "post-rejection@example.test")
    other_csrf = register(b, "post-other@example.test")
    monkeypatch.setenv("STUDIO_VIDEO_POSTPROCESS_ENABLED", "true")
    original = uploading(gateway, factory)

    async def upload(key, data, mime):
        receipt = await original(key, data, mime)
        receipt["media_kind"] = "video"
        return receipt

    async def discover():
        return {"interpolate": True, "upscale": True}

    async def build(template, parameters):
        return "a" * 32

    calls = []

    async def submit(workflow):
        calls.append(workflow)
        if code == "invalid_ack":
            return {"job_id": "invalid", "status": "queued"}
        raise GatewayError(code)

    gateway.upload_input = upload
    gateway.discover_postprocess = discover
    gateway.build_postprocess = build
    gateway.submit = submit
    made = a.post("/api/generation/inputs/upload", content=b"synthetic mp4 fixture",
                  headers={"Content-Type": "video/mp4", "X-CSRF-TOKEN": csrf})
    assert made.status_code == 201
    body = {"requestId": str(uuid.uuid4()), "sourceInputId": made.json()["id"],
            "mode": "upscale", "width": 1920, "height": 1080, "seed": 42}
    path = "/api/generation/video/postprocess/jobs"
    response = a.post(path, json=body, headers={"X-CSRF-TOKEN": csrf})
    assert response.status_code == (422 if code == "validation" else 201), response.text
    if code == "validation":
        assert "before generation" in response.json()["detail"]
        assert "proportional enlargement up to 4x" in response.json()["detail"]
    with factory() as db:
        record = db.scalar(select(GenerationRequestRecord).where(
            GenerationRequestRecord.request_id == uuid.UUID(body["requestId"])))
        execution = db.get(Execution, record.execution_id)
        assert execution.last_known_status == expected
        assert execution.upstream_job_id is None
        assert execution.request_snapshot["width"] == 1920
        assert (execution.completed_at is not None) == (expected == "failed")
    replay = a.post(path, json=body, headers={"X-CSRF-TOKEN": csrf})
    assert replay.status_code == 201 and replay.json()["state"] == expected
    assert calls == ["a" * 32]
    recovery = "/api/generation/video/postprocess/requests/" + body["requestId"]
    assert a.get(recovery).json()["state"] == expected
    assert b.get(recovery).status_code == 404
    assert b.post(path, json=body, headers={"X-CSRF-TOKEN": other_csrf}).status_code == 404
