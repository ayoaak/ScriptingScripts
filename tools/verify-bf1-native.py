"""Capture each offline fixture on a connected Scripting App; retain real results.

Requires the dedicated debug script to be selected and idle. This runner uses
--no-sync only after checking the App's exact TS/TSX hashes against the desktop.
It never attaches/replaces scripts, stops manual previews, or touches storage.
"""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess

parser = argparse.ArgumentParser()
parser.add_argument('--cli', required=True)
parser.add_argument('--workspace', required=True)
parser.add_argument('--script', default='Bf')
parser.add_argument('--cases', nargs='*')
args = parser.parse_args()
workspace = Path(args.workspace).resolve()
output = workspace / 'native-results'
output.mkdir(exist_ok=True)
command = ['node', str(Path(args.cli).resolve())]


def invoke(arguments):
    result = subprocess.run(command + arguments + ['--json'], cwd=workspace, capture_output=True, text=True, timeout=30)
    try:
        parsed = json.loads(result.stdout)
    except ValueError:
        raise RuntimeError('CLI returned no JSON result: ' + result.stderr[:200])
    return parsed


inspection = invoke(['scripts', 'inspect', args.script])
if inspection.get('status') != 'completed':
    raise RuntimeError(inspection.get('error'))
source = workspace / 'scripts' / args.script
remote = {}
for entry in inspection['result']['files']:
    name = entry['path']
    # 3.2.2.40 currently reports this erroneous prefix in inspect results.
    # Strip it for read-only hash comparison, never for writing any App path.
    prefix = 'ipts/' + args.script + '/'
    if name.startswith(prefix):
        name = name[len(prefix):]
    remote[name] = entry['sha256']
for file in source.rglob('*'):
    if file.suffix in {'.ts', '.tsx'}:
        relative = file.relative_to(source).as_posix()
        if remote.get(relative) != hashlib.sha256(file.read_bytes()).hexdigest():
            raise RuntimeError('App source differs: ' + relative)

pages = args.cases or ['app', 'home', 'mine', 'online', 'player', 'core', 'info', 'weapons', 'vehicles', 'reports', 'weapon-sheet', 'vehicle-sheet', 'report-sheet', 'weapon-full', 'vehicle-full', 'report-full', 'round-weapon', 'home-empty', 'mine-empty', 'player-error', 'weapons-empty', 'vehicles-empty', 'reports-empty', 'player-partial']
results = []
for page in pages:
    case_id = page
    parameters = {'page': page}
    if page.endswith('-dark'):
        parameters = {'page': page[:-5], 'dark': True}
    elif page.endswith('-large'):
        parameters = {'page': page[:-6], 'large': True}
    elif page.endswith('-bfv'):
        parameters = {'page': page[:-4], 'game': 'bfv'}
    result = invoke(['run', args.script, '--no-sync', '--screenshot', '--ready-log', 'BF_VERIFY_READY', '--capture-after', '1', '--timeout', '20', '--query-parameters', json.dumps(parameters), '--output', str(output)])
    (output / (case_id + '.json')).write_text(json.dumps(result, ensure_ascii=False, indent=2))
    results.append({'case': case_id, 'status': result.get('status'), 'error': result.get('error'), 'result': result.get('result')})
    (output / 'manifest.json').write_text(json.dumps(results, ensure_ascii=False, indent=2))
    print(json.dumps({'case': case_id, 'status': result.get('status'), 'error': result.get('error')}, ensure_ascii=False), flush=True)
    if result.get('status') != 'completed':
        raise RuntimeError('Native case failed; remaining cases were not run: ' + case_id)
