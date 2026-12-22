import os
import sqlite3
from contextlib import closing, contextmanager
from datetime import datetime, timezone
from pathlib import Path

from storage_gate import exclusive_storage


def timestamp():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


class Database:
    def __init__(self, directory: Path):
        self.path = directory / "workbench-pilot.sqlite3"
        self.gate = directory / ".workbench-pilot-sqlite-gate"

    @contextmanager
    def connect(self, *, write=False):
        with exclusive_storage(self.gate), self._connect(write=write) as db:
            yield db

    @contextmanager
    def _connect(self, *, write):
        with closing(sqlite3.connect(self.path, timeout=15)) as db:
            db.row_factory = sqlite3.Row
            db.create_function("casefold", 1, str.casefold, deterministic=True)
            db.execute("PRAGMA foreign_keys = ON")
            db.execute("PRAGMA synchronous = FULL")
            with db:
                db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
                yield db

    def initialize(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with exclusive_storage(self.gate):
            self._initialize()

    def _initialize(self):
        with closing(sqlite3.connect(self.path, timeout=15)) as db:
            mode = db.execute("PRAGMA journal_mode = DELETE").fetchone()[0]
            if mode != "delete":
                raise RuntimeError("试点数据库需要 DELETE 日志模式")
        with self._connect(write=True) as db:
            version = db.execute("PRAGMA user_version").fetchone()[0]
            if version == 1:
                if "storeType" not in {column["name"] for column in db.execute("PRAGMA table_info(projects)")}:
                    db.execute("ALTER TABLE projects ADD COLUMN storeType TEXT")
                return
            if version != 0:
                raise RuntimeError(f"不支持的试点数据库版本：{version}")
            db.execute("""
                CREATE TABLE projects (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    shopType TEXT NOT NULL,
                    storeType TEXT,
                    market TEXT NOT NULL,
                    siStyle TEXT NOT NULL,
                    revision INTEGER NOT NULL DEFAULT 1,
                    createdAt TEXT NOT NULL,
                    updatedAt TEXT NOT NULL,
                    deletedAt TEXT
                )
            """)
            db.execute("""
                CREATE TABLE drawing_files (
                    id TEXT PRIMARY KEY,
                    projectId TEXT NOT NULL REFERENCES projects(id),
                    sha256 TEXT NOT NULL,
                    contentType TEXT NOT NULL,
                    originalName TEXT,
                    data BLOB NOT NULL,
                    UNIQUE(projectId, sha256)
                )
            """)
            db.execute("""
                CREATE TABLE uploads (
                    id TEXT PRIMARY KEY,
                    fileId TEXT NOT NULL REFERENCES drawing_files(id),
                    page INTEGER,
                    width INTEGER NOT NULL,
                    height INTEGER NOT NULL,
                    createdAt TEXT NOT NULL
                )
            """)
            db.execute("CREATE INDEX drawing_uploads_file ON uploads(fileId)")
            db.execute("PRAGMA user_version = 1")


    def initialize_workbench(self):
        # Additive tables keep this data directory readable by the previous trial release.
        with self.connect(write=True) as db:
            db.execute("""
                CREATE TABLE IF NOT EXISTS workbench_nodes (
                    seq INTEGER PRIMARY KEY AUTOINCREMENT,
                    id TEXT NOT NULL UNIQUE,
                    projectId TEXT NOT NULL REFERENCES projects(id),
                    parentId TEXT REFERENCES workbench_nodes(id),
                    kind TEXT NOT NULL,
                    name TEXT NOT NULL,
                    strategy TEXT,
                    siStyle TEXT,
                    origin TEXT NOT NULL,
                    importedFrom TEXT,
                    sourceNodeId TEXT REFERENCES workbench_nodes(id),
                    space TEXT,
                    layout TEXT,
                    hiddenAt TEXT,
                    createdAt TEXT NOT NULL
                )
            """)
            if "sourceNodeId" not in {column["name"] for column in db.execute("PRAGMA table_info(workbench_nodes)")}:
                db.execute("ALTER TABLE workbench_nodes ADD COLUMN sourceNodeId TEXT REFERENCES workbench_nodes(id)")
            db.execute("CREATE INDEX IF NOT EXISTS workbench_nodes_project ON workbench_nodes(projectId, seq)")
            db.execute("""
                CREATE TABLE IF NOT EXISTS workbench_drafts (
                    projectId TEXT NOT NULL REFERENCES projects(id),
                    baseNodeId TEXT NOT NULL REFERENCES workbench_nodes(id),
                    layout TEXT NOT NULL,
                    revision INTEGER NOT NULL,
                    updatedAt TEXT NOT NULL,
                    PRIMARY KEY(projectId, baseNodeId)
                )
            """)



            statements = (
                """CREATE TABLE IF NOT EXISTS workbench_node_history (
                    seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE,
                    nodeId TEXT NOT NULL REFERENCES workbench_nodes(id),
                    kind TEXT NOT NULL, snapshot TEXT NOT NULL, savedAt TEXT NOT NULL)""",
                """CREATE INDEX IF NOT EXISTS workbench_node_history_node
                   ON workbench_node_history(nodeId, seq)""",
                """CREATE TABLE IF NOT EXISTS stage_cameras (
                    id TEXT PRIMARY KEY, nodeId TEXT NOT NULL REFERENCES workbench_nodes(id),
                    camera TEXT NOT NULL, sort INTEGER NOT NULL, deletedAt TEXT,
                    UNIQUE(nodeId, sort))""",
                """CREATE TABLE IF NOT EXISTS stage_files (
                    id TEXT PRIMARY KEY, projectId TEXT NOT NULL REFERENCES projects(id),
                    kind TEXT NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL, sha TEXT NOT NULL,
                    data BLOB NOT NULL, width INTEGER, height INTEGER, UNIQUE(projectId, kind, sha, name))""",
                """CREATE TABLE IF NOT EXISTS stage_renders (
                    id TEXT PRIMARY KEY, nodeId TEXT NOT NULL REFERENCES workbench_nodes(id),
                    cameraId TEXT NOT NULL REFERENCES stage_cameras(id), mode TEXT NOT NULL,
                    fileId TEXT NOT NULL REFERENCES stage_files(id), width INTEGER NOT NULL, height INTEGER NOT NULL,
                    layoutSignature TEXT NOT NULL, cameraSignature TEXT NOT NULL, createdAt TEXT NOT NULL,
                    UNIQUE(nodeId,cameraId,mode,layoutSignature,cameraSignature))""",
                """CREATE TABLE IF NOT EXISTS stage_displays (
                    nodeId TEXT PRIMARY KEY REFERENCES workbench_nodes(id),
                    revision INTEGER NOT NULL, edits TEXT NOT NULL)""",
                """CREATE TABLE IF NOT EXISTS stage_exports (
                    id TEXT PRIMARY KEY, nodeId TEXT NOT NULL REFERENCES workbench_nodes(id),
                    kind TEXT NOT NULL, value TEXT NOT NULL, createdAt TEXT NOT NULL)""",
            )
            statements += (
                """CREATE TABLE IF NOT EXISTS display_tasks (
                    id TEXT PRIMARY KEY, name TEXT NOT NULL, market TEXT NOT NULL, siStyle TEXT NOT NULL,
                    revision INTEGER NOT NULL DEFAULT 1, state TEXT NOT NULL, plan TEXT, render TEXT,
                    createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL, deletedAt TEXT)""",
                """CREATE TABLE IF NOT EXISTS display_task_files (
                    id TEXT PRIMARY KEY, taskId TEXT NOT NULL REFERENCES display_tasks(id),
                    name TEXT NOT NULL, mime TEXT NOT NULL, sha TEXT NOT NULL, data BLOB NOT NULL,
                    UNIQUE(taskId,name,mime,sha))""",
                """CREATE TABLE IF NOT EXISTS display_task_exports (
                    id TEXT PRIMARY KEY, taskId TEXT NOT NULL REFERENCES display_tasks(id),
                    payload TEXT NOT NULL, createdAt TEXT NOT NULL)""",
                "CREATE INDEX IF NOT EXISTS display_task_exports_owner ON display_task_exports(taskId,createdAt)",
            )
            for statement in statements:
                db.execute(statement)


def configured_database():
    # An explicit path prevents a successful deploy silently writing into the release directory.
    return Database(Path(os.environ["DATA_DIR"]).resolve())
