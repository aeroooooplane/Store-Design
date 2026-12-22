import json
from typing import Annotated, Literal
from uuid import uuid4

from fastapi import APIRouter, Body, Header, Request
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, ConfigDict

from contract import ApiError, ResourceId, current_revision, invalid, missing, project_row
from storage import timestamp

router = APIRouter(prefix="/workbench/v1")
REVISION_HEADER = Annotated[str | None, Header()]
SUMMARY = ("id", "parentId", "kind", "name", "strategy", "siStyle", "origin", "importedFrom", "createdAt")
MAX_NODES = 500
HISTORY_LIMIT = 10


class EditRestore(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expectedLatestId: ResourceId


def node_row(db, node_id):
    row = db.execute("SELECT * FROM workbench_nodes WHERE id = ?", (node_id,)).fetchone()
    if row is None:
        raise missing("节点")
    return row


def summarize(row):
    summary = {**{name: row[name] for name in SUMMARY}, "hidden": row["hiddenAt"] is not None}
    if row["sourceNodeId"] is not None:
        summary["sourceNodeId"] = row["sourceNodeId"]
    return summary


def node_detail(row, db=None):
    return {
        **summarize(row),
        "projectId": row["projectId"],
        "space": resolve_space(db, row, required=False) if db is not None else (json.loads(row["space"]) if row["space"] is not None else None),
        "layout": json.loads(row["layout"]) if row["layout"] is not None else None,
    }


def resolve_space(db, parent, required=True):
    current = parent
    for _ in range(MAX_NODES):
        if current["space"] is not None:
            return json.loads(current["space"])
        if current["parentId"] is None:
            break
        current = node_row(db, current["parentId"])
    if required:
        raise ApiError(409, "INVALID_STATE", "节点缺少所属空间")
    return None


def projected_layout(rules, layout, space):
    if space and layout and any(item.get("facadeMount") for item in layout["items"]):
        return rules.run("facade-mounts", {"layout": layout, "space": space})["layout"]
    return layout


def record_edit(db, node, kind, intermediate=(), previous_draft=None):
    node_id, now = node["id"], timestamp()
    draft = previous_draft if kind == "layout" else db.execute(
        "SELECT layout FROM workbench_drafts WHERE baseNodeId = ?", (node_id,),
    ).fetchone()
    cameras = db.execute(
        "SELECT id,camera FROM stage_cameras WHERE nodeId = ? AND deletedAt IS NULL ORDER BY sort",
        (node_id,),
    ).fetchall()
    snapshot = {
        "name": node["name"],
        "space": resolve_space(db, node, required=False),
        "layout": json.loads(node["layout"]) if node["layout"] else None,
        "workingLayout": json.loads(draft["layout"]) if draft else None,
        "cameras": {row["id"]: json.loads(row["camera"]) for row in cameras},
    }
    for item in [snapshot, *({**snapshot, "workingLayout": layout} for layout in intermediate)]:
        db.execute(
            "INSERT INTO workbench_node_history (id,nodeId,kind,snapshot,savedAt) VALUES (?,?,?,?,?)",
            (str(uuid4()), node_id, kind, json.dumps(item, ensure_ascii=False), now),
        )
    db.execute("""
        DELETE FROM workbench_node_history WHERE nodeId = ? AND seq IN (
            SELECT seq FROM workbench_node_history WHERE nodeId = ? ORDER BY seq DESC LIMIT -1 OFFSET ?
        )
    """, (node_id, node_id, HISTORY_LIMIT))


@router.get("/nodes/{nodeId}/history")
def node_history(request: Request, nodeId: ResourceId):
    with request.app.state.db.connect() as db:
        node_row(db, nodeId)
        rows = db.execute("""
            SELECT id,kind,savedAt FROM workbench_node_history WHERE nodeId = ?
                ORDER BY seq DESC LIMIT ?
        """, (nodeId, HISTORY_LIMIT)).fetchall()
        return {"entries": [dict(row) for row in rows]}


@router.post("/nodes/{nodeId}/history/{editId}/restore")
def restore_history(request: Request, nodeId: ResourceId, editId: ResourceId, payload: EditRestore):
    with request.app.state.db.connect(write=True) as db:
        node = node_row(db, nodeId)
        project_row(db, node["projectId"], active=True)
        latest = db.execute(
            "SELECT id FROM workbench_node_history WHERE nodeId = ? ORDER BY seq DESC LIMIT 1", (nodeId,),
        ).fetchone()
        if not latest or latest["id"] != payload.expectedLatestId:
            raise ApiError(409, "REVISION_CONFLICT", "已有更新的修改记录，请重新选择要恢复的一步")
        row = db.execute(
            "SELECT snapshot FROM workbench_node_history WHERE nodeId = ? AND id = ?", (nodeId, editId),
        ).fetchone()
        if row is None:
            raise missing("修改记录")
        record_edit(db, node, "restore")
        snapshot = json.loads(row["snapshot"])
        prior = resolve_space(db, node, required=False)
        space, layout = snapshot["space"], snapshot["layout"]
        space_changed = prior != space
        if space_changed and prior is not None:
            db.execute("UPDATE workbench_nodes SET space = ? WHERE parentId = ? AND space IS NULL",
                       (json.dumps(prior, ensure_ascii=False), nodeId))
        db.execute("UPDATE workbench_nodes SET name = ?, space = ?, layout = ? WHERE id = ?", (
            snapshot["name"],
            json.dumps(space, ensure_ascii=False) if space_changed else node["space"],
            json.dumps(layout, ensure_ascii=False) if layout is not None else None,
            nodeId,
        ))
        now = timestamp()
        if snapshot["workingLayout"] or db.execute(
            "SELECT 1 FROM workbench_drafts WHERE baseNodeId = ?", (nodeId,),
        ).fetchone():
            working = snapshot["workingLayout"] or layout or {"schemaVersion": 3, "items": [], "planning": None}
            db.execute("""
                INSERT INTO workbench_drafts (projectId,baseNodeId,layout,revision,updatedAt) VALUES (?,?,?,1,?)
                ON CONFLICT(projectId,baseNodeId) DO UPDATE SET layout=excluded.layout,
                    revision=workbench_drafts.revision+1, updatedAt=excluded.updatedAt
            """, (node["projectId"], nodeId, json.dumps(working, ensure_ascii=False), now))
        cameras = db.execute("SELECT * FROM stage_cameras WHERE nodeId = ?", (nodeId,)).fetchall()
        for row in cameras:
            saved = snapshot["cameras"].get(row["id"])
            if saved is None:
                if row["deletedAt"] is None:
                    db.execute("UPDATE stage_cameras SET deletedAt = ? WHERE id = ?", (now, row["id"]))
                continue
            current = json.loads(row["camera"])
            revision = current.pop("backgroundRevision", 0)
            saved.pop("backgroundRevision", None)
            if row["deletedAt"] or space_changed or saved != current:
                saved["backgroundRevision"] = revision + 1
                db.execute("UPDATE stage_cameras SET deletedAt = NULL, camera = ? WHERE id = ?",
                           (json.dumps(saved, ensure_ascii=False), row["id"]))
        db.execute("UPDATE projects SET updatedAt = ? WHERE id = ?", (now, node["projectId"]))
        detail = node_detail(node_row(db, nodeId), db)
        detail["layout"] = projected_layout(request.app.state.rules, detail["layout"], detail["space"])
        return detail


@router.get("/write-token")
def write_token(request: Request):
    return JSONResponse(
        {"token": request.app.state.workbench_write_token},
        headers={"Cache-Control": "no-store"},
    )


@router.get("/projects/{projectId}/nodes")
def list_nodes(request: Request, projectId: ResourceId, includeHidden: Literal["true", "false"] = "false"):
    with request.app.state.db.connect() as db:
        project_row(db, projectId)
        rows = db.execute(
            "SELECT * FROM workbench_nodes WHERE projectId = ? AND (? OR hiddenAt IS NULL) ORDER BY seq",
            (projectId, int(includeHidden == "true")),
        ).fetchall()
    return {"projectId": projectId, "nodes": [summarize(row) for row in rows]}


@router.get("/nodes/{nodeId}")
def get_node(request: Request, nodeId: ResourceId):
    with request.app.state.db.connect() as db:
        detail = node_detail(node_row(db, nodeId), db)
        detail["layout"] = projected_layout(request.app.state.rules, detail["layout"], detail["space"])
        return detail


@router.post("/projects/{projectId}/nodes", status_code=201)
def create_node(request: Request, projectId: ResourceId, payload: Annotated[dict, Body()]):
    rules = request.app.state.rules
    checked = rules.run("node", payload)
    node = checked["node"]
    from render_stage import initialize_views, regenerate_views
    parent_id = node["parentId"]
    space, layout = node.get("space"), node.get("layout")
    issues = checked["issues"]
    with request.app.state.db.connect(write=True) as db:
        project = project_row(db, projectId, active=True)
        total = db.execute("SELECT count(*) FROM workbench_nodes WHERE projectId = ?", (projectId,)).fetchone()[0]
        if total >= MAX_NODES:
            raise ApiError(409, "INVALID_STATE", "项目节点已达上限 500，请导出备份后新建项目")
        parent = node_row(db, parent_id) if parent_id else None
        if parent and parent["projectId"] != projectId:
            raise missing("父节点")
        if node["kind"] == "plan" and (not parent or parent["kind"] != "space"):
            raise invalid("方案只能建在空间下")
        if node["kind"] in {"white", "render"}:
            allowed = {"plan", "edit", "white"} if node["kind"] == "render" else {"plan", "edit"}
            if not parent or parent["kind"] not in allowed:
                raise invalid("渲染只能建在方案下")
        source = node_row(db, node["sourceNodeId"]) if node.get("sourceNodeId") else None
        if source and source["projectId"] != projectId:
            raise missing("复制来源节点")
        if node["kind"] != "space" and source and source["parentId"] == parent_id and source["space"] is not None:
            space = json.loads(source["space"])
        if layout is not None:
            layout_space = space if space is not None else resolve_space(db, parent)
            layout = projected_layout(rules, layout, layout_space)
            issues += rules.run("layout", {"space": layout_space, "layout": layout})["issues"]
        if node["kind"] in {"white", "render"} and not (
            node["kind"] == "white" and node.get("allowLayoutErrors")
        ) and any(issue["severity"] == "error" for issue in issues):
            raise ApiError(400, "VALIDATION_FAILED", "开始渲染前须先解决越界、重叠等问题", issues)
        inherited_si = None
        space_copy = node["kind"] == "space" and layout is not None and source and source["kind"] == "space" and source["parentId"] == parent_id
        if node["kind"] == "space":
            inherited_si = project["siStyle"]
            if source and source["kind"] == "space":
                if source["siStyle"]:
                    inherited_si = source["siStyle"]
                elif source["layout"] is not None:
                    inferred = rules.run("layout-si", json.loads(source["layout"]))["siStyle"]
                    inherited_si = inferred or inherited_si
        now = timestamp()
        row = db.execute("""
            INSERT INTO workbench_nodes (id, projectId, parentId, kind, name, strategy, siStyle, origin,
                space, layout, createdAt, sourceNodeId)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *
        """, (
            str(uuid4()), projectId, parent_id, node["kind"], node["name"], node.get("strategy"),
            node.get("siStyle") or inherited_si, "generator" if node["kind"] == "plan" else "user",
            json.dumps(space, ensure_ascii=False) if space is not None else None,
            json.dumps(layout, ensure_ascii=False) if layout is not None else None, now,
            source["id"] if source else None,
        )).fetchone()
        if node["kind"] in {"white", "render"} or (node["kind"] == "plan" and source):
            initialize_views(db, row, rules, source or parent)
        if space_copy:
            if source["siStyle"] is None:
                db.execute("UPDATE workbench_nodes SET siStyle = ? WHERE id = ?", (inherited_si, source["id"]))
            for camera in db.execute("SELECT * FROM stage_cameras WHERE nodeId = ?", (source["id"],)).fetchall():
                db.execute("INSERT INTO stage_cameras (id,nodeId,camera,sort,deletedAt) VALUES (?,?,?,?,?)",
                           (str(uuid4()), row["id"], camera["camera"], camera["sort"], camera["deletedAt"]))
            regenerate_views(db, row, rules)
        db.execute("UPDATE projects SET updatedAt = ? WHERE id = ?", (now, projectId))
        return {"node": node_detail(row, db), "issues": issues}


@router.patch("/nodes/{nodeId}")
def rename(request: Request, nodeId: ResourceId, payload: Annotated[dict, Body()]):
    name = request.app.state.rules.run("rename", payload)["name"]
    with request.app.state.db.connect(write=True) as db:
        row = node_row(db, nodeId)
        project_row(db, row["projectId"], active=True)
        if row["name"] == name:
            return node_detail(row, db)
        record_edit(db, row, "name")
        changed = db.execute("UPDATE workbench_nodes SET name = ? WHERE id = ? RETURNING *", (name, nodeId)).fetchone()
        return node_detail(changed, db)


@router.patch("/nodes/{nodeId}/space")
def update_node_space(request: Request, nodeId: ResourceId, payload: Annotated[dict, Body()]):
    rules = request.app.state.rules
    with request.app.state.db.connect(write=True) as db:
        row = node_row(db, nodeId)
        project_row(db, row["projectId"], active=True)
        checked = rules.run("node-space", {"update": payload, "stored": resolve_space(db, row)})
        space, prior = checked["space"], checked["previous"]
        if prior == space:
            return {"node": node_detail(row, db), "issues": checked["issues"]}
        if prior != checked["expected"]:
            raise ApiError(409, "REVISION_CONFLICT", "空间已在其他窗口修改，请重新打开后再编辑")

        record_edit(db, row, "space")

        def moved_layout(raw):
            if raw is None:
                return None
            result = rules.run("space-layout", {"layout": json.loads(raw), "before": prior, "after": space})
            return json.dumps(result["layout"], ensure_ascii=False)

        db.execute(
            "UPDATE workbench_nodes SET space = ? WHERE parentId = ? AND space IS NULL",
            (json.dumps(prior, ensure_ascii=False), nodeId),
        )
        changed = db.execute(
            "UPDATE workbench_nodes SET space = ?, layout = ? WHERE id = ? RETURNING *",
            (json.dumps(space, ensure_ascii=False), moved_layout(row["layout"]), nodeId),
        ).fetchone()
        if row["kind"] == "render":
            db.execute("""
                UPDATE stage_cameras SET camera = json_set(
                    camera, '$.backgroundRevision', coalesce(json_extract(camera, '$.backgroundRevision'), 0) + 1
                ) WHERE nodeId = ?
            """, (nodeId,))
        draft = db.execute("SELECT layout FROM workbench_drafts WHERE baseNodeId = ?", (nodeId,)).fetchone()
        now = timestamp()
        # A facade projection does not invalidate another edit of the draft.
        if draft and {k: v for k, v in prior.items() if k != "facade"} != {k: v for k, v in space.items() if k != "facade"}:
            db.execute(
                "UPDATE workbench_drafts SET layout = ?, revision = revision + 1, updatedAt = ? WHERE baseNodeId = ?",
                (moved_layout(draft["layout"]), now, nodeId),
            )
        db.execute("UPDATE projects SET updatedAt = ? WHERE id = ?", (now, row["projectId"]))
        return {"node": node_detail(changed, db), "issues": checked["issues"]}


@router.post("/nodes/{nodeId}/{action}")
def visibility(request: Request, nodeId: ResourceId, action: Literal["hide", "restore"]):
    with request.app.state.db.connect(write=True) as db:
        row = node_row(db, nodeId)
        project_row(db, row["projectId"], active=True)
        hidden_at = (row["hiddenAt"] or timestamp()) if action == "hide" else None
        changed = db.execute("UPDATE workbench_nodes SET hiddenAt = ? WHERE id = ? RETURNING *", (hidden_at, nodeId)).fetchone()
        return node_detail(changed, db)


@router.post("/layouts/generate")
def layouts(request: Request, payload: Annotated[dict, Body()]):
    return request.app.state.rules.run("generate", payload)


@router.post("/layouts/validate")
def validate(request: Request, payload: Annotated[dict, Body()]):
    return request.app.state.rules.run("validate", payload)


def draft_json(row, db=None, rules=None):
    layout = json.loads(row["layout"])
    if db is not None and any(item.get("facadeMount") for item in layout["items"]):
        layout = projected_layout(rules, layout, resolve_space(db, node_row(db, row["baseNodeId"])))
    return {**dict(row), "layout": layout}


def draft_rows(db, project_id):
    return db.execute(
        "SELECT * FROM workbench_drafts WHERE projectId = ? ORDER BY updatedAt DESC, baseNodeId",
        (project_id,),
    ).fetchall()


def draft_conflict(row):
    return ApiError(
        409, "REVISION_CONFLICT",
        "草稿已被其他窗口修改，请刷新后再保存" if row else "草稿已不存在，请刷新后再保存",
        {"currentRevision": row["revision"] if row else None},
    )


@router.get("/projects/{projectId}/drafts")
def drafts(request: Request, projectId: ResourceId):
    with request.app.state.db.connect() as db:
        project_row(db, projectId)
        return {"drafts": [draft_json(row, db, request.app.state.rules) for row in draft_rows(db, projectId)]}


@router.get("/projects/{projectId}/draft")
def latest_draft(request: Request, projectId: ResourceId):
    with request.app.state.db.connect() as db:
        project_row(db, projectId)
        rows = draft_rows(db, projectId)
        if not rows:
            raise missing("草稿")
        data = draft_json(rows[0], db, request.app.state.rules)
    return JSONResponse(data, headers={"ETag": f'"{data["revision"]}"'})


@router.put("/projects/{projectId}/draft")
def save_draft(request: Request, projectId: ResourceId, payload: Annotated[dict, Body()], if_match: REVISION_HEADER = None):
    rules = request.app.state.rules
    draft = rules.run("draft", payload)
    base_id, layout = draft["baseNodeId"], draft["layout"]
    expected = current_revision(if_match) if if_match is not None else None
    with request.app.state.db.connect(write=True) as db:
        project_row(db, projectId, active=True)
        base = node_row(db, base_id)
        if base["projectId"] != projectId:
            raise missing("草稿所基于的节点")
        if base["kind"] == "render":
            raise ApiError(409, "INVALID_STATE", "渲染节点不能作为编辑起点")
        prior = db.execute(
            "SELECT * FROM workbench_drafts WHERE projectId = ? AND baseNodeId = ?", (projectId, base_id),
        ).fetchone()
        if prior and expected is None:
            raise ApiError(428, "REVISION_REQUIRED", "已有草稿，请带上 If-Match 版本号保存", {
                "currentRevision": prior["revision"],
            })
        if expected is not None and (prior is None or prior["revision"] != expected):
            raise draft_conflict(prior)
        space = resolve_space(db, base)
        layout = projected_layout(rules, layout, space)
        issues = rules.run("layout", {"space": space, "layout": layout})["issues"]
        raw_previous = prior["layout"] if prior else base["layout"]
        previous = projected_layout(rules, json.loads(raw_previous), space) if raw_previous else None
        intermediate = []
        for checkpoint in draft.get("intermediateLayouts", []):
            checkpoint = projected_layout(rules, checkpoint, space)
            if checkpoint != previous:
                rules.run("layout", {"space": space, "layout": checkpoint})
                intermediate.append(checkpoint)
                previous = checkpoint
        if intermediate or previous != layout:
            record_edit(db, base, "layout", intermediate, prior)
        row = db.execute("""
            INSERT INTO workbench_drafts (projectId, baseNodeId, layout, revision, updatedAt)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(projectId, baseNodeId) DO UPDATE SET
                layout = excluded.layout, revision = excluded.revision, updatedAt = excluded.updatedAt
            RETURNING *
        """, (projectId, base_id, json.dumps(layout, ensure_ascii=False), (expected or 0) + 1, timestamp())).fetchone()
    data = draft_json(row)
    return JSONResponse({"draft": data, "issues": issues}, headers={"ETag": f'"{data["revision"]}"'})


@router.delete("/projects/{projectId}/draft", status_code=204)
def delete_draft(request: Request, projectId: ResourceId, baseNodeId: ResourceId | None = None, if_match: REVISION_HEADER = None):
    expected = current_revision(if_match)
    with request.app.state.db.connect(write=True) as db:
        project_row(db, projectId, active=True)
        rows = draft_rows(db, projectId)
        if baseNodeId is None and len(rows) > 1:
            raise ApiError(409, "REVISION_CONFLICT", "请指定要丢弃草稿的节点")
        row = next((draft for draft in rows if baseNodeId is None or draft["baseNodeId"] == baseNodeId), None)
        if not row or row["revision"] != expected:
            raise draft_conflict(row)
        db.execute("DELETE FROM workbench_drafts WHERE projectId = ? AND baseNodeId = ?", (projectId, row["baseNodeId"]))
    return Response(status_code=204)

