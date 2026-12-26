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
    datasets = {"songs": {"path": str(songs), "kind": "music"},
                "pictures": {"path": str(images), "kind": "image"}}
    monkeypatch.setenv("STUDIO_TRAINING_INBOX", str(inbox))
    monkeypatch.setenv("STUDIO_TRAINING_DATASETS", json.dumps({str(user): datasets}))
    app = FastAPI()
    account = [user]
    mount_training(app, lambda: account[0])
    with TestClient(app) as client:
        yield client, account, songs, inbox


def test_music_receipt_and_ownership(intake):
    client, account, songs, inbox = intake
    row, = client.get("/api/training/sources?dataset=songs&kind=music").json()
    assert row["roles"] == ["media", "lyrics", "style"]
    data = dict(dataset="songs", name="test", kind="music", items=[{"id": row["id"]}])
    first = client.post("/api/training", json=data)
    assert first.status_code == 200
    assert client.post("/api/training", json=data).json() == first.json()
    assert client.get("/api/training").json()["recent"] == [first.json()]
    path, = inbox.glob("*/*.json")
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
    row, = client.get("/api/training/sources?dataset=songs&kind=music").json()
    data = dict(dataset="songs", name="test", kind="music", items=[{"id": row["id"]}])
    assert client.post("/api/training", json=data).status_code == 422
    data["items"][0]["allow_missing"] = True
    assert client.post("/api/training", json=data).status_code == 200


def test_image_crop_and_scope(intake):
    client, _, _, inbox = intake
    assert client.get("/api/training/sources?dataset=other&kind=image").status_code == 404
    row, = client.get("/api/training/sources?dataset=pictures&kind=image").json()
    assert row["name"] == "pic.png"
    picture = dict(id=row["id"], x=1, y=0, side=64, caption="sample")
    data = dict(dataset="pictures", name="test", kind="image", items=[picture], rank=4,
                steps=480, seed=43, resolution=512, preview="sample", checkpoint="test.safetensors")
    assert client.post("/api/training", json=data).status_code == 422
    picture["x"] = 0
    assert client.post("/api/training", json=dict(data, steps=481)).status_code == 422
    assert client.post("/api/training", json=data).status_code == 200
    path, = inbox.glob("*/*.json")
    assert json.loads(path.read_bytes())["parameters"]["crops"][0]["source"] == 1


def test_split_track_layout_rejects_fake_audio(intake):
    client, _, songs, _ = intake
    (songs / "Tracks").mkdir()
    (songs / "Lyrics").mkdir()
    (songs / "test.wav").rename(songs / "Tracks" / "test.wav")
    (songs / "Lyrics" / "test.md").write_text("notes")
    (songs / "Tracks" / "test.wav").write_bytes(b"invalid")
    row, = client.get("/api/training/sources?dataset=songs&kind=music").json()
    assert "notes" in row["roles"]
    data = dict(dataset="songs", name="test", kind="music", items=[{"id": row["id"]}])
    assert client.post("/api/training", json=data).status_code == 422


def test_start_only_granted_owned_snapshot(intake, monkeypatch):
    import os
    from types import SimpleNamespace
    from unittest.mock import AsyncMock

    client, account, _, inbox = intake
    row, = client.get("/api/training/sources?dataset=songs&kind=music").json()
    data = dict(dataset="songs", name="Trial", kind="music", steps=123, seconds=5, items=[{"id": row["id"]}])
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
    call = AsyncMock(side_effect=[dict(id=key, status="queued", job_id=job, private="secret"),
                                 dict(id=key, status="completed", job_id=job, output=output, sha256="a"*64)])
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
