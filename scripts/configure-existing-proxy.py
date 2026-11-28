#!/usr/bin/env python3
"""Add a dedicated Rex virtual host through NPM's documented custom HTTP include.

Does not change NPM proxy-host records or any other domain. Requires root/Docker.
Use --phase http before Certbot webroot issuance, then --phase tls afterwards.
"""
import argparse
from datetime import datetime,timezone
from pathlib import Path
import re
import shutil
import subprocess


def configure(args):
    if not re.fullmatch(r'[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?',args.domain):raise ValueError('Invalid domain')
    if not re.fullmatch(r'[A-Za-z0-9_.-]+',args.container):raise ValueError('Invalid container')
    if not re.fullmatch(r'[A-Za-z0-9_.-]+:[0-9]{1,5}',args.upstream):raise ValueError('Invalid upstream')
    root=Path(args.data_dir)/'nginx';custom=root/'custom';managed=custom/'rex'
    for path in root.rglob('*.conf'):
        if path.parent==managed:continue
        names=re.findall(r'^\s*server_name\s+([^;]+);',path.read_text(errors='replace'),re.M)
        if any(args.domain in group.split() for group in names):raise RuntimeError('Domain already configured: '+str(path))
    custom.mkdir(parents=True,exist_ok=True);managed.mkdir(exist_ok=True)
    shared=custom/'http.conf';target=managed/(args.domain+'.conf')
    original={p:p.read_bytes() if p.exists() else None for p in (shared,target)}
    backup=Path(args.backup_dir)/datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S-%f')
    backup.mkdir(parents=True,mode=0o700)
    for path,data in original.items():
        if data is not None:(backup/path.name).write_bytes(data)
    include='include /data/nginx/custom/rex/*.conf;'
    content=(original[shared] or b'').decode()
    if include not in content:content+='\n# Rex Telegram managed virtual hosts\n'+include+'\n'
    domain=args.domain
    certificate='rex-telegram-'+domain
    challenge='include /etc/nginx/conf.d/include/letsencrypt-acme-challenge.conf;'
    config='server {\n listen 80;\n listen [::]:80;\n server_name '+domain+';\n access_log off;\n '+challenge+'\n'
    config+=' location / { return '+('301 https://$host$request_uri;' if args.phase=='tls' else '404;')+' }\n}\n'
    if args.phase=='tls':
        if not (Path(args.cert_dir)/'live'/certificate/'fullchain.pem').exists():raise RuntimeError('Certificate not issued yet')
        config+='''server {
 listen 443 ssl http2;
 listen [::]:443 ssl http2;
 server_name DOMAIN;
 ssl_certificate /etc/letsencrypt/live/CERT/fullchain.pem;
 ssl_certificate_key /etc/letsencrypt/live/CERT/privkey.pem;
 ssl_protocols TLSv1.2 TLSv1.3;
 access_log off;
 resolver 127.0.0.11 valid=30s ipv6=off;
 location / {
  set $rex_backend UPSTREAM;
  proxy_pass http://$rex_backend;
  proxy_http_version 1.1;
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-Proto https;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  proxy_set_header Connection "";
  proxy_buffering off;
  proxy_read_timeout 3600s;
  proxy_send_timeout 3600s;
 }
}
'''.replace('DOMAIN',domain).replace('CERT',certificate).replace('UPSTREAM',args.upstream)
    try:
        shared.write_text(content);target.write_text(config)
        subprocess.run(['docker','exec',args.container,'nginx','-t'],check=True)
        subprocess.run(['docker','exec',args.container,'nginx','-s','reload'],check=True)
    except BaseException:
        for path,data in original.items():
            if data is None:path.unlink(missing_ok=True)
            else:path.write_bytes(data)
        raise
    if args.phase=='tls':
        unit=Path('/etc/systemd/system/rex-telegram-cert-renew.service')
        timer=unit.with_suffix('.timer')
        unit.write_text('''[Unit]
Description=Renew Rex Telegram HTTPS certificate
After=docker.service
[Service]
Type=oneshot
ExecStart=/usr/bin/docker exec CONTAINER certbot renew --cert-name CERT --quiet --deploy-hook "nginx -t && nginx -s reload"
'''.replace('CONTAINER',args.container).replace('CERT',certificate))
        timer.write_text('''[Unit]
Description=Daily Rex Telegram certificate renewal check
[Timer]
OnCalendar=daily
RandomizedDelaySec=1h
Persistent=true
[Install]
WantedBy=timers.target
''')
        subprocess.run(['systemctl','daemon-reload'],check=True)
        subprocess.run(['systemctl','enable','--now',timer.name],check=True)
    print('Rex proxy phase complete:',args.phase,'backup:',backup)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--domain',required=True)
    p.add_argument('--phase',choices=['http','tls'],required=True)
    p.add_argument('--data-dir',required=True)
    p.add_argument('--cert-dir',required=True)
    p.add_argument('--container',default='npm-app-1')
    p.add_argument('--upstream',default='rex-telegram-catalog:8766')
    p.add_argument('--backup-dir',default='/root/rex-migration/proxy-backups')
    configure(p.parse_args())
