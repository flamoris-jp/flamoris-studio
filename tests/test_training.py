import json
import uuid
import wave

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image

from flamoris_studio.training import mount_training


@pytest.fixture
def intake(tmp_path, monkeypatch):
    inbox = tmp_path / "inbox"
    inbox.mkdir()
    user = uuid.uuid4()
    songs = tmp_path / "songs"
    songs.mkdir()
    with wave.open(str(songs / "test.wav"), "wb") as f:
        f.setparams((1, 2, 8000, 0, "NONE", ""))
        f.writeframes(bytes(160))
    (songs / "test_Lyrics.txt").write_text("sample")
    (songs / "test_Style.txt").write_text("test")
    images = tmp_path / "images"
    images.mkdir()
    Image.new("RGB", (64, 64)).save(images / "pic.png")
    (images / "bad.png").symlink_to(images / "pic.png")
    datasets = {
        "songs": {"path": str(songs), "kind": "music"},
        "pictures": {"path": str(images), "kind": "image"},
    }
    monkeypatch.setenv("STUDIO_TRAINING_INBOX", str(inbox))
    monkeypatch.setenv("STUDIO_TRAINING_DATASETS", json.dumps({str(user): datasets}))
    app = FastAPI()
    account = [user]
    mount_training(app, lambda: account[0])
    with TestClient(app) as client:
        yield client, account, songs, inbox


def test_music_receipt_and_ownership(intake):
    client, account, songs, inbox = intake
    (row,) = client.get("/api/training/sources?dataset=songs&kind=music").json()
    assert row["roles"] == ["media", "lyrics", "style"]
    data = dict(dataset="songs", name="test", kind="music", target="acoustic", items=[{"id": row["id"]}])
    first = client.post("/api/training", json=data)
    assert first.status_code == 200
    assert client.post("/api/training", json=data).json() == first.json()
    assert client.get("/api/training").json()["recent"] == [first.json()]
    (path,) = inbox.glob("*/*.json")
    request = json.loads(path.read_bytes())
    assert request["profile"] == "yue2-acoustic-v1"
    assert request["sources"][0]["style"]["sha256"].startswith("sha256:")
    assert client.post("/api/training", json=dict(data, items=data["items"] * 2)).status_code == 422
    (songs / "test_Style.txt").unlink()
    assert client.post("/api/training", json=data).status_code == 409
    account[0] = uuid.uuid4()
    assert client.get("/api/training").status_code == 403
    assert client.post("/api/training", json=data).status_code == 403


def test_missing_requires_explicit_choice(intake):
    client, _, songs, _ = intake
    (songs / "test_Lyrics.txt").unlink()
    (row,) = client.get("/api/training/sources?dataset=songs&kind=music").json()
    data = dict(dataset="songs", name="test", kind="music", target="acoustic", items=[{"id": row["id"]}])
    assert client.post("/api/training", json=data).status_code == 422
    data["items"][0]["allow_missing"] = True
    assert client.post("/api/training", json=data).status_code == 200


def test_image_crop_and_scope(intake):
    client, _, _, inbox = intake
    assert client.get("/api/training/sources?dataset=other&kind=image").status_code == 404
    (row,) = client.get("/api/training/sources?dataset=pictures&kind=image").json()
    assert row["name"] == "pic.png"
    picture = dict(id=row["id"], x=1, y=0, side=64, caption="sample")
    data = dict(
        dataset="pictures",
        name="test",
        kind="image",
        items=[picture],
        rank=4,
        steps=480,
        seed=43,
        resolution=512,
        preview="sample",
        checkpoint="test.safetensors",
    )
    assert client.post("/api/training", json=data).status_code == 422
    picture["x"] = 0
    assert client.post("/api/training", json=dict(data, steps=481)).status_code == 422
    assert client.post("/api/training", json=data).status_code == 200
    (path,) = inbox.glob("*/*.json")
    assert json.loads(path.read_bytes())["parameters"]["crops"][0]["source"] == 1


def test_split_track_layout_rejects_fake_audio(intake):
    client, _, songs, _ = intake
    (songs / "Tracks").mkdir()
    (songs / "Lyrics").mkdir()
    (songs / "test.wav").rename(songs / "Tracks" / "test.wav")
    (songs / "Lyrics" / "test.md").write_text("notes")
    (songs / "Tracks" / "test.wav").write_bytes(b"invalid")
    (row,) = client.get("/api/training/sources?dataset=songs&kind=music").json()
    assert "notes" in row["roles"]
    data = dict(dataset="songs", name="test", kind="music", target="acoustic", items=[{"id": row["id"]}])
    assert client.post("/api/training", json=data).status_code == 422


def test_start_only_granted_owned_snapshot(intake, monkeypatch):
    import os
    from types import SimpleNamespace
    from unittest.mock import AsyncMock

    client, account, _, inbox = intake
    (row,) = client.get("/api/training/sources?dataset=songs&kind=music").json()
    data = dict(
        dataset="songs",
        name="Trial",
        kind="music",
        target="acoustic",
        steps=123,
        seconds=5,
        items=[{"id": row["id"]}],
    )
    key = client.post("/api/training", json=data).json()["id"]
    endpoint = f"/api/training/{key}"
    assert client.post(endpoint + "/start").status_code == 403
    config = json.loads(os.environ["STUDIO_TRAINING_DATASETS"])
    config[str(account[0])]["songs"]["start"] = True
    other = uuid.uuid4()
    config[str(other)] = config[str(account[0])]
    monkeypatch.setenv("STUDIO_TRAINING_DATASETS", json.dumps(config))
    job = "1" * 32
    output = f"flamoris-lora/{job}/adapter_123_steps_00001_.safetensors"
    call = AsyncMock(
        side_effect=[
            dict(id=key, status="queued", job_id=job, private="secret"),
            dict(id=key, status="completed", job_id=job, output=output, sha256="a" * 64),
        ]
    )
    client.app.state.gateway = SimpleNamespace(training=call)
    assert client.post(endpoint + "/start").json() == dict(status="queued", job_id=job)
    payload = call.call_args.args[0]
    assert payload["manifest"]["parameters"]["steps"] == 123
    assert payload["manifest"]["parameters"]["seconds"] == 5
    assert client.get(endpoint + "/status").json()["output"] == output
    account[0] = other
    assert client.post(endpoint + "/start").status_code == 404
    assert client.get(endpoint + "/status").status_code == 404
    assert call.await_count == 2


def test_composer_receipts(intake):
    from types import SimpleNamespace
    from unittest.mock import AsyncMock

    client, account, _, inbox = intake
    (row,) = client.get("/api/training/sources?dataset=songs&kind=music").json()
    batch = client.post(
        "/api/training",
        json=dict(dataset="songs", kind="music", name="Batch", target="composer", items=[{"id": row["id"]}]),
    ).json()
    assert batch["tracks"] == ["test.wav"] and batch["profile"] == "sheetsage2-batch-v1"
    path = "/api/training/" + batch["id"]
    score = dict(abc="X:1\nK:C\nC|", lyrics="", style="test")
    gateway = SimpleNamespace(training_score=AsyncMock(return_value=score))
    client.app.state.gateway = gateway
    assert client.get(path + "/scores/0").json() == score
    gateway.training_score.assert_awaited_once_with(
        dict(owner=str(account[0]), request_id=batch["id"], index=0)
    )
    params = dict(name="Learn", steps=2, rank=1, seed=1, context=512, items=[dict(index=0, style="edited")])
    assert client.post(path + "/derive", json=dict(params, items=params["items"] * 2)).status_code == 422
    learned = client.post(path + "/derive", json=params).json()
    assert learned["profile"] == "yue2-planner-v1" and learned["count"] == 1
    params = dict(name="Compose", style="test", lyrics="", strength=1.0, seed=42)
    assert client.post(path + "/derive", json=params).status_code == 422
    composed = client.post("/api/training/" + learned["id"] + "/derive", json=params).json()
    assert composed["profile"] == "yue2-compose-v1"
    record = json.loads(next(inbox.glob("*/" + composed["id"] + ".json")).read_bytes())
    assert record["parameters"]["parent"] == learned["id"]


def test_singing_lyrics_and_audition(intake):
    from types import SimpleNamespace
    from unittest.mock import AsyncMock

    client, _, songs, _ = intake
    (songs / "test_Lyrics.txt").unlink()
    (row,) = client.get("/api/training/sources?dataset=songs&kind=music").json()
    batch = client.post(
        "/api/training",
        json=dict(
            dataset="songs", kind="music", name="Batch", items=[dict(id=row["id"], allow_missing=True)]
        ),
    ).json()
    path = "/api/training/" + batch["id"]
    data = dict(name="Learn", target="singing", items=[dict(index=0)], seed=1, rank=2, steps=2, context=4096)
    assert client.post(path + "/derive", json=data).status_code == 422
    data["items"][0]["lyrics"] = "la"
    trained = client.post(path + "/derive", json=data).json()
    assert trained["profile"] == "yue2-singing-v1"
    data = dict(name="Hear", lyrics="la", style="test", abc="X:1\nK:C\nC|", seed=42, seconds=12, strength=0.5)
    audition = client.post("/api/training/" + trained["id"] + "/derive", json=data).json()
    assert audition["profile"] == "yue2-audition-v1"
    assert client.get(path + "/audio").status_code == 404
    client.app.state.gateway = SimpleNamespace(training_audio=AsyncMock(return_value=b"fixture"))
    response = client.get("/api/training/" + audition["id"] + "/audio")
    assert response.content == b"fixture" and response.headers["content-type"] == "audio/wav"
