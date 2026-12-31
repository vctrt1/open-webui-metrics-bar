"""Run at image build time on a disposable copy of the WebUI frontend."""
import hashlib,json
import sys
from pathlib import Path


def render(source):
    raw=source.read_bytes()
    config=source.with_name('model-context.json')
    values=json.loads(config.read_text(encoding='utf-8'))
    if not isinstance(values,dict) or any(not k.strip() or k=='__proto__' or
            type(v) is not int or not 0<v<=9007199254740991 for k,v in values.items()):
        raise ValueError('Expected a JSON object mapping model IDs to positive integer context limits')
    marker=b'contextByModel: {}'
    if raw.count(marker)!=1:
        raise ValueError('Missing or duplicate model configuration marker')
    if not values: return raw
    return raw.replace(marker,b'contextByModel: '+json.dumps(values,sort_keys=True,ensure_ascii=True).encode())


def inject(build, source):
    index = build / "index.html"
    html = index.read_text(encoding="utf-8")
    payload = render(source)
    name = "owui-metrics-" + hashlib.sha256(payload).hexdigest()[:16] + ".js"
    tag = f'<script data-owui-metrics src="/{name}"></script>'
    if not payload or html.count("</head>") != 1 or html.count("<head>") != 1 or "data-owui-metrics" in html or "data-vix-metrics" in html:
        raise ValueError("Expected a clean Open WebUI frontend. Rebuild from the original image.")
    if any(build.glob("owui-metrics-*.js")):
        raise FileExistsError(name)
    (build / name).write_bytes(payload)
    index.write_text(html.replace("<head>", "<head>\n" + tag), encoding="utf-8")
    for ext in (".gz", ".br", ".zst"):
        (build / ("index.html" + ext)).unlink(missing_ok=True)


if __name__ == "__main__":
    inject(Path(sys.argv[1]), Path(sys.argv[2]))
