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
