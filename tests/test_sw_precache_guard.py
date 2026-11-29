"""Guardrail: committed sw-precache.js must match public/ contents."""

from __future__ import annotations

import re
import shutil
import subprocess
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]


def test_sw_precache_is_fresh():
    result = subprocess.run(
        ["node", "scripts/generate-sw-precache.mjs", "--check"],
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
    )
    assert result.returncode == 0, (
        f"stale sw-precache.js — run `npm run build:sw-precache`\n{result.stderr}"
    )


def test_sw_precache_version_is_independent_of_text_line_endings(tmp_path):
    workspace = tmp_path / "workspace"
    shutil.copytree(REPO_ROOT / "public", workspace / "public")
    (workspace / "scripts").mkdir()
    shutil.copy2(
        REPO_ROOT / "scripts" / "generate-sw-precache.mjs",
        workspace / "scripts" / "generate-sw-precache.mjs",
    )

    index = workspace / "public" / "index.html"
    lf_contents = index.read_bytes().replace(b"\r\n", b"\n")
    index.write_bytes(lf_contents)
    lf_result = subprocess.run(
        ["node", "scripts/generate-sw-precache.mjs"],
        cwd=workspace,
        capture_output=True,
        text=True,
        check=True,
    )

    index.write_bytes(lf_contents.replace(b"\n", b"\r\n"))
    crlf_result = subprocess.run(
        ["node", "scripts/generate-sw-precache.mjs"],
        cwd=workspace,
        capture_output=True,
        text=True,
        check=True,
    )

    version_pattern = re.compile(r"version ([0-9a-f]{12})")
    lf_version = version_pattern.search(lf_result.stdout).group(1)
    crlf_version = version_pattern.search(crlf_result.stdout).group(1)
    assert crlf_version == lf_version


def test_sw_precache_version_is_independent_of_svg_line_endings(tmp_path):
    workspace = tmp_path / "workspace"
    shutil.copytree(REPO_ROOT / "public", workspace / "public")
    (workspace / "scripts").mkdir()
    shutil.copy2(
        REPO_ROOT / "scripts" / "generate-sw-precache.mjs",
        workspace / "scripts" / "generate-sw-precache.mjs",
    )

    icon = workspace / "public" / "icons" / "icon.svg"
    lf_contents = icon.read_bytes().replace(b"\r\n", b"\n")
    icon.write_bytes(lf_contents)
    lf_result = subprocess.run(
        ["node", "scripts/generate-sw-precache.mjs"],
        cwd=workspace,
        capture_output=True,
        text=True,
        check=True,
    )

    icon.write_bytes(lf_contents.replace(b"\n", b"\r\n"))
    crlf_result = subprocess.run(
        ["node", "scripts/generate-sw-precache.mjs"],
        cwd=workspace,
        capture_output=True,
        text=True,
        check=True,
    )

    version_pattern = re.compile(r"version ([0-9a-f]{12})")
    lf_version = version_pattern.search(lf_result.stdout).group(1)
    crlf_version = version_pattern.search(crlf_result.stdout).group(1)
    assert crlf_version == lf_version


def test_social_preview_is_not_part_of_the_offline_app_shell():
    precache = (REPO_ROOT / "public" / "sw-precache.js").read_text(encoding="utf-8")
    assert '"/og-image.png"' not in precache


def test_cache_version_distinguishes_where_an_asset_name_ends_and_its_contents_begin(tmp_path):
    from itertools import product

    scripts = tmp_path / "scripts"
    public = tmp_path / "public"
    scripts.mkdir()
    public.mkdir()
    generator = scripts / "generate-sw-precache.mjs"
    shutil.copy2(REPO_ROOT / "scripts" / generator.name, generator)
    versions = {}
    for name, contents in product(["a", "ab", "abc"], ["", "b", "bc", "c"]):
        asset = public / name
        asset.write_text(contents, encoding="utf-8")
        subprocess.run(["node", str(generator)], cwd=tmp_path, check=True, capture_output=True)
        manifest = (public / "sw-precache.js").read_text(encoding="utf-8")
        version = next(line for line in manifest.splitlines() if line.startswith("const PRECACHE_VERSION"))
        assert version not in versions, (versions.get(version), (name, contents))
        versions[version] = (name, contents)
        asset.unlink()
