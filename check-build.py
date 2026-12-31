"""Build and inspect a temporary image without starting WebUI or mounting data."""
import hashlib
import json
from pathlib import Path
from server.inject import render
import secrets
import subprocess
import sys

ROOT = Path(__file__).resolve().parent
VERIFY = """
import hashlib,sys
from pathlib import Path
root = Path('/app/build')
html = (root/'index.html').read_text()
sha = sys.argv[1]
name = 'owui-metrics-' + sha[:16] + '.js'
if (html.count('data-owui-metrics') != 1 or
    f'<script data-owui-metrics src="/{name}"></script>' not in html or
    hashlib.sha256((root/name).read_bytes()).hexdigest() != sha or
    any((root/('index.html.'+suffix)).exists() for suffix in ('br','gz','zst'))):
    sys.exit('Unexpected WebUI assets')
"""

def docker(*args, data=None):
    return subprocess.run(['docker', *args], cwd=ROOT, input=data, text=True,
                          stdout=subprocess.PIPE, check=True).stdout.strip()

def state(container):
    return docker('container','inspect','--format',
                  '{{.Id}} {{.Image}} {{.State.StartedAt}} {{.State.Running}}',container)

def check(container):
    before = state(container)
    _, base, _, running = before.split()
    if running != 'true':
        raise ValueError('Expected a running Open WebUI container')
    project = 'metricscheck' + secrets.token_hex(8)
    alias, image = project + ':base', project + ':probe'
    spec = {'services': {'probe': {'image': image, 'build': {
        'context': '.', 'args': {'BASE_IMAGE': alias}}}}}
    sha = hashlib.sha256(render(ROOT/'metrics-bar.js')).hexdigest()
    docker('image','tag',base,alias)
    try:
        docker('compose','-p',project,'-f','-','build','probe',data=json.dumps(spec))
        docker('run','--rm','--pull=never','--network=none','--read-only','--cap-drop=ALL',
               '--entrypoint','python',image,'-B','-c',VERIFY,sha)
    finally:
        for tag in (image,alias):
            try:
                docker('image','rm',tag)
            except subprocess.CalledProcessError:
                print('Check temporary tag', tag, file=sys.stderr)
        if state(container) != before:
            raise RuntimeError('Container state changed during check')
    print('PASS  One metrics script, matching content, no stale compressed index')
    print('PASS  Container ID, image and start time unchanged')

if __name__ == '__main__':
    try:
        check(sys.argv[1] if len(sys.argv)>1 else 'open-webui')
    except (OSError, ValueError, RuntimeError, subprocess.CalledProcessError) as exc:
        sys.exit('STOP  ' + str(exc))
