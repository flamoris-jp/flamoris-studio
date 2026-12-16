from test_reference_image import clients, prepare, register

__all__ = ["clients"]


def test_nano_ownership_confirmation_and_order(clients, tmp_path):
    a, b, gateway, _ = clients
    ca = register(a, "nano-owner@example.test")
    cb = register(b, "nano-other@example.test")
    handles, _, _ = prepare(a, ca, gateway, tmp_path)
    calls = []

    async def ready():
        calls.append("ready")
        return True

    async def build(parameters):
        calls.append(parameters)
        return "private-built-recipe"

    gateway.nano_ready = ready
    gateway.build_nano = build
    body = {
        "workflowId": "nano-banana-3", "prompt": "New colors",
        "image_size": "1K", "aspect_ratio": "16:9", "transparent": False,
        "references": list(handles.values())[:2], "accept_google_charge": True,
    }

    def post(client, token, **changes):
        return client.post("/api/generation/image/jobs", json={**body, **changes},
                           headers={"X-CSRF-TOKEN": token})

    assert post(b, cb).status_code == 404
    assert post(a, ca, accept_google_charge=False).status_code == 422
    assert post(a, ca, references=["file:///bad"]).status_code == 422
    assert not calls
    response = post(a, ca)
    assert response.status_code == 201, response.text
    assert calls[0] == "ready"
    assert calls[1]["references"] == list(gateway.input_records)[:2]
    assert "workflowId" not in calls[1]


def test_mask_and_layer_modes_require_exact_input_counts():
    import uuid
    import pytest
    from flamoris_studio.app import NanoRequest

    base = dict(workflowId="nano-banana-3", prompt="separate", image_size="1K",
                aspect_ratio="16:9", transparent=False, accept_google_charge=True)
    refs = [uuid.uuid4(), uuid.uuid4()]
    assert NanoRequest(**base, references=refs, mask_edit=True)
    assert NanoRequest(**base, references=refs[:1], layers=True)
    for patch in [dict(references=refs, layers=True), dict(references=refs[:1], mask_edit=True),
                  dict(references=refs, mask_edit=True, layers=True)]:
        with pytest.raises(ValueError):
            NanoRequest(**base, **patch)
