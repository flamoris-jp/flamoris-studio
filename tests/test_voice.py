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
