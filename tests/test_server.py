import tempfile
import unittest
from pathlib import Path
from server.inject import inject,render


class Build(unittest.TestCase):
    def test_clean_build(self):
        with tempfile.TemporaryDirectory() as directory:
            build = Path(directory)
            index = build / "index.html"
            index.write_text("<html><head></head><body></body></html>")
            (build / "index.html.br").write_bytes(b"placeholder")
            source = Path("metrics-bar.js")
            inject(build, source)
            self.assertFalse((build / "index.html.br").exists())
            script, = build.glob("owui-metrics-*.js")
            self.assertEqual(script.read_bytes(), render(source))
            self.assertIn(script.name, index.read_text())
            with self.assertRaises(ValueError):
                inject(build, source)

    def test_unknown_layout(self):
        with tempfile.TemporaryDirectory() as directory:
            build = Path(directory)
            index = build / "index.html"
            index.write_text("unexpected")
            with self.assertRaises(ValueError):
                inject(build, Path("metrics-bar.js"))
            self.assertEqual(index.read_text(), "unexpected")

    def test_previous_assets_and_incomplete_markup(self):
        with tempfile.TemporaryDirectory() as directory:
            build = Path(directory)
            index = build / 'index.html'
            for html in ('<head>', '<head><script data-vix-metrics></script></head>'):
                index.write_text(html)
                with self.assertRaises(ValueError):
                    inject(build, Path('metrics-bar.js'))
                self.assertEqual(index.read_text(), html)
            index.write_text('<head></head>')
            (build/'owui-metrics-old.js').touch()
            with self.assertRaises(FileExistsError):
                inject(build, Path('metrics-bar.js'))

    def test_probe(self):
        import runpy
        import hashlib
        probe = runpy.run_path('check-build.py')['VERIFY']
        with tempfile.TemporaryDirectory() as directory:
            build = Path(directory)
            (build/'index.html').write_text('<head></head>')
            source = Path('metrics-bar.js')
            for suffix in ('br','gz','zst'):
                (build/('index.html.' + suffix)).touch()
            inject(build,source)
            code = probe.replace("'/app/build'", repr(directory)).replace(
                'sys.argv[1]',repr(hashlib.sha256(render(source)).hexdigest()))
            exec(code,{})
            next(build.glob('owui-metrics-*.js')).write_bytes(b'changed')
            with self.assertRaises(SystemExit):
                exec(code,{})

    def test_check_commands(self):
        import runpy
        import json
        from unittest.mock import Mock
        from contextlib import redirect_stdout
        from io import StringIO
        check = runpy.run_path('check-build.py')['check']
        for end in ('running','changed'):
            docker = Mock(side_effect=['running base start true','','','','','',end+' base start true'])
            check.__globals__['docker'] = docker
            with redirect_stdout(StringIO()):
                if end == 'changed':
                    with self.assertRaises(RuntimeError):
                        check('web')
                else:
                    check('web')
            commands = docker.call_args_list
            self.assertEqual(commands[0],commands[-1])
            image = json.loads(commands[2].kwargs['data'])['services']['probe']['image']
            self.assertIn(image,commands[3].args)
            self.assertIn('--network=none',commands[3].args)
            self.assertEqual(commands[4].args,('image','rm',image))
            self.assertEqual(commands[5].args,('image','rm',commands[1].args[-1]))

    def test_context_map(self):
        import json
        with tempfile.TemporaryDirectory() as d:
            source=Path(d)/'metrics-bar.js'
            source.write_bytes(Path('metrics-bar.js').read_bytes())
            config=source.with_name('model-context.json')
            config.write_text(json.dumps({'model "one"':65536}))
            self.assertIn(json.dumps({'model "one"':65536}).encode(),render(source))
            for v in [True,0,-1,'2048',1.5,None]:
                config.write_text(json.dumps({'model':v}))
                with self.assertRaises(ValueError):render(source)
