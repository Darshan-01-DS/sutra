from pathlib import Path
from zipfile import ZipFile
import json

source = Path("sutra-extension/clipper")
with ZipFile("public/sutra-extension.zip") as archive:
    expected = {p.relative_to(source).as_posix(): p.read_bytes() for p in source.rglob("*") if p.is_file()}
    assert set(archive.namelist()) == set(expected)
    for path, data in expected.items():
        assert archive.read(path) == data, path
    manifest = json.loads(archive.read("manifest.json"))
    assert manifest["host_permissions"] == ["https://sutra-three.vercel.app/*"]
    assert "zip?v=" + manifest["version"] in Path("src/components/ui/ExtensionModal.tsx").read_text()
    print("Verified download against unpacked source", manifest["version"])
