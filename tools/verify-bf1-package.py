"""Verify the installable artifact matches current source, without running the app."""
import hashlib
import json
import struct
from pathlib import Path
from zipfile import ZipFile

root = Path(__file__).resolve().parents[1]
source = root / 'Battlefield1Stats'
artifact = source / 'Battlefield1Stats.scripting'
archive_bytes = artifact.read_bytes()
assert archive_bytes == (root / 'dist/bf1.zip').read_bytes(), 'ZIP and installable differ'
expected = {p.relative_to(source).as_posix(): p for p in source.rglob('*') if p.is_file() and p.suffix in {'.ts', '.tsx', '.json', '.md', '.png'} and 'ranks' not in p.relative_to(source).parts}
with ZipFile(artifact) as archive:
    names = archive.namelist()
    assert len(names) == len(set(names)), 'Duplicate archive paths'
    assert set(names) == set(expected), 'Unexpected or missing archive paths'
    assert archive.testzip() is None, 'ZIP CRC check failed'
    for name in names:
        assert not name.startswith('/') and '..' not in Path(name).parts
        assert archive.read(name) == expected[name].read_bytes(), name
    meta = json.loads(archive.read('script.json'))
    assert meta['name'] == '战地战绩查询' and meta['version'] == '0.5.1'
    icon = archive.read(meta['iconImage'])
    assert icon[:8] == b'\x89PNG\r\n\x1a\n'
    width, height = struct.unpack('>II', icon[16:24])
    assert width > 0 and height > 0
    assert not {'core/api.ts', 'core/model.ts', 'core/controller.ts', 'core/store.ts'}.intersection(names)
result = {'version': meta['version'], 'files': len(names), 'bytes': len(archive_bytes), 'sha256': hashlib.sha256(archive_bytes).hexdigest(), 'gitBlobSha': hashlib.sha1(f'blob {len(archive_bytes)}\0'.encode() + archive_bytes).hexdigest(), 'icon': {'width': width, 'height': height}, 'sourceMatches': True, 'nativeDeviceVerified': False}
(root / 'dist/bf1-manifest.json').write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
print(json.dumps(result, ensure_ascii=False))
