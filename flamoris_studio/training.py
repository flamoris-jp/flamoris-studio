"""Account-scoped LoRA intake. Only the trusted trainer may execute a request."""

import contextlib
import hashlib
import json
import os
import re
import stat
import tempfile
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Annotated, Literal

from fastapi import Depends, HTTPException, Response
from PIL import Image
from pydantic import BaseModel, ConfigDict, Field

MIB = 1024**2
EXTENSIONS = {"image": {".png", ".jpg", ".jpeg", ".webp"}, "music": {".wav", ".mp3", ".flac"}}
Label = Annotated[str, Field(min_length=1, max_length=80, pattern=r"^[\p{L}\p{N}][\p{L}\p{N} ._()-]*$")]
Caption = Annotated[
    str, Field(min_length=1, max_length=512, pattern=r"^[^$\\:/\x00-\x1f\s][^\\/:\x00-\x1f]*$")
]


class Strict(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid", str_strip_whitespace=True)


class Selection(Strict):
    id: str = Field(pattern=r"^[a-f0-9]{64}$")


class Picture(Selection):
    caption: Caption
    x: int = Field(ge=0, le=4095)
    y: int = Field(ge=0, le=4095)
    side: int = Field(ge=32, le=2048)


class Song(Selection):
    allow_missing: bool = False


class RequestBase(Strict):
    dataset: Label
    name: Label


class Images(RequestBase):
    rank: int = Field(ge=1, le=4)
    steps: int = Field(ge=1, le=480)
    seed: int = Field(ge=0, le=2**32 - 1)
    kind: Literal["image"]
    items: list[Picture] = Field(min_length=1, max_length=32)
    checkpoint: str = Field(min_length=1, max_length=256, pattern=r"^[^/\\:\x00-\x1f]+\.safetensors$")
    resolution: Literal[256, 512, 768, 1024]
    preview: Caption


SING = "yue2-singing-v1"
HEAR = "yue2-audition-v1"
BATCH = "sheetsage2-batch-v1"
PLAN = "yue2-planner-v1"
COMPOSE = "yue2-compose-v1"


class Edit(Strict):
    index: int = Field(ge=0, le=99)
    abc: str | None = Field(default=None, min_length=1, max_length=32768)
    lyrics: str | None = Field(default=None, max_length=4096)
    style: str | None = Field(default=None, max_length=1024)


class Learn(Strict):
    target: Literal["composer", "singing"] = "composer"
    name: Label
    items: list[Edit] = Field(min_length=1, max_length=100)
    steps: int = Field(ge=1, le=1000)
    rank: int = Field(ge=1, le=16)
    context: int = Field(ge=512, le=8192)
    seed: int = Field(ge=0, le=2**32 - 1)


class Compose(Strict):
    name: Label
    style: str = Field(min_length=1, max_length=1024)
    lyrics: str = Field(max_length=4096)
    strength: float = Field(ge=0, le=1.5, allow_inf_nan=False)
    seed: int = Field(ge=0, le=2**32 - 1)


class Audition(Compose):
    abc: str = Field(min_length=1, max_length=32768)
    lyrics: str = Field(min_length=1, max_length=4096)
    seconds: int = Field(ge=8, le=30)


class Music(RequestBase):
    target: Literal["composer", "acoustic"] = "composer"
    kind: Literal["music"]
    rank: int = Field(default=2, ge=1, le=8)
    steps: int = Field(default=96, ge=1, le=1000)
    seed: int = Field(default=42, ge=0, le=2**32 - 1)
    seconds: int = Field(default=8, ge=2, le=20)
    items: list[Song] = Field(min_length=1, max_length=100)


def settings(owner):
    try:
        root = Path(os.environ["STUDIO_TRAINING_INBOX"])
        folders = json.loads(os.environ["STUDIO_TRAINING_DATASETS"]).get(str(owner))
        if root.is_absolute() and root.is_dir() and isinstance(folders, dict) and folders:
            return root / str(owner), folders
    except (KeyError, ValueError, AttributeError, OSError):
        pass
    raise HTTPException(403, "Training intake is not configured for this account.")


def inventory(config, kind):
    if not config or config.get("kind") != kind:
        raise HTTPException(404)
    root = Path(config["path"])
    if not root.is_absolute() or root.is_symlink() or not root.is_dir():
        raise HTTPException(503)
    # Operator-controlled mounts. Never resolve a browser-supplied path.
    files = {}
    for sub in ["", "Tracks", "Lyrics"] if kind == "music" else [""]:
        folder = root / sub
        if folder.is_symlink() or not folder.is_dir():
            continue
        for path in folder.iterdir():
            if path.name.startswith(".") or path.is_symlink() or not path.is_file():
                continue
            files[path.relative_to(root).as_posix()] = path
            if len(files) > 2000:
                raise HTTPException(413)
    rows = {}
    for key, path in sorted(files.items()):
        if key.startswith("Lyrics/") or path.suffix.lower() not in EXTENSIONS[kind]:
            continue
        sources = {"media": key}
        if kind == "music":
            for role, candidate in (
                ("lyrics", path.stem + "_Lyrics.txt"),
                ("style", path.stem + "_Style.txt"),
                ("notes", "Lyrics/" + path.stem + ".md"),
            ):
                if candidate in files:
                    sources[role] = candidate
        stamps = {}
        for role, filename in sources.items():
            info = files[filename].stat(follow_symlinks=False)
            stamps[role] = (filename, info.st_size, info.st_mtime_ns, info.st_ctime_ns, info.st_ino)
        token = hashlib.sha256(json.dumps(stamps).encode()).hexdigest()
        rows[token] = {
            "id": token,
            "name": key,
            "bytes": stamps["media"][1],
            "roles": list(sources),
            "stamps": stamps,
        }
    return root, rows


@contextlib.contextmanager
def open_source(root, filename):
    # A Tracks or Lyrics directory may have been replaced after enumeration.
    with contextlib.ExitStack() as stack:
        directory = None
        for part in (root, *Path(filename).parts[:-1]):
            directory = os.open(part, os.O_DIRECTORY | os.O_NOFOLLOW | os.O_RDONLY, dir_fd=directory)
            stack.callback(os.close, directory)
        fd = os.open(Path(filename).name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
        with os.fdopen(fd, "rb") as stream:
            yield stream


def pin(root, stamp, limit, image=None):
    filename, size, *_ = stamp
    if not 0 < size <= limit:
        raise HTTPException(413)
    with open_source(root, filename) as stream:

        def check():
            info = os.fstat(stream.fileno())
            if not stat.S_ISREG(info.st_mode) or stamp != (
                filename,
                info.st_size,
                info.st_mtime_ns,
                info.st_ctime_ns,
                info.st_ino,
            ):
                raise HTTPException(409)

        check()
        if not image:
            header = stream.read(12)
            ext = Path(filename).suffix.lower()
            if ext in (".txt", ".md"):
                try:
                    stream.seek(0)
                    if not stream.read(limit + 1).decode("utf-8-sig").strip():
                        raise HTTPException(422)
                except UnicodeDecodeError:
                    raise HTTPException(422) from None
            elif not (
                (ext == ".wav" and header[:4] in (b"RIFF", b"RF64") and header[8:] == b"WAVE")
                or (ext == ".flac" and header.startswith(b"fLaC"))
                or (
                    ext == ".mp3"
                    and (
                        header.startswith(b"ID3")
                        or (len(header) >= 2 and header[0] == 255 and header[1] & 224 == 224)
                    )
                )
            ):
                raise HTTPException(422)
            stream.seek(0)
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
        if image:
            stream.seek(0)
            try:
                with Image.open(stream, formats=["PNG", "JPEG", "WEBP"]) as im:
                    if (
                        max(im.size) > 4096
                        or image.x + image.side > im.width
                        or image.y + image.side > im.height
                        or getattr(im, "is_animated", False)
                    ):
                        raise HTTPException(422)
                    im.load()
            except (OSError, ValueError, Image.DecompressionBombError):
                raise HTTPException(422) from None
        check()
    return {"path": filename, "size_bytes": size, "sha256": "sha256:" + digest}


def manifest(owner, data, config):
    root, rows = inventory(config, data.kind)
    if len({item.id for item in data.items}) != len(data.items):
        raise HTTPException(422)
    images = isinstance(data, Images)
    selected = [rows.get(item.id) for item in data.items]
    if not all(selected):
        raise HTTPException(409)
    if sum(row["bytes"] for row in selected) > (128 if images else 8192) * MIB:
        raise HTTPException(413)
    sources = []
    for item, row in zip(data.items, selected):
        if not images and not item.allow_missing and not {"lyrics", "style"} <= set(row["roles"]):
            raise HTTPException(422)
        sources.append(
            {
                role: pin(
                    root,
                    stamp,
                    (8 if images else 1024 if role == "media" else 1) * MIB,
                    item if images else None,
                )
                for role, stamp in row["stamps"].items()
            }
        )
    params = data.model_dump(
        include={"seed", "rank", "steps", "seconds", "checkpoint", "resolution", "preview"}
    )
    if not images and data.target == "composer":
        params = {}
    elif images:
        params["crops"] = [
            dict(source=i, **pic.model_dump(exclude={"id"})) for i, pic in enumerate(data.items, 1)
        ]
    else:
        params["allow_missing"] = [song.allow_missing for song in data.items]
    return {
        "schema": 1,
        "owner": str(owner),
        "dataset": data.dataset,
        "name": data.name,
        "kind": data.kind,
        "profile": "lora-sheet-v1" if images else BATCH if data.target == "composer" else "yue2-acoustic-v1",
        "parameters": params,
        "sources": sources,
    }


def receipt(record):
    return {k: record[k] for k in ("id", "name", "kind", "created", "dataset")} | {
        "profile": record["profile"],
        "tracks": [s["media"]["path"] for s in record["sources"]] if record["profile"] == BATCH else [],
        "count": len(record["parameters"].get("items", record["sources"])),
        "settings": {
            k: v
            for k, v in record["parameters"].items()
            if k in {"context", "strength", "rank", "steps", "seconds", "seed", "resolution", "checkpoint"}
        },
    }


def publish(folder, record):
    if len(json.dumps(record, ensure_ascii=False).encode()) > 490 * 1024:
        raise HTTPException(413)
    # Atomic create-only publication. Identical requests reconcile even after a lost response.
    key = hashlib.sha256(json.dumps(record, sort_keys=True).encode()).hexdigest()
    target = folder / (key + ".json")
    folder.mkdir(mode=0o700, exist_ok=True)
    if target.exists():
        return receipt(json.loads(target.read_bytes()))
    if sum(1 for _ in folder.glob("*.json")) >= 256:
        raise HTTPException(429)
    record = dict(record, id=key, created=datetime.now(timezone.utc).isoformat())
    with tempfile.NamedTemporaryFile(dir=folder) as tmp:
        tmp.write(json.dumps(record, ensure_ascii=False).encode())
        tmp.flush()
        os.fsync(tmp.fileno())
        try:
            os.link(tmp.name, target)
        except FileExistsError:
            return receipt(json.loads(target.read_bytes()))
    return receipt(record)


def mount_training(app, authenticated_user):
    def owned(key, owner):
        folder, datasets = settings(owner)
        if not re.fullmatch("[a-f0-9]{64}", key):
            raise HTTPException(404)
        path = folder / (key + ".json")
        if not path.is_file() or path.is_symlink():
            raise HTTPException(404)
        record = json.loads(path.read_bytes())
        record.pop("created")
        if (
            record.pop("id") != key
            or record["owner"] != str(owner)
            or hashlib.sha256(json.dumps(record, sort_keys=True).encode()).hexdigest() != key
        ):
            raise HTTPException(404)
        if datasets.get(record["dataset"], {}).get("kind") != record["kind"]:
            raise HTTPException(403)
        return folder, datasets, record

    @app.get("/api/training/{key}/audio")
    async def audio(key: str, owner: uuid.UUID = Depends(authenticated_user)):
        _, _, record = owned(key, owner)
        if record["profile"] != HEAR:
            raise HTTPException(404)
        wav = await app.state.gateway.training_audio({"owner": str(owner), "request_id": key})
        return Response(wav, media_type="audio/wav", headers={"Cache-Control": "private, no-store"})

    @app.get("/api/training/{key}/scores/{index}")
    async def score(key: str, index: int, owner: uuid.UUID = Depends(authenticated_user)):
        _, _, record = owned(key, owner)
        if record["profile"] != BATCH or not 0 <= index < len(record["sources"]):
            raise HTTPException(404)
        result = await app.state.gateway.training_score(
            {"owner": str(owner), "request_id": key, "index": index}
        )
        if not isinstance(result, dict) or not all(
            isinstance(result.get(k), str) and len(result[k]) <= n
            for k, n in (("abc", 32768), ("lyrics", 4096), ("style", 1024))
        ):
            raise HTTPException(502)
        return {k: result[k] for k in ("abc", "style", "lyrics")}

    @app.post("/api/training/{key}/derive")
    def derive(key: str, data: Learn | Audition | Compose, owner: uuid.UUID = Depends(authenticated_user)):
        folder, _, record = owned(key, owner)
        learn = isinstance(data, Learn)
        hear = isinstance(data, Audition)
        if record["profile"] != (BATCH if learn else SING if hear else PLAN):
            raise HTTPException(422)
        if learn and (
            len({i.index for i in data.items}) != len(data.items)
            or data.steps < len(data.items)
            or max(i.index for i in data.items) >= len(record["sources"])
        ):
            raise HTTPException(422)
        params = data.model_dump(exclude={"name", "target"}, exclude_none=True)
        if learn:
            profile = SING if data.target == "singing" else PLAN
            if profile == SING and any(
                i.lyrics == "" or (i.lyrics is None and "lyrics" not in record["sources"][i.index])
                for i in data.items
            ):
                raise HTTPException(422)
        else:
            profile = HEAR if hear else COMPOSE
        return publish(
            folder,
            dict(
                schema=1,
                owner=str(owner),
                dataset=record["dataset"],
                kind="music",
                profile=profile,
                name=data.name,
                parameters=dict(params, parent=key),
                sources=[],
            ),
        )

    async def dispatch(key, owner, start):
        _, datasets, record = owned(key, owner)
        payload = {"owner": str(owner), "request_id": key}
        if start:
            config = datasets.get(record["dataset"], {})
            if config.get("kind") != record["kind"] or config.get("start") is not True:
                raise HTTPException(403)
            payload["manifest"] = record
        result = await app.state.gateway.training(payload, start=start)
        states = {
            "not_started",
            "preparing",
            "queued",
            "running",
            "unknown",
            "failed",
            "cancelled",
            "completed",
        }
        if not isinstance(result, dict) or result.get("id") != key or result.get("status") not in states:
            raise HTTPException(502)
        safe = {"status": result["status"]}
        if re.fullmatch("[a-f0-9]{32}", str(result.get("job_id"))):
            safe["job_id"] = result["job_id"]
        if result.get("reason") in {
            "preflight",
            "rejected",
            "invalid_weights",
            "provider_busy",
            "interrupted_before_submit",
            "invalid_score",
            "invalid_audio",
        }:
            safe["reason"] = result["reason"]
        if record["profile"] == BATCH:
            tracks = result.get("tracks", [])
            if (
                not isinstance(tracks, list)
                or len(tracks) > len(record["sources"])
                or not all(v in {"waiting", "running", "ready", "failed", "invalid_source"} for v in tracks)
            ):
                raise HTTPException(502)
            return dict(safe, tracks=tracks)
        if record["profile"] == HEAR:
            return safe
        if result["status"] == "completed" and record["profile"] == COMPOSE:
            if not isinstance(result.get("abc"), str) or not 0 < len(result["abc"]) <= 32768:
                raise HTTPException(502)
            return dict(safe, abc=result["abc"])
        if result["status"] == "completed":
            prefix = "flamoris-lora/" + safe.get("job_id", "") + "/adapter_"
            if (
                not safe.get("job_id")
                or not re.fullmatch("[a-f0-9]{64}", str(result.get("sha256")))
                or not re.fullmatch(prefix + r"[0-9]+_steps_00001_\.safetensors", str(result.get("output")))
            ):
                raise HTTPException(502)
            safe.update(output=result["output"], sha256=result["sha256"])
        return safe

    @app.post("/api/training/{key}/start")
    async def start_run(key: str, owner: uuid.UUID = Depends(authenticated_user)):
        return await dispatch(key, owner, True)

    @app.get("/api/training/{key}/status")
    async def status(key: str, owner: uuid.UUID = Depends(authenticated_user)):
        return await dispatch(key, owner, False)

    @app.get("/api/training")
    def index(owner: uuid.UUID = Depends(authenticated_user)):
        folder, datasets = settings(owner)
        recent = sorted(
            (receipt(json.loads(p.read_bytes())) for p in folder.glob("*.json")),
            key=lambda row: row["created"],
            reverse=True,
        )
        return {
            "datasets": [
                {"name": k, "kind": v["kind"], "start": v.get("start") is True} for k, v in datasets.items()
            ],
            "recent": recent[:30],
        }

    @app.get("/api/training/sources")
    def sources(
        dataset: Label, kind: Literal["image", "music"], owner: uuid.UUID = Depends(authenticated_user)
    ):
        _, datasets = settings(owner)
        _, rows = inventory(datasets.get(dataset), kind)
        return [{k: v for k, v in row.items() if k != "stamps"} for row in rows.values()]

    @app.post("/api/training")
    def submit(data: Images | Music, owner: uuid.UUID = Depends(authenticated_user)):
        folder, datasets = settings(owner)
        try:
            return publish(folder, manifest(owner, data, datasets.get(data.dataset)))
        except OSError:
            raise HTTPException(503) from None
