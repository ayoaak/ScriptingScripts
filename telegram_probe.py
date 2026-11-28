"""Local, read-only Telegram channel and HTTP playback proof of concept."""
import argparse
import asyncio
import getpass
import hmac
import json
import math
import os
from pathlib import Path
import re
import secrets
import subprocess
import contextlib
from urllib.parse import urlparse, unquote

from aiohttp import web
from telethon import TelegramClient, errors, types

ROOT = Path(__file__).resolve().parent
PRIVATE = Path(os.environ.get('REX_DATA_DIR', str(ROOT / '.local'))).expanduser().resolve()
CHUNK = 512 * 1024
EXCLUDED = {'B站付费', 'B站下架'}
DIALOGS = False


@contextlib.contextmanager
def instance_lock():
    """One owner per Telegram SQLite session and HTTP listening port."""
    import fcntl
    os.umask(0o077)
    PRIVATE.mkdir(mode=0o700,exist_ok=True)
    with (PRIVATE/'run.lock').open('a') as lock:
        try:
            fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError:
            raise RuntimeError('已有本机服务正在运行。请先停止旧实例，避免账号会话锁定。')
        try:
            yield
        finally:
            fcntl.flock(lock,fcntl.LOCK_UN)


def dialog(mode, prompt):
    helper = PRIVATE / 'RexTelegramDialog.app' / 'Contents' / 'MacOS' / 'dialog-helper'
    result = subprocess.run([str(helper), mode, prompt], check=True,
                            stdout=subprocess.PIPE, text=True)
    data = json.loads(result.stdout)
    if data['cancelled']:
        raise KeyboardInterrupt()
    return data['value']


def ask(prompt, secret=False):
    if DIALOGS:
        return dialog('secret' if secret else 'input', prompt).strip()
    return (getpass.getpass(prompt) if secret else input(prompt)).strip()


def inform(message, error=False):
    if DIALOGS:
        dialog('error' if error else 'info', message)
    else:
        print(message)


def save_json(path, data):
    temp = path.with_suffix('.tmp')
    temp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding='utf-8')
    temp.chmod(0o600)
    temp.replace(path)


def configuration():
    path = PRIVATE / 'config.json'
    if path.exists():
        return json.loads(path.read_text(encoding='utf-8'))
    print('首次配置：API 信息只保存到本机 .local/config.json。')
    api_id = int(ask('Telegram API ID: '))
    api_hash = ask('Telegram API Hash（输入隐藏）: ', secret=True)
    if api_id <= 0 or not re.fullmatch(r'[0-9a-fA-F]{32}', api_hash):
        raise ValueError('API ID 或 API Hash 格式错误')
    proxy = ask('SOCKS5 代理地址（例如 socks5://127.0.0.1:7890；直连留空）: ')
    config = {'api_id': api_id, 'api_hash': api_hash, 'proxy': proxy,
              'access_token': secrets.token_urlsafe(32)}
    save_json(path, config)
    return config


def proxy_options(value):
    if not value:
        return None
    url = urlparse(value)
    if url.scheme not in ('socks5', 'socks4') or not url.hostname or not url.port:
        raise ValueError('代理地址须为 socks5://主机:端口 或 socks4://主机:端口')
    return {'proxy_type': url.scheme, 'addr': url.hostname, 'port': url.port,
            'username': unquote(url.username) if url.username else None,
            'password': unquote(url.password) if url.password else None,
            'rdns': True}


async def login(client):
    # A visible prompt must appear before a possibly slow network connection.
    phone = ask('Telegram 手机号，含国家代码，例如 +86…（明文显示）: ') if DIALOGS else None
    await client.connect()
    if await client.is_user_authorized():
        return
    if phone is None:
        phone = ask('Telegram 手机号，含国家代码，例如 +86…（明文显示）: ')
    if not re.fullmatch(r'\+[1-9]\d{6,14}', phone.replace(' ', '')):
        raise ValueError('手机号需包含 +国家代码，例如 +86 后接手机号。')
    sent = await client.send_code_request(phone)
    if await client.is_user_authorized():
        return
    method = type(getattr(sent, 'type', None)).__name__
    destinations = {
        'SentCodeTypeApp': 'Telegram 接口返回客户端内验证码方式，但无法确认送达。请查看已登录客户端中的官方服务消息；若没有收到，请取消并使用扫码登录。',
        'SentCodeTypeSms': 'Telegram 返回：验证码通过短信发送。',
        'SentCodeTypeCall': 'Telegram 返回：验证码通过语音电话发送。',
        'SentCodeTypeEmailCode': 'Telegram 返回：验证码通过已配置的邮箱发送。',
        'SentCodeTypeFragmentSms': 'Telegram 返回：需要通过 Fragment 获取验证码。',
    }
    notice = destinations.get(method, 'Telegram 返回的验证码方式：' + method)
    print('Telegram 验证码发送类型：' + method)
    for attempt in range(3):
        code = ask(notice + '\n\n请输入验证码（隐藏显示）。取消可停止，不会自动反复重发。', secret=True)
        try:
            await client.sign_in(phone=phone, code=code)
            return
        except errors.PhoneCodeInvalidError:
            inform('验证码不正确，请检查刚才收到的最新验证码。', error=True)
        except errors.PhoneCodeExpiredError:
            raise RuntimeError('验证码已过期。请关闭旧程序后重新启动；避免频繁申请。')
        except errors.SessionPasswordNeededError:
            for password_attempt in range(3):
                try:
                    await client.sign_in(password=ask('Telegram 两步验证密码（不是短信验证码）', secret=True))
                    return
                except errors.PasswordHashInvalidError:
                    inform('两步验证密码不正确，请重试。', error=True)
            raise RuntimeError('两步验证密码连续输入错误，已停止。')
    raise RuntimeError('验证码连续输入错误，已停止。')


async def login_qr(client):
    import qrcode
    await client.connect()
    if await client.is_user_authorized():
        return
    helper = PRIVATE / 'RexTelegramDialog.app' / 'Contents' / 'MacOS' / 'dialog-helper'
    image_path = PRIVATE / 'telegram-login.png'
    for attempt in range(3):
        qr = await client.qr_login()
        image = qrcode.QRCode(box_size=8, border=4)
        image.add_data(qr.url)
        image.make(fit=True)
        image.make_image(fill_color='black', back_color='white').save(image_path)
        image_path.chmod(0o600)
        # Register the login update handler before displaying the token, and use
        # Telegram's actual expiration instead of assuming a 60 second lifetime.
        task = asyncio.create_task(qr.wait())
        await asyncio.sleep(0)
        window = subprocess.Popen([str(helper), 'qr', str(image_path)],
                                  stdout=subprocess.DEVNULL)
        try:
            while not task.done():
                if window.poll() is not None:
                    task.cancel()
                    with contextlib.suppress(asyncio.CancelledError):
                        await task
                    raise KeyboardInterrupt()
                await asyncio.sleep(0.25)
            try:
                await task
                return
            except errors.SessionPasswordNeededError:
                if window.poll() is None:
                    window.terminate()
                    window.wait()
                for password_attempt in range(3):
                    try:
                        await client.sign_in(password=ask('Telegram 两步验证密码（不是验证码）', secret=True))
                        return
                    except errors.PasswordHashInvalidError:
                        inform('两步验证密码不正确，请重试。', error=True)
                raise RuntimeError('两步验证密码连续输入错误，已停止。')
            except asyncio.TimeoutError:
                print('二维码已过期，正在更新。')
        finally:
            if not task.done():
                task.cancel()
                with contextlib.suppress(asyncio.CancelledError):
                    await task
            if window.poll() is None:
                window.terminate()
            window.wait()
            image_path.unlink(missing_ok=True)
    raise RuntimeError('扫码等待超时，已停止。可重新启动扫码工具。')


def hashtags(text):
    return list(dict.fromkeys(re.findall(r'#([^\W#]\w*)', text or '', re.UNICODE)))


def serialize(message):
    doc = message.document
    video = next((a for a in doc.attributes if isinstance(a, types.DocumentAttributeVideo)), None) if doc else None
    name = next((a.file_name for a in doc.attributes if isinstance(a, types.DocumentAttributeFilename)), None) if doc else None
    return {'message_id': message.id, 'date': message.date.isoformat(),
            'text': message.raw_text or '', 'hashtags': hashtags(message.raw_text),
            'grouped_id': str(message.grouped_id) if message.grouped_id else None,
            'is_video': bool(doc and (doc.mime_type.startswith('video/') or video)),
            'mime_type': doc.mime_type if doc else None, 'filename': name,
            'size': doc.size if doc else None, 'duration': video.duration if video else None}


async def probe(client, channel):
    entity = await client.get_entity(channel)
    if not isinstance(entity, types.Channel) or entity.megagroup:
        raise ValueError('目标不是广播频道')
    pinned = await client.get_messages(entity, filter=types.InputMessagesFilterPinned(), limit=50)
    found = await client.get_messages(entity, search='置顶必看', limit=20)
    indices = {m.id: m for m in list(pinned) + list(found)}
    # Only index posts containing the user-specified phrase are candidates.
    index_posts = [m for m in indices.values() if '置顶必看' in (m.raw_text or '')]
    candidate_creators = sorted({tag for m in index_posts for tag in hashtags(m.raw_text) if tag not in EXCLUDED})
    latest = await client.get_messages(entity, limit=5)
    oldest = [m async for m in client.iter_messages(entity, reverse=True, limit=5)]
    latest_videos = await client.get_messages(entity, filter=types.InputMessagesFilterVideo(), limit=3)
    oldest_videos = [m async for m in client.iter_messages(entity, filter=types.InputMessagesFilterVideo(), reverse=True, limit=3)]
    samples = {m.id: serialize(m) for m in list(latest_videos) + oldest_videos}
    report = {'channel': channel, 'channel_id': str(entity.id), 'title': entity.title,
              'history_complete': False,
              'scope': '第一步：仅读取置顶/索引候选、新旧消息和少量视频；未执行全量同步',
              'index_posts': [serialize(m) for m in index_posts],
              'pinned_posts': [serialize(m) for m in pinned],
              'candidate_creators': candidate_creators,
              'creator_list_verified': False,
              'latest_messages': [serialize(m) for m in latest],
              'oldest_messages': [serialize(m) for m in oldest],
              'video_samples': sorted(samples.values(), key=lambda m: m['message_id']),
              'playback_verified_in_rex': False}
    save_json(PRIVATE / 'probe-report.json', report)
    print('读取成功：置顶帖 %d，索引候选 %d，新旧视频样本 %d。' %
          (len(pinned), len(index_posts), len(samples)))
    print('结果保存在 .local/probe-report.json；UP 主候选名单仍需核对索引原文。')
    return entity, report


def parse_range(header, size):
    if size <= 0:
        raise ValueError('empty file')
    if not header:
        return 0, size - 1, False
    match = re.fullmatch(r'bytes=(\d*)-(\d*)', header.strip())
    if not match or not any(match.groups()):
        raise ValueError('invalid range')
    first, last = match.groups()
    if first:
        start = int(first)
        end = min(int(last), size - 1) if last else size - 1
    else:
        suffix = int(last)
        if suffix == 0:
            raise ValueError('invalid suffix')
        start, end = max(0, size - suffix), size - 1
    if start >= size or end < start:
        raise ValueError('unsatisfiable range')
    return start, end, True


async def create_app(client, entity, report, token, catalog=None):
    allowed = {m['message_id']: m for m in report['video_samples']}

    @web.middleware
    async def authorize(request, handler):
        if request.path == '/healthz':
            connected=client.is_connected()
            return web.json_response({'ready':connected},status=200 if connected else 503)
        supplied = request.headers.get('X-Rex-Token') or request.query.get('token', '')
        if not hmac.compare_digest(supplied.encode('utf-8'), token.encode('utf-8')):
            raise web.HTTPUnauthorized(text='需要本机访问令牌')
        return await handler(request)

    app = web.Application(middlewares=[authorize])
    downloads=asyncio.Semaphore(2)
    if catalog is not None:
        from catalog import install_routes
        catalog_query, catalog_item = install_routes(app, catalog, client, PRIVATE, token)

    def item(request, row):
        # Public origin is supplied by the user in Rex; no Telegram credentials leave this service.
        base = os.environ.get('REX_PUBLIC_BASE_URL','').rstrip('/') or str(request.url.origin())
        mid = row['message_id']
        return {'id': '%s:%s' % (report['channel_id'], mid), 'type': 'url',
                'mediaType': 'movie',
                'title': (row['text'].splitlines() or [row['filename'] or str(mid)])[0],
                'description': row['text'], 'duration': row['duration'],
                'link': '%s/api/detail/%s?token=%s' % (base, mid, token),
                'videoUrl': '%s/media/%s?token=%s' % (base, mid, token)}

    async def samples(request):
        return web.json_response([item(request, row) for row in allowed.values()])

    async def detail(request):
        mid = int(request.match_info['mid'])
        if catalog is not None:
            row=catalog.db.execute(catalog_query+'WHERE e.channel_id=? AND e.message_id=?',
                                   (str(entity.id),mid)).fetchone()
            if not row:raise web.HTTPNotFound()
            return web.json_response(catalog_item(request,row))
        if mid not in allowed:
            raise web.HTTPNotFound()
        return web.json_response(item(request, allowed[mid]))

    async def media(request):
        mid = int(request.match_info['mid'])
        in_catalog=catalog is not None and catalog.db.execute(
            'SELECT 1 FROM episodes WHERE channel_id=? AND message_id=?',(str(entity.id),mid)).fetchone()
        if mid not in allowed and not in_catalog:
            raise web.HTTPNotFound()
        async with downloads:
            message = await client.get_messages(entity, ids=mid)
            if not message or not message.document:
                raise web.HTTPNotFound(text='视频已不可访问')
            size = message.document.size
            try:
                start, end, partial = parse_range(request.headers.get('Range'), size)
            except ValueError:
                return web.Response(status=416, headers={'Content-Range': 'bytes */%s' % size})
            headers = {'Content-Type': message.document.mime_type,
                       'Content-Length': str(end - start + 1), 'Accept-Ranges': 'bytes',
                       'Cache-Control': 'private, no-store'}
            if partial:
                headers['Content-Range'] = 'bytes %s-%s/%s' % (start, end, size)
            response = web.StreamResponse(status=206 if partial else 200, headers=headers)
            aligned = (start // CHUNK) * CHUNK
            iterator = client.iter_download(message.media, offset=aligned,
                                           request_size=CHUNK,
                                           limit=math.ceil((end - aligned + 1) / CHUNK)) if request.method!='HEAD' else None
            # Fetch the first chunk before committing HTTP headers, so connection errors
            # produce a proper error response rather than an apparently successful stream.
            first=None
            try:
                first = await iterator.__anext__() if request.method != 'HEAD' else None
                await response.prepare(request)
                if request.method != 'HEAD':
                    remaining, skip = end - start + 1, start - aligned
                    chunk = first
                    while chunk is not None:
                        payload = bytes(chunk)[skip:skip + remaining]
                        skip = 0
                        await response.write(payload)
                        remaining -= len(payload)
                        if remaining <= 0:
                            break
                        try:
                            chunk = await iterator.__anext__()
                        except StopAsyncIteration:
                            raise ConnectionError('Telegram stream ended before requested range')
                await response.write_eof()
            except ConnectionError:
                pass
            finally:
                if iterator is not None and (first is not None or hasattr(iterator,'_sender')):
                    await iterator.close()
            return response

    app.router.add_get('/api/samples', samples)
    app.router.add_get('/api/detail/{mid:\\d+}', detail)
    app.router.add_get('/media/{mid:\\d+}', media)
    async def health(request):
        return web.json_response({'ready':True})
    app.router.add_get('/healthz', health)
    return app


async def main(args):
    global DIALOGS
    DIALOGS = args.dialogs
    os.umask(0o077)
    PRIVATE.mkdir(mode=0o700, exist_ok=True)
    PRIVATE.chmod(0o700)
    if args.headless and not (PRIVATE/'config.json').exists():
        raise RuntimeError('服务器缺少 config.json，请先迁移配置和会话。')
    config = configuration()
    if 'REX_PROXY' in os.environ:config['proxy']=os.environ['REX_PROXY']
    public_base=os.environ.get('REX_PUBLIC_BASE_URL','').rstrip('/')
    if public_base:
        parsed=urlparse(public_base)
        if parsed.scheme!='https' or not parsed.hostname or parsed.username or parsed.password or parsed.path or parsed.query or parsed.fragment:
            raise ValueError('REX_PUBLIC_BASE_URL 必须为无路径的 HTTPS 源地址')
    client = TelegramClient(str(PRIVATE / 'telegram'), config['api_id'], config['api_hash'],
                            proxy=proxy_options(config.get('proxy')), timeout=15,
                            connection_retries=2, request_retries=2, flood_sleep_threshold=30)
    catalog=None
    try:
        if args.headless:
            await client.connect()
            if not await client.is_user_authorized():
                raise RuntimeError('服务器会话未授权，请先安全迁移已登录会话；服务不会请求验证码。')
        elif args.qr:
            await login_qr(client)
        else:
            await login(client)
        if DIALOGS:
            inform('登录成功。接下来只读频道元数据，完成后会再次提示。')
        if args.catalog:
            from catalog import Catalog, sync_channel, BiliProfiles, VIDEO_CHANNEL, COVER_CHANNEL
            if args.channel.lower()!=VIDEO_CHANNEL:
                raise ValueError('完整目录当前针对 lihaibili 与 lihaiCloud，其他频道请使用样本模式。')
            catalog=Catalog(PRIVATE/'catalog.sqlite3')
            entity=await sync_channel(client,catalog,VIDEO_CHANNEL)
            await sync_channel(client,catalog,COVER_CHANNEL)
            catalog.derive()
            catalog.export_review(PRIVATE)
            save_json(PRIVATE/'catalog-summary.json',catalog.summary())
            if not args.skip_profiles:
                await BiliProfiles(catalog,PRIVATE).enrich()
            save_json(PRIVATE/'catalog-summary.json',catalog.summary())
            samples=catalog.db.execute('SELECT * FROM messages WHERE channel_id=? AND is_video=1 ORDER BY message_id',(str(entity.id),)).fetchall()
            samples=list({r['message_id']:dict(r) for r in list(samples[:3])+list(samples[-3:])}.values())
            report={'channel_id':str(entity.id),'video_samples':samples}
            print(json.dumps(catalog.summary(),ensure_ascii=False),flush=True)
        else:
            entity, report = await probe(client, args.channel)
        if not args.serve:
            return
        app = await create_app(client, entity, report, config['access_token'],catalog=catalog)
        runner = web.AppRunner(app, access_log=None)
        await runner.setup()
        updater=None
        try:
            await web.TCPSite(runner, args.host, args.port).start()
            save_json(PRIVATE / 'rex-settings.json', {
                'baseUrl': public_base or 'http://<这台电脑的局域网IP>:%s' % args.port,
                'accessToken': config['access_token']})
            print('验证服务已启动：%s:%s。Ctrl+C 停止。' % (args.host, args.port))
            print('Rex 配置值保存在 .local/rex-settings.json。请仅在可信局域网测试。')
            if DIALOGS:
                await asyncio.to_thread(inform, '频道样本读取成功，播放验证服务已启动。\n\n请回到 Codex 告知“已启动”，我会继续检查索引。')
            async def refresh():
                while True:
                    await asyncio.sleep(args.sync_interval)
                    try:
                        await sync_channel(client,catalog,VIDEO_CHANNEL)
                        await sync_channel(client,catalog,COVER_CHANNEL)
                        catalog.derive();catalog.export_review(PRIVATE)
                        save_json(PRIVATE/'catalog-summary.json',catalog.summary())
                    except Exception as exc:
                        print('增量同步失败，将在下个周期重试：'+type(exc).__name__,flush=True)
            if catalog is not None and args.sync_interval>0:
                updater=asyncio.create_task(refresh())
            await asyncio.Event().wait()
        finally:
            if updater is not None:
                updater.cancel()
                with contextlib.suppress(asyncio.CancelledError):await updater
            await runner.cleanup()
    finally:
        await client.disconnect()
        if catalog is not None:catalog.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--channel', default='lihaibili')
    parser.add_argument('--serve', action='store_true')
    parser.add_argument('--dialogs', action='store_true', help='使用本机原生输入对话框')
    parser.add_argument('--qr', action='store_true', help='使用已登录 Telegram 客户端扫码授权')
    parser.add_argument('--catalog', action='store_true', help='完整历史元数据入库并提供 UP 主系列')
    parser.add_argument('--skip-profiles', action='store_true', help='复用已有头像资料，跳过本次 B站查询')
    parser.add_argument('--headless',action='store_true',help='仅使用已有授权，不弹窗或请求验证码')
    parser.add_argument('--sync-interval',type=int,default=900,help='服务期间增量同步间隔秒数；0 禁用')
    parser.add_argument('--host', default='127.0.0.1')
    parser.add_argument('--port', type=int, default=8766)
    try:
        with instance_lock():
            asyncio.run(main(parser.parse_args()))
    except KeyboardInterrupt:
        print('\n已停止。')
    except Exception as exc:
        if DIALOGS:
            inform('验证程序已停止：' + type(exc).__name__ + '\n' + str(exc), error=True)
        else:
            raise
