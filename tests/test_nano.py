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


def test_nano_availability_is_independent_of_local_catalog(clients):
    a, b, gateway, _ = clients
    path = "/api/generation/image/nano-availability"
    assert b.get(path).status_code == 401
    register(a, "nano-check@example.test")

    async def fail():
        raise AssertionError("Local workflow discovery must not run")

    async def ready():
        return True

    gateway.discover = fail
    gateway.nano_ready = ready
    response = a.get(path)
    assert response.json() == {"nanoBanana": True}
    assert "no-store" in response.headers["cache-control"]
    assert gateway.submit_count == 0


def test_preview_releases_execution_lock_before_read(clients):
    from sqlalchemy import text
    from test_studio import image_request

    a, _, gateway, factory = clients
    csrf = register(a, "preview-check@example.test")
    key = a.post("/api/generation/image/jobs", json=image_request(),
                 headers={"X-CSRF-TOKEN": csrf}).json()["id"]
    asset = a.get(f"/api/executions/{key}/result").json()["assets"][0]
    original = gateway.content
    reads = []

    async def content(*args):
        with factory() as probe:
            probe.execute(text("SELECT id FROM executions WHERE id=:id FOR UPDATE NOWAIT"), {"id": key})
            reads.append(key)
        return await original(*args)

    gateway.content = content
    assert a.get(asset["previewUrl"]).status_code == 200
    assert reads == [key]


def test_google_failure_only_relays_known_categories():
    from flamoris_studio.app import google_failure

    error = {"code": "gemini_400", "reason": "invalid_argument", "message": "private prompt"}
    job = {"status": "failed", "error": error}
    assert google_failure(job) == {"googleFailure": {"code": "gemini_400", "reason": "invalid_argument"}}
    error["reason"] = "private prompt"
    assert google_failure(job)["googleFailure"]["reason"] is None
    error["code"] = "private prompt"
    assert google_failure(job) == {}
