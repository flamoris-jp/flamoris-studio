"""Exact opt-in SeedVC ComfyUI voice conversion contract."""
import re
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, model_validator
from .speech_contract import exact
from .gateway import GatewayError

TEMPLATE = "voice-convert"
OPERATION = "audio.voice.convert"
PROOF = {"profile": "seedvc-comfy-v1", "node_revision": "02c0cb8b05121dd9e391b4287c8e28e0eb4e79a4"}


class VoiceParameters(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    mode: Literal["speech", "singing"] = "speech"
    diffusion_steps: int = Field(default=30, ge=1, le=100)
    length_adjust: float = Field(default=1.0, ge=0.75, le=1.25, allow_inf_nan=False)
    inference_cfg_rate: float = Field(default=0.7, ge=0, le=1, allow_inf_nan=False)
    auto_f0_adjust: bool = False
    semi_tone_shift: int = Field(default=0, ge=-12, le=12)

    @model_validator(mode="after")
    def pitch_policy(self):
        if self.mode == "speech" and (self.auto_f0_adjust or self.semi_tone_shift):
            raise ValueError("Pitch adjustment requires singing mode")
        return self


class ControllerParameters(VoiceParameters):
    source_audio: str = Field(pattern=r"^[a-f0-9]{32}$")
    reference_audio: str = Field(pattern=r"^[a-f0-9]{32}$")


def expected_descriptor():
    parameters, roles = {}, []
    for name, schema in ControllerParameters.model_json_schema()["properties"].items():
        spec = {key: value for key, value in schema.items()
                if key in {"type", "default", "minimum", "maximum", "enum"}}
        if name in {"source_audio", "reference_audio"}:
            spec.update(type="managed_input", media_types=["audio/wav"], max_bytes=8 * 1024**2)
        parameters[name] = {**spec, "role": name, "required": "default" not in schema}
    for name in ("source_audio", "reference_audio"):
        roles.append({"parameter": name, "role": name, "media_kind": "audio"})
    return {"id": TEMPLATE, "kind": "native", "metadata_schema_version": 2,
            "schema_version": 12, "version": 1, "provider_id": "comfyui",
            "capability_id": OPERATION, "parameters": parameters, "input_roles": roles,
            "output_roles": [{"port": "audio", "role": "audio", "media_kind": "audio"}],
            "qualification": "configured-comfy-contract", "voice_conversion": PROOF,
            "readiness": {"status": "not-attested"}}


def qualified(catalog, caps, health):
    if any(type(value) is not dict for value in (catalog, caps, health)):
        return False
    entries, routes = catalog.get("descriptors"), caps.get("capabilities")
    if any(type(value) is not list or len(value) > 128 for value in (entries, routes)):
        return False
    matching = [entry for entry in entries if type(entry) is dict and entry.get("id") == TEMPLATE]
    selected = [route for route in routes if type(route) is dict and route.get("id") == OPERATION]
    if len(matching) != 1 or len(selected) != 1:
        return False
    route, support = selected[0], health.get("managed_input_support")
    return (health.get("healthy") is True and type(support) is dict and support.get("ready") is True
            and all(exact(matching[0].get(key), value) for key, value in expected_descriptor().items())
            and route.get("available") is True and route.get("provider_id") == "comfyui"
            and route.get("runtime_id") == "comfyui" and exact(route.get("workflow_templates"), [TEMPLATE]))


def checked_build(result, parameters):
    try:
        checked = ControllerParameters.model_validate(parameters).model_dump()
        if (type(result) is not dict or not exact(result.get("schema_version"), 12)
                or result.get("template") != TEMPLATE or not exact(result.get("parameters"), checked)
                or "prompt" not in result or result["prompt"] is not None
                or type(result.get("workflow_id")) is not str
                or re.fullmatch(r"[a-f0-9]{32}", result["workflow_id"]) is None):
            raise ValueError()
        return result["workflow_id"]
    except (ValueError, TypeError):
        raise GatewayError("validation") from None
