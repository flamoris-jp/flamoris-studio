"""Synthetic voice conversion descriptor and ownership tests."""
import uuid
import pytest
from flamoris_studio.voice_contract import VoiceParameters, expected_descriptor, checked_build, qualified
from flamoris_studio.gateway import GatewayError
from test_studio import clients, register


def test_exact_voice_contract():
    descriptor = expected_descriptor()
    caps = {"capabilities": [{"id": "audio.voice.convert", "provider_id": "comfyui", "runtime_id": "comfyui", "workflow_templates": ["voice-convert"], "available": True}]}
    health = {"healthy": True, "managed_input_support": {"ready": True}}
    assert qualified({"descriptors": [descriptor]}, caps, health)
    assert not qualified({"descriptors": [{**descriptor, "provider_id": "seedvc"}]}, caps, health)
    parameters = {**VoiceParameters(mode="singing").model_dump(), "source_audio": "a"*32, "reference_audio": "b"*32}
    result = {"schema_version": 12, "template": "voice-convert", "workflow_id": "c"*32, "parameters": parameters, "prompt": None}
    assert checked_build(result, parameters) == "c"*32
    with pytest.raises(GatewayError):
        checked_build({**result, "prompt": {}}, parameters)


@pytest.mark.parametrize("change", [{"mode":"speech","semi_tone_shift":2}, {"diffusion_steps":101}, {"length_adjust":0}])
def test_scalar_rejection(change):
    with pytest.raises(ValueError):
        VoiceParameters.model_validate(change)


def test_voice_rejects_unknown_owner_inputs_before_gateway(clients, monkeypatch):
    a, b, gateway, factory = clients
    csrf = register(a, "seedvc-owner@example.test")
    monkeypatch.setenv("STUDIO_VOICE_ENABLED", "true")
    async def unexpected():
        pytest.fail("Discovery called before input ownership validation")
    gateway.discover_voice = unexpected
    body = {"requestId": str(uuid.uuid4()), "sourceInputId": str(uuid.uuid4()), "referenceInputId": str(uuid.uuid4()), "mode":"singing"}
    assert a.post("/api/generation/voice/jobs", json=body, headers={"X-CSRF-TOKEN":csrf}).status_code == 404


def test_matched_controller_descriptor():
    from flamoris_generation_controller.seedvc import seedvc_descriptor, SeedVCParameters
    descriptor = seedvc_descriptor()
    caps = {"capabilities": [{"id": "audio.voice.convert", "provider_id": "comfyui", "runtime_id": "comfyui", "workflow_templates": ["voice-convert"], "available": True}]}
    assert qualified({"descriptors": [descriptor]}, caps, {"healthy": True, "managed_input_support": {"ready": True}})
    parameters = SeedVCParameters(source_audio="a"*32, reference_audio="b"*32, mode="singing").model_dump()
    result = {"schema_version": 12, "template": "voice-convert", "workflow_id": "c"*32, "parameters": parameters, "prompt": None}
    assert checked_build(result, parameters) == "c"*32


def test_two_owned_wavs_and_request_replay(clients, monkeypatch):
    from test_speech_reference import reference_setup, upload_reference
    from flamoris_studio.db import Execution, ExecutionInput, ManagedInput
    from sqlalchemy import select
    a, b, gateway, factory, csrf, builds, submissions = reference_setup(clients, monkeypatch)
    monkeypatch.setenv("STUDIO_VOICE_ENABLED", "true")
    source, reference = upload_reference(a, csrf), upload_reference(a, csrf)
    async def discover():
        return {"available": True}
    async def build(parameters):
        builds.append(dict(parameters))
        return "a"*32
    async def submit(workflow):
        submissions.append(workflow)
        return {"job_id": "b"*32, "workflow_id": workflow, "operation": "audio.voice.convert", "status": "queued"}
    gateway.discover_voice, gateway.build_voice, gateway.submit = discover, build, submit
    body = {"requestId": str(uuid.uuid4()), "sourceInputId": source, "referenceInputId": reference, "mode": "singing"}
    other_csrf = b.get("/api/session").json()["csrfToken"]
    assert b.post("/api/generation/voice/jobs", json=body, headers={"X-CSRF-TOKEN":other_csrf}).status_code == 404
    assert not submissions
    response = a.post("/api/generation/voice/jobs", json=body, headers={"X-CSRF-TOKEN":csrf})
    assert response.status_code == 201, response.text
    assert response.json()["operation"] == "audio.voice.convert"
    assert a.post("/api/generation/voice/jobs", json=body, headers={"X-CSRF-TOKEN":csrf}).json() == response.json()
    assert len(builds) == len(submissions) == 1
    with factory() as db:
        execution = db.get(Execution, uuid.UUID(response.json()["id"]))
        assert execution.request_snapshot["sourceInputId"] == source
        assert {row.role for row in db.scalars(select(ExecutionInput).where(ExecutionInput.execution_id == execution.id))} == {"source_audio", "reference_audio"}
        assert builds[0]["source_audio"] == db.get(ManagedInput, uuid.UUID(source)).upstream_input_id
    assert a.delete("/api/generation/inputs/" + reference, headers={"X-CSRF-TOKEN":csrf}).status_code == 409
    assert b.get("/api/generation/voice/requests/" + body["requestId"]).status_code == 404
