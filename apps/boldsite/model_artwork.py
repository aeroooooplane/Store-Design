from io import BytesIO
from typing import Annotated

from fastapi import APIRouter, Query, Request
from fastapi.responses import Response
from PIL import Image, ImageOps, UnidentifiedImageError
from starlette.concurrency import run_in_threadpool

from contract import ResourceId, invalid, missing, project_row
from render_stage import bytes_limited, put_file

router = APIRouter(prefix="/workbench/v1")
MAX_BYTES = 16 * 1024 * 1024
MAX_SIDE = 1600


def store_artwork(request, project_id, name, data):
    with request.app.state.db.connect() as db:
        project_row(db, project_id, active=True)
    try:
        with Image.open(BytesIO(data), formats=["PNG", "JPEG", "WEBP"]) as image:
            if image.width * image.height > 40_000_000 or getattr(image, "n_frames", 1) != 1:
                raise invalid("图片像素过大或包含动画，请使用静态图片")
            fixed = ImageOps.exif_transpose(image).convert("RGBA")
            fixed.thumbnail((MAX_SIDE, MAX_SIDE), Image.Resampling.LANCZOS)
            picture = Image.new("RGB", fixed.size, "white")
            picture.paste(fixed, mask=fixed.getchannel("A"))
            output = BytesIO()
            picture.save(output, "WEBP", quality=90)
            pixels, width, height = output.getvalue(), picture.width, picture.height
    except (UnidentifiedImageError, Image.DecompressionBombError, SyntaxError, OSError, ValueError):
        raise invalid("请上传可读取的PNG、JPG或WebP图片；PDF使用上传区转换第1页") from None
    with request.app.state.db.connect(write=True) as db:
        project_row(db, project_id, active=True)
        row = put_file(db, project_id, "model-artwork", name, "image/webp", pixels, width, height)
        return {"fileId": row["id"], "name": name, "width": width, "height": height, "fit": "contain"}


@router.post("/projects/{projectId}/model-artwork", status_code=201)
async def upload_artwork(request: Request, projectId: ResourceId,
                         name: Annotated[str, Query(min_length=1, max_length=200)] = "自定义画面"):
    return await run_in_threadpool(store_artwork, request, projectId, name, await bytes_limited(request, MAX_BYTES))


@router.get("/model-artwork/{fileId}")
def artwork_file(request: Request, fileId: ResourceId):
    with request.app.state.db.connect() as db:
        row = db.execute("SELECT * FROM stage_files WHERE id=? AND kind='model-artwork'", (fileId,)).fetchone()
        if row is None:
            raise missing("道具画面")
        project_row(db, row["projectId"])
        etag = '"' + row["sha"] + '"'
        headers = {"ETag": etag, "Cache-Control": "private, max-age=31536000, immutable"}
        if request.headers.get("if-none-match") == etag:
            return Response(status_code=304, headers=headers)
        return Response(bytes(row["data"]), media_type="image/webp", headers=headers)
