"""Exact native RIFE / SeedVR2 discovery and recipe echoes."""
import re
from pydantic import BaseModel, ConfigDict, Field
from .speech_contract import exact
from .gateway import GatewayError

OPERATION = "video.postprocess"
RIFE = "video-interpolate"
SEEDVR2 = "video-upscale"
PROFILES = {RIFE: ("rife426-2x-v1", 13), SEEDVR2: ("seedvr2-3b-wavelet-v1", 14)}


class RifeParameters(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    source_video: str = Field(pattern=r"^[a-f0-9]{32}$")


class SeedVRParameters(RifeParameters):
    width: int = Field(ge=64, le=1920, multiple_of=2)
    height: int = Field(ge=64, le=1920, multiple_of=2)
    seed: int = Field(default=42, ge=0, le=4294967295)


def descriptor(template):
    profile, schema = PROFILES[template]
    model = RifeParameters if template == RIFE else SeedVRParameters
    params = {}
    for name, spec in model.model_json_schema()["properties"].items():
        params[name] = {**{k: v for k, v in spec.items() if k in {"type", "default", "minimum", "maximum", "multipleOf"}},
                        "required": "default" not in spec, "role": name}
    params["source_video"].update(type="managed_input", media_types=["video/mp4"])
    return {"id": template, "kind": "native", "metadata_schema_version": 2, "schema_version": schema,
            "version": 1, "provider_id": "comfyui", "capability_id": OPERATION, "parameters": params,
            "input_roles": [{"parameter": "source_video", "role": "source_video", "media_kind": "video"}],
            "output_roles": [{"port": "video", "role": "video_clip", "media_kind": "video"}],
            "postprocess": {"profile": profile}, "qualification": "configured-comfy-contract",
            "readiness": {"status": "not-attested"}}


def qualified(catalog, caps, health):
    unavailable = {"interpolate": False, "upscale": False}
    if any(type(value) is not dict for value in (catalog, caps, health)):
        return unavailable
    entries, routes = catalog.get("descriptors"), caps.get("capabilities")
    if any(type(value) is not list or len(value) > 128 for value in (entries, routes)):
        return unavailable
    selected = [route for route in routes if type(route) is dict and route.get("id") == OPERATION]
    support = health.get("managed_input_support")
    if (len(selected) != 1 or health.get("healthy") is not True or type(support) is not dict
            or support.get("ready") is not True):
        return unavailable
    route = selected[0]
    templates = route.get("workflow_templates")
    if (route.get("available") is not True or route.get("provider_id") != "comfyui"
        or route.get("runtime_id") != "comfyui" or type(templates) is not list
        or not templates or len(templates) > 2 or any(type(t) is not str or t not in PROFILES for t in templates)
        or len(set(templates)) != len(templates)):
        return unavailable
    def accepts(template):
        matching = [entry for entry in entries if type(entry) is dict and entry.get("id") == template]
        return (template in templates and len(matching) == 1
                and all(exact(matching[0].get(key), value) for key, value in descriptor(template).items()))
    return {"interpolate": accepts(RIFE), "upscale": accepts(SEEDVR2)}


def checked_build(result, template, parameters):
    try:
        model = RifeParameters if template == RIFE else SeedVRParameters
        checked = model.model_validate(parameters).model_dump()
        if (type(result) is not dict or not exact(result.get("schema_version"), PROFILES[template][1])
                or result.get("template") != template or not exact(result.get("parameters"), checked)
                or "prompt" not in result or result["prompt"] is not None
                or type(result.get("workflow_id")) is not str
                or re.fullmatch(r"[a-f0-9]{32}", result["workflow_id"]) is None):
            raise ValueError()
        return result["workflow_id"]
    except (ValueError, TypeError, KeyError):
        raise GatewayError("validation") from None
