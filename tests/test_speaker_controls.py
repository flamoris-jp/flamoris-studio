import copy
import uuid

import pytest
from pydantic import ValidationError

from flamoris_studio.db import Execution
from flamoris_studio.gateway import GatewayError
from flamoris_studio.speech_contract import (
    HTTP_PROOF, SPEAKER_PARAMETERS, SpeechRequest, checked_build,
    qualified_speech, speaker_controls_available,
)
from test_speech import CAPABILITIES, REQUEST, http_descriptor, setup_speech
from test_studio import clients


def test_extended_and_legacy_contracts_are_distinct_and_exact():
    old = http_descriptor()
    new = copy.deepcopy(old)
    new["parameters"].update(copy.deepcopy(SPEAKER_PARAMETERS))
    for descriptor, available in ((old, False), (new, True)):
        catalog = {"descriptors": [descriptor]}
        assert qualified_speech(catalog, CAPABILITIES)
        assert speaker_controls_available(catalog, CAPABILITIES) is available
    new["parameters"]["speaker_kv_scale"]["exclusive_minimum"] = -1
    assert not qualified_speech({"descriptors": [new]}, CAPABILITIES)


@pytest.mark.parametrize("key", ["cfg_scale_speaker", "speaker_kv_scale"])
@pytest.mark.parametrize("value", [True, "2.5", -1, 11, float("inf"), float("nan")])
def test_invalid_controls(key, value):
    with pytest.raises(ValidationError):
        SpeechRequest(text="test", **{key: value})


def test_build_echo_cannot_drop_change_or_coerce_overrides():
    parameters = SpeechRequest(text="test", cfg_scale_speaker=0, speaker_kv_scale=1.5).model_dump()
    result = {"schema_version": 4, "template": "speech-no-reference", "workflow_id": "a" * 32,
              "parameters": parameters, "speech": HTTP_PROOF, "prompt": None}
    assert checked_build(result, parameters, HTTP_PROOF) == "a" * 32
    for change in ({"cfg_scale_speaker": False}, {"speaker_kv_scale": 2},
                   {"speaker_kv_scale": "1.5"}):
        with pytest.raises(GatewayError):
            checked_build({**result, "parameters": {**parameters, **change}}, parameters, HTTP_PROOF)
    with pytest.raises(GatewayError):
        checked_build({**result, "parameters": {k: v for k, v in parameters.items()
                                               if k != "cfg_scale_speaker"}}, parameters, HTTP_PROOF)


def test_legacy_digest_and_null_overrides_keep_original_identity():
    original = {"text": "test", "caption": "", "seconds": None, "steps": 40, "seed": 0}
    assert SpeechRequest(**original).model_dump() == original
    assert SpeechRequest(**original, cfg_scale_speaker=None,
                         speaker_kv_scale=None).model_dump() == original


def test_owned_snapshots_and_uncertain_replay_include_controls(clients, monkeypatch):
    a, b, gateway, factory, csrf, builds, submissions = setup_speech(clients, monkeypatch)

    async def discover():
        return {"available": True, "speechContract": HTTP_PROOF, "speakerControlsAvailable": True}

    async def build(parameters, proof):
        builds.append(parameters)
        return "a" * 32

    async def unknown(recipe):
        submissions.append(recipe)
        raise GatewayError("unavailable")

    gateway.discover_speech, gateway.build_speech, gateway.submit = discover, build, unknown
    body = {"text": "test", "requestId": REQUEST, "cfg_scale_speaker": 0, "speaker_kv_scale": 1.5}
    headers = {"X-CSRF-TOKEN": csrf}
    made = a.post("/api/generation/speech/jobs", json=body, headers=headers)
    assert made.status_code == 201 and made.json()["state"] == "submission_unknown"
    assert builds[0]["cfg_scale_speaker"] == 0 and builds[0]["speaker_kv_scale"] == 1.5
    assert a.post("/api/generation/speech/jobs", json=body, headers=headers).json() == made.json()
    assert len(builds) == len(submissions) == 1
    assert a.post("/api/generation/speech/jobs", json={**body, "speaker_kv_scale": 2},
                  headers=headers).status_code == 409
    assert b.get(f"/api/generation/speech/requests/{REQUEST}").status_code == 404
    with factory() as db:
        snapshot = db.get(Execution, uuid.UUID(made.json()["id"])).request_snapshot
        assert snapshot["cfg_scale_speaker"] == 0 and snapshot["speaker_kv_scale"] == 1.5


def test_unsupported_overrides_are_rejected_before_admission(clients, monkeypatch):
    a, _, _, _, csrf, builds, submissions = setup_speech(clients, monkeypatch)
    response = a.post("/api/generation/speech/jobs", json={
        "text": "test", "requestId": REQUEST, "cfg_scale_speaker": 0,
    }, headers={"X-CSRF-TOKEN": csrf})
    assert response.status_code == 422
    assert not builds and not submissions
