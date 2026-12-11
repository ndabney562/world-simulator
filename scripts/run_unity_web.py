#!/usr/bin/env python3
"""Run the pinned Editor and restore build-only serialized settings on exit."""
import json
import os
import subprocess
import sys
from pathlib import Path


def _strip_cesium_for_webgl(project: Path) -> None:
    for pkg_file in (project / 'Packages/manifest.json', project / 'Packages/packages-lock.json'):
        if not pkg_file.is_file():
            continue
        try:
            data = json.loads(pkg_file.read_text(encoding='utf-8'))
        except (ValueError, UnicodeDecodeError):
            continue
        deps = data.get('dependencies')
        if isinstance(deps, dict) and 'com.cesium.unity' in deps:
            deps.pop('com.cesium.unity', None)
            pkg_file.write_text(json.dumps(data, indent=2) + '\n', encoding='utf-8')
    for asmdef in (
        project / 'Assets/WorldSim/Providers/WorldSim.Providers.asmdef',
        project / 'Assets/WorldSim/Tests/EditMode/WorldSim.Tests.EditMode.asmdef',
    ):
        if not asmdef.is_file():
            continue
        try:
            data = json.loads(asmdef.read_text(encoding='utf-8'))
        except (ValueError, UnicodeDecodeError):
            continue
        refs = data.get('references')
        if isinstance(refs, list) and 'CesiumForUnity' in refs:
            data['references'] = [r for r in refs if r != 'CesiumForUnity']
            asmdef.write_text(json.dumps(data, indent=4) + '\n', encoding='utf-8')


def run(editor, project, log):
    project = Path(project)
    files = list((project / 'ProjectSettings').glob('*'))
    files += list((project / 'Assets').rglob('*.asset'))
    files += list((project / 'Packages').glob('*.json'))
    for rel in (
        'Assets/WorldSim/Providers/WorldSim.Providers.asmdef',
        'Assets/WorldSim/Tests/EditMode/WorldSim.Tests.EditMode.asmdef',
    ):
        p = project / rel
        if p.is_file():
            files.append(p)
    original = {p: p.read_bytes() for p in files if p.is_file()}
    try:
        _strip_cesium_for_webgl(project)
        return subprocess.call([str(editor), '-batchmode', '-nographics', '-projectPath', str(project),
                                '-buildTarget', 'WebGL', '-executeMethod', 'WorldSim.EditorTools.WebBuild.Build',
                                '-quit', '-logFile', str(log)])
    finally:
        for path, content in original.items():
            if not path.exists() or path.read_bytes() != content:
                path.write_bytes(content)


if __name__ == '__main__':
    root = Path(__file__).resolve().parent.parent
    editor_root = Path(os.environ.get('WORLD_SIM_UNITY_ROOT', '/Applications/Unity/Hub/Editor/6000.3.26f1'))
    sys.exit(run(editor_root / 'Unity.app/Contents/MacOS/Unity', root / 'apps/unity',
                 root / 'core/target/desktop-web-build.log'))
