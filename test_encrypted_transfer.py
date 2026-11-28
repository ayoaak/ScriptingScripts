import importlib.util
from pathlib import Path
import tempfile
import unittest

spec=importlib.util.spec_from_file_location('encrypted_transfer',Path(__file__).parent/'scripts/encrypted-transfer.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

@unittest.skipUnless(importlib.util.find_spec('cryptography'), 'optional migration encryption dependency')
class EncryptedTransferTests(unittest.TestCase):
    def test_round_trip_permissions_and_no_overwrite(self):
        with tempfile.TemporaryDirectory() as folder:
            p=Path(folder);source=p/'private';source.write_bytes(b'private-session\0'*100)
            encrypted=p/'relay.enc';key=p/'key';output=p/'restored'
            m.encrypt(source,encrypted,key)
            self.assertNotIn(b'private-session',encrypted.read_bytes())
            self.assertEqual(key.stat().st_mode&0o777,0o600)
            m.decrypt(encrypted,output,key.read_bytes())
            self.assertEqual(output.read_bytes(),source.read_bytes())
            self.assertEqual(output.stat().st_mode&0o777,0o600)
            with self.assertRaises((RuntimeError,FileExistsError)):m.encrypt(source,encrypted,key)
            with self.assertRaises(FileExistsError):m.decrypt(encrypted,output,key.read_bytes())

    def test_tampering_and_wrong_key_never_create_plaintext(self):
        from cryptography.exceptions import InvalidTag
        with tempfile.TemporaryDirectory() as folder:
            p=Path(folder);source=p/'source';source.write_bytes(b'session-data')
            encrypted=p/'relay.enc';key=p/'key';m.encrypt(source,encrypted,key)
            with self.assertRaises(InvalidTag):m.decrypt(encrypted,p/'wrong',b'x'*32)
            damaged=bytearray(encrypted.read_bytes());damaged[-1]^=1;encrypted.write_bytes(damaged)
            with self.assertRaises(InvalidTag):m.decrypt(encrypted,p/'tampered',key.read_bytes())
            self.assertFalse((p/'wrong').exists());self.assertFalse((p/'tampered').exists())
