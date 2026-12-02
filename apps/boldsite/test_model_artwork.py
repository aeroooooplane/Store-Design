from io import BytesIO
from pathlib import Path
from types import SimpleNamespace
import tempfile
import unittest

from PIL import Image
from contract import ApiError
from model_artwork import store_artwork, artwork_file
from storage import Database, timestamp


class ModelArtworkTests(unittest.TestCase):
    def setUp(self):
        self.db = Database(Path(self.enterContext(tempfile.TemporaryDirectory())))
        self.db.initialize()
        self.db.initialize_workbench()
        self.request = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(db=self.db)), headers={})
        with self.db.connect(write=True) as db:
            db.execute("INSERT INTO projects (id,name,shopType,market,siStyle,createdAt,updatedAt) VALUES (?,?,?,?,?,?,?)",
                       ("p", "虚构画面测试", "side_hall", "domestic", "SI2.0", timestamp(), timestamp()))

    def test_normalizes_and_serves_an_immutable_picture(self):
        output = BytesIO()
        Image.new("RGB", (3200, 1600), "red").save(output, "PNG")
        result = store_artwork(self.request, "p", "画面.png", output.getvalue())
        self.assertEqual((result["width"], result["height"]), (1600, 800))
        self.assertEqual(result["fit"], "contain")
        again = store_artwork(self.request, "p", "画面.png", output.getvalue())
        self.assertEqual(again["fileId"], result["fileId"])
        response = artwork_file(self.request, result["fileId"])
        self.assertEqual(response.media_type, "image/webp")
        self.request.headers["if-none-match"] = response.headers["etag"]
        self.assertEqual(artwork_file(self.request, result["fileId"]).status_code, 304)

    def test_rejects_fake_images_and_unknown_projects(self):
        with self.assertRaises(ApiError):
            store_artwork(self.request, "p", "bad.png", b"<svg onload='alert(1)'/>")
        with self.assertRaises(ApiError):
            store_artwork(self.request, "missing", "bad.png", b"png")
