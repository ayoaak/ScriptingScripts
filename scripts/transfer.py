#!/usr/bin/env python3
"""Export a stopped local catalog, or safely import it on a server. Never prints secrets."""
import argparse
from contextlib import closing
import fcntl
import json
import os
from pathlib import Path, PurePosixPath
import shutil
import sqlite3
import tarfile
import tempfile

REQUIRED = {'config.json', 'telegram.session', 'catalog.sqlite3'}

def validate(root):
    config = json.loads((root/'config.json').read_text())
    assert isinstance(config['api_id'], int) and config['api_id'] > 0, 'invalid API ID'
    assert len(config['api_hash']) == 32 and len(config['access_token']) >= 24, 'invalid credentials'
    for name in ('catalog.sqlite3', 'telegram.session'):
        with closing(sqlite3.connect(str(root/name))) as db:
            assert db.execute('PRAGMA integrity_check').fetchone()[0] == 'ok', name+' integrity failed'
    return config

def export(source, archive):
    source, archive = Path(source).resolve(), Path(archive).resolve()
    if archive.exists():
        raise RuntimeError('输出文件已存在，请换一个文件名，避免覆盖备份。')
    if not all((source/name).is_file() for name in REQUIRED):
        raise RuntimeError('缺少配置、已登录会话或完整目录。')
    with (source/'run.lock').open('a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise RuntimeError('本机服务仍在运行。请先停止，再导出；VPS 启动后不要同时运行旧会话。')
        with tempfile.TemporaryDirectory(prefix='rex-transfer-') as directory:
            stage = Path(directory)
            shutil.copyfile(source/'config.json',stage/'config.json')
            for name in ('telegram.session','catalog.sqlite3'):
                with closing(sqlite3.connect(str(source/name))) as src, closing(sqlite3.connect(str(stage/name))) as dest:
                    src.backup(dest)
            if (source/'artwork').exists():
                shutil.copytree(source/'artwork',stage/'artwork')
            validate(stage)
            (stage/'transfer.json').write_text(json.dumps({'format':1,'includes_authorized_session':True}))
            archive.parent.mkdir(parents=True,exist_ok=True)
            with archive.open('xb') as out:
                os.chmod(archive,0o600)
                with tarfile.open(fileobj=out,mode='w:gz') as tar:
                    for path in stage.rglob('*'):
                        relative=str(path.relative_to(stage))
                        if path.is_file() and (relative in REQUIRED|{'transfer.json'} or relative.startswith('artwork/')):
                            tar.add(path,arcname=relative,recursive=False)
    print('导出完成：'+str(archive)+'（包含账号授权，请只经 SSH/SFTP 传输）')

def restore(archive, destination):
    destination = Path(destination).resolve()
    destination.mkdir(parents=True,exist_ok=True,mode=0o700)
    if any(destination.iterdir()):
        raise RuntimeError('目标数据目录非空，停止导入以保护已有会话。')
    with tempfile.TemporaryDirectory(prefix='rex-import-') as directory:
        stage=Path(directory)
        with tarfile.open(archive,'r:gz') as tar:
            total=0;seen=set()
            for member in tar:
                name=PurePosixPath(member.name)
                if (not member.isfile() or name.is_absolute() or '..' in name.parts or '\\' in member.name
                        or member.name in seen or len(seen)>=5000):
                    raise RuntimeError('迁移包包含不安全或重复路径。')
                if member.name not in REQUIRED|{'transfer.json'} and not (name.parts and name.parts[0]=='artwork'):
                    raise RuntimeError('迁移包包含未允许的文件。')
                total+=member.size
                if total>2*1024**3:raise RuntimeError('迁移包超过 2 GiB 限制。')
                seen.add(member.name)
                path=stage.joinpath(*name.parts);path.parent.mkdir(parents=True,exist_ok=True,mode=0o700)
                with tar.extractfile(member) as src,path.open('xb') as out:shutil.copyfileobj(src,out)
                path.chmod(0o600)
        if not REQUIRED<=seen:raise RuntimeError('迁移包缺少配置、会话或目录数据库。')
        if json.loads((stage/'transfer.json').read_text()).get('format')!=1:raise RuntimeError('不支持的迁移包版本。')
        config=validate(stage)
        # A localhost proxy from the Mac cannot be reused on the server.
        config['proxy']=''
        (stage/'config.json').write_text(json.dumps(config,ensure_ascii=False,indent=2))
        shutil.copytree(stage,destination,dirs_exist_ok=True)
        for path in destination.rglob('*'):path.chmod(0o700 if path.is_dir() else 0o600)
    destination.chmod(0o700)
    print('迁移完成；令牌保持不变，本机代理已清空。')

if __name__=='__main__':
    os.umask(0o077)
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('action',choices=['export','import'])
    p.add_argument('--data',required=True)
    p.add_argument('--archive',required=True)
    args=p.parse_args()
    try:
        (export if args.action=='export' else lambda data, archive:restore(archive,data))(args.data,args.archive)
    except (Exception,KeyboardInterrupt) as exc:
        p.exit(1,'迁移停止：'+str(exc)+'\n')
