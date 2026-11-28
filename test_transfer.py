import importlib.util
import json
from pathlib import Path
import sqlite3
import tarfile
import tempfile
import unittest
import fcntl
import io

spec=importlib.util.spec_from_file_location('transfer',Path(__file__).parent/'scripts/transfer.py')
transfer=importlib.util.module_from_spec(spec);spec.loader.exec_module(transfer)

class TransferTests(unittest.TestCase):
    def test_export_live_lock_and_round_trip(self):
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder);source=root/'source';source.mkdir()
            config={'api_id':123,'api_hash':'a'*32,'access_token':'b'*32,'proxy':'socks5://127.0.0.1:1234'}
            (source/'config.json').write_text(json.dumps(config))
            for name in ('telegram.session','catalog.sqlite3'):
                with sqlite3.connect(str(source/name)) as db:
                    db.execute('PRAGMA journal_mode=WAL')
                    db.execute('CREATE TABLE fixture(value TEXT)');db.execute("INSERT INTO fixture VALUES('preserved')")
            (source/'artwork/avatars').mkdir(parents=True)
            (source/'artwork/avatars/image.jpg').write_bytes(b'cached-artwork')
            archive=root/'transfer.tar.gz'
            with (source/'run.lock').open('a') as lock:
                fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
                with self.assertRaisesRegex(RuntimeError,'仍在运行'):transfer.export(source,archive)
            transfer.export(source,archive)
            self.assertEqual(archive.stat().st_mode & 0o777,0o600)
            dest=root/'restored';transfer.restore(archive,dest)
            restored=json.loads((dest/'config.json').read_text())
            self.assertEqual(restored['access_token'],config['access_token'])
            self.assertEqual(restored['proxy'],'')
            self.assertEqual((dest/'artwork/avatars/image.jpg').read_bytes(),b'cached-artwork')
            with sqlite3.connect(str(dest/'catalog.sqlite3')) as db:self.assertEqual(db.execute('SELECT value FROM fixture').fetchone()[0],'preserved')
            with self.assertRaises(RuntimeError):transfer.restore(archive,dest)
            with self.assertRaises(RuntimeError):transfer.export(source,archive)

    def test_reject_unsafe_archives_without_writing_destination(self):
        for name,kind in [('../escaped',tarfile.REGTYPE),('/absolute',tarfile.REGTYPE),('config.json',tarfile.SYMTYPE),('not-allowed',tarfile.REGTYPE)]:
            with self.subTest(name=name),tempfile.TemporaryDirectory() as folder:
                root=Path(folder);archive=root/'unsafe.tar.gz';dest=root/'dest'
                with tarfile.open(archive,'w:gz') as out:
                    info=tarfile.TarInfo(name);info.type=kind;info.size=1 if kind==tarfile.REGTYPE else 0
                    out.addfile(info,io.BytesIO(b'x') if info.size else None)
                with self.assertRaises(RuntimeError):transfer.restore(archive,dest)
                self.assertEqual(list(dest.iterdir()),[])
                self.assertFalse((root/'escaped').exists())
