#!/usr/bin/env python3
"""AES-256-GCM envelope for temporary migration through an untrusted relay.

The random key must travel separately from the encrypted artifact (e.g. SSH stdin).
Requires cryptography; Ubuntu/Debian: apt-get install python3-cryptography.
"""
import argparse
import os
from pathlib import Path
import sys

MAGIC=b'REX-MIGRATION-1\x00'


def private_write(path,data):
    with os.fdopen(os.open(str(path),os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600),'wb') as stream:
        stream.write(data)


def encrypt(source,destination,key_file):
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    if Path(destination).exists() or Path(key_file).exists():
        raise RuntimeError('Output/key already exists; refusing to overwrite')
    data=Path(source).read_bytes()
    key=AESGCM.generate_key(bit_length=256);nonce=os.urandom(12)
    envelope=MAGIC+nonce+AESGCM(key).encrypt(nonce,data,MAGIC)
    private_write(key_file,key)
    try:private_write(destination,envelope)
    except BaseException:
        Path(key_file).unlink()
        raise


def decrypt(source,destination,key):
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    if len(key)!=32:raise RuntimeError('Expected a 32-byte key')
    envelope=Path(source).read_bytes()
    if not envelope.startswith(MAGIC) or len(envelope)<len(MAGIC)+28:
        raise RuntimeError('Invalid encrypted migration format')
    offset=len(MAGIC);nonce=envelope[offset:offset+12]
    # Authenticate the entire payload before creating any plaintext output.
    data=AESGCM(key).decrypt(nonce,envelope[offset+12:],MAGIC)
    private_write(destination,data)


if __name__=='__main__':
    os.umask(0o077)
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action',choices=['encrypt','decrypt'])
    parser.add_argument('--input',required=True)
    parser.add_argument('--output',required=True)
    key=parser.add_mutually_exclusive_group(required=True)
    key.add_argument('--key-file')
    key.add_argument('--key-stdin',action='store_true')
    args=parser.parse_args()
    try:
        if args.action=='encrypt':
            if not args.key_file:parser.error('encrypt requires --key-file to save its new random key')
            encrypt(args.input,args.output,args.key_file)
        else:
            secret=sys.stdin.buffer.read(33) if args.key_stdin else Path(args.key_file).read_bytes()
            decrypt(args.input,args.output,secret)
        print('Encrypted transfer operation complete; no key material printed.')
    except Exception as error:
        parser.exit(1,'Encrypted transfer failed: '+type(error).__name__+'\n')
