import json
from datetime import date, datetime
from io import BytesIO
from pathlib import Path
from typing import Annotated, Literal

from fastapi import APIRouter, Path as ApiPath, Query, Request
from fastapi.responses import FileResponse, Response
from PIL import Image

from contract import missing, invalid

router = APIRouter(prefix="/workbench/v1")
CatalogFunction = Literal[
    "island_table", "unboxing_table", "cashier", "accessory_cabinet", "side_cabinet",
    "display_stand", "screen", "signage", "seating", "storage", "other",
]
CatalogCategory = Literal["软装道具", "信息化物料", "品牌标识", "非标陈列", "环境设施"]
IMAGE_TYPES = {"image/jpeg", "image/png", "image/webp"}


class Catalog:
    def __init__(self, directory: Path):
        self.directory = directory.resolve()
        index = self.directory / "index.json"
        snapshot = json.loads(index.read_text(encoding="utf-8")) if index.is_file() else {}
        self.items = snapshot.get("items", [])
        self.by_id = {record["id"]: record for record in self.items}
        self.files = snapshot.get("files", {})
        rules = self.directory / "display.json"
        display = json.loads(rules.read_text(encoding="utf-8")) if rules.is_file() else {}
        self.display_rules = display.get("rules")
        self.display_versions = display.get("versions", {})
        if self.display_rules:
            self.display_versions.setdefault(self.display_rules["version"], self.display_rules)
            self.display_rules = self.display_versions[self.display_rules["version"]]
        self.display_bodies = display.get("bodies", {"bodies": []})
        self.inner_trays = display.get("trays", {})

    def select_display_rules(self, version=None, saved_at=None, exported=None):
        selected = version or exported
        if not selected and saved_at:
            saved_time = datetime.fromisoformat(saved_at.replace("Z", "+00:00"))
            candidates = [view for view in self.display_versions.values()
                          if view.get("importedAt") and
                          datetime.fromisoformat(view["importedAt"].replace("Z", "+00:00")) <= saved_time]
            if candidates:
                selected = max(candidates, key=lambda view: (
                    datetime.fromisoformat(view["importedAt"].replace("Z", "+00:00")), view["version"]))["version"]
        if not selected:
            if self.display_rules is None:
                raise missing("展陈规则")
            return self.display_rules
        try:
            if date.fromisoformat(selected).isoformat() != selected:
                raise ValueError()
        except (TypeError, ValueError):
            raise invalid("展陈版本日期格式无效") from None
        view = self.display_versions.get(selected)
        if view is None:
            raise missing("展陈版本 " + selected)
        return view

    def file_response(self, file_id, version, width, if_none_match):
        record = self.files.get(file_id)
        if record is None:
            return None
        file = (self.directory / "files" / record["name"]).resolve()
        if file.parent != self.directory / "files" or not file.is_file():
            raise missing("文件")
        content_type = record["contentType"]
        resize = width if content_type in IMAGE_TYPES else None
        digest = record["sha256"]
        etag = '"' + digest + (f"-w{resize}" if resize else "") + '"'
        headers = {
            "etag": etag,
            "cache-control": (
                "private, max-age=31536000, immutable"
                if version and digest.startswith(version) else "private, max-age=3600"
            ),
            "x-content-type-options": "nosniff",
        }
        if if_none_match == etag:
            return Response(status_code=304, headers=headers)
        if resize:
            with Image.open(file) as image:
                image.thumbnail((int(resize), int(resize)))
                output = BytesIO()
                image.save(output, format="WEBP")
            return Response(output.getvalue(), media_type="image/webp", headers=headers)
        if content_type == "image/svg+xml":
            headers["content-security-policy"] = "sandbox; default-src 'none'; style-src 'unsafe-inline'"
        return FileResponse(file, media_type=content_type, headers=headers)


@router.get("/assets")
def list_assets(
    request: Request,
    q: Annotated[str | None, Query(max_length=100)] = None,
    function: CatalogFunction | None = None,
    placeable: Literal["true", "false"] | None = None,
    siFamily: Annotated[str | None, Query(max_length=10)] = None,
    category: CatalogCategory | None = None,
):
    query = (q or "").strip().casefold()
    family = siFamily.strip() if siFamily else None
    items = [
        asset for asset in request.app.state.catalog.items
        if (not function or asset["function"] == function)
        and (placeable is None or asset["placeable"] == (placeable == "true"))
        and (not family or asset["siFamily"] == family)
        and (not category or asset["category"] == category)
        and (not query or any(
            query in asset[key].casefold() for key in ("id", "name", "standardName", "variant")
        ))
    ]
    return {"items": items, "total": len(items)}


@router.get("/assets/{assetId}")
def asset_detail(request: Request, assetId: Annotated[str, ApiPath(pattern=r"^asset-\d+$")]):
    item = request.app.state.catalog.by_id.get(assetId)
    if item is None:
        raise missing("资产")
    return item


@router.get("/display-rules/current")
def current_display_rules(request: Request, version: str | None = None):
    return request.app.state.catalog.select_display_rules(version)

@router.get("/display-bodies")
def display_bodies(request: Request):
    return request.app.state.catalog.display_bodies


@router.get("/display-inner-trays/{version}/{module_id}")
def display_module(request: Request, version: Literal["legacy", "2026", "2026-11-05"], module_id: str):
    catalog = request.app.state.catalog
    file_id = catalog.inner_trays.get(f"{version}/{module_id}")
    response = catalog.file_response(file_id, None, None, None)
    if response is None:
        raise missing("内嵌托盘配图")
    return response
