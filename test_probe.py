"""Offline HTTP contract checks; no Telegram session or credentials needed."""
import unittest
import tempfile
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch
from types import SimpleNamespace
from aiohttp.test_utils import TestClient, TestServer
from telegram_probe import CHUNK, create_app, parse_range, hashtags, login_qr


class Download:
    def __init__(self, chunks):
        self.chunks = iter(chunks)
        self.closed = False

    def __aiter__(self):
        return self

    async def __anext__(self):
        try:
            return next(self.chunks)
        except StopIteration:
            raise StopAsyncIteration

    async def close(self):
        self.closed = True


class FakeTelegram:
    data = bytes(range(256)) * 4097

    async def get_messages(self, entity, ids):
        return SimpleNamespace(document=SimpleNamespace(size=len(self.data), mime_type='video/mp4'), media='sample')

    def iter_download(self, media, offset, request_size, limit):
        self.download = Download([self.data[p:p + request_size]
                                  for p in range(offset, min(len(self.data), offset + request_size * limit), request_size)])
        return self.download


class HttpTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.telegram = FakeTelegram()
        row = {'message_id': 10, 'text': '#食贫道\n视频', 'filename': None, 'duration': 100}
        app = await create_app(self.telegram, None, {'channel_id': '123', 'video_samples': [row]}, 'test-token')
        self.http = TestClient(TestServer(app))
        await self.http.start_server()

    async def asyncTearDown(self):
        await self.http.close()

    async def test_auth_and_allowlist(self):
        response = await self.http.get('/api/samples')
        self.assertEqual(response.status, 401)
        response = await self.http.get('/api/samples?token=test-token')
        rows = await response.json()
        self.assertEqual(rows[0]['id'], '123:10')
        response = await self.http.get('/media/99?token=test-token')
        self.assertEqual(response.status, 404)

    async def test_ranges_and_head(self):
        size = len(self.telegram.data)
        for header, start, end in [('bytes=0-99', 0, 99),
                                   ('bytes=524280-524310', CHUNK - 8, CHUNK + 22),
                                   ('bytes=-100', size - 100, size - 1),
                                   ('bytes=1048800-', 1048800, size - 1)]:
            response = await self.http.get('/media/10?token=test-token', headers={'Range': header})
            self.assertEqual(response.status, 206)
            self.assertEqual(response.headers['Content-Range'], 'bytes %s-%s/%s' % (start, end, size))
            self.assertEqual(await response.read(), self.telegram.data[start:end + 1])
            self.assertTrue(self.telegram.download.closed)
        previous_download=self.telegram.download
        response = await self.http.head('/media/10?token=test-token')
        self.assertEqual(response.status, 200)
        self.assertEqual(response.content_length, size)
        self.assertEqual(await response.read(), b'')
        self.assertIs(self.telegram.download,previous_download, 'HEAD must not create an uninitialized Telegram download iterator')
        response = await self.http.get('/media/10?token=test-token', headers={'Range': 'bytes=999999999-'})
        self.assertEqual(response.status, 416)

    async def test_full_file(self):
        response = await self.http.get('/media/10?token=test-token')
        self.assertEqual(response.status, 200)
        self.assertEqual(await response.read(), self.telegram.data)


class ParsingTests(unittest.TestCase):
    def test_tags(self):
        self.assertEqual(hashtags('#食贫道 #B站付费 #小约翰可汗 #食贫道'), ['食贫道', 'B站付费', '小约翰可汗'])

    def test_invalid_ranges(self):
        for value in ['bytes=-0', 'bytes=9-2', 'bytes=', 'bytes=0-1,3-4']:
            with self.assertRaises(ValueError):
                parse_range(value, 10)


class QrTests(unittest.IsolatedAsyncioTestCase):
    async def test_server_expiration_and_image_cleanup(self):
        qr = SimpleNamespace(url='tg://login?token=offline-test', wait=AsyncMock())
        client = SimpleNamespace(connect=AsyncMock(), is_user_authorized=AsyncMock(return_value=False),
                                 qr_login=AsyncMock(return_value=qr))
        process = MagicMock()
        process.poll.return_value = None
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            with patch('telegram_probe.PRIVATE', root), patch('telegram_probe.subprocess.Popen', return_value=process):
                await login_qr(client)
            qr.wait.assert_awaited_once_with()
            self.assertFalse((root / 'telegram-login.png').exists())
            process.terminate.assert_called_once()


if __name__ == '__main__':
    unittest.main()
