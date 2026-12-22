from __future__ import annotations

from pathlib import Path

import pytest

from projects import (
    ProjectError,
    ProjectLimits,
    ProjectManager,
    ProjectPolicyError,
    is_excluded_file,
    is_supported_text_file,
    resolve_within_root,
)


def _build_sample_project(tmp_path: Path) -> Path:
    root = tmp_path / "sample_app"
    root.mkdir()
    (root / "README.md").write_text("# Sample App\nDemo project.\n", encoding="utf-8")
    (root / "pyproject.toml").write_text(
        '[project]\nname = "sample"\n', encoding="utf-8"
    )
    (root / ".env").write_text("API_KEY=do_not_expose\n", encoding="utf-8")
    (root / ".env.example").write_text("API_KEY=\n", encoding="utf-8")
    (root / "secret.pem").write_text("PRIVATE KEY DATA", encoding="utf-8")

    src = root / "src"
    src.mkdir()
    (src / "main.py").write_text(
        "def greet(name: str) -> str:\n    return f'Hello, {name}'\n\nprint(greet('Jarvis'))\n",
        encoding="utf-8",
    )
    (src / "binary.bin").write_bytes(b"\x00\x01\x02\x03")

    # Excluded noisy directories
    nm = root / "node_modules" / "pkg"
    nm.mkdir(parents=True)
    (nm / "index.js").write_text("console.log('ignored');\n", encoding="utf-8")

    git_dir = root / ".git"
    git_dir.mkdir()
    (git_dir / "config").write_text("[core]\n", encoding="utf-8")
    return root


def test_exclusions_and_supported_extensions(tmp_path: Path) -> None:
    assert is_excluded_file(".env") is True
    assert is_excluded_file(".env.local") is True
    assert is_excluded_file(".env.example") is False
    assert is_excluded_file("server.key") is True
    assert is_excluded_file("memory.db") is True
    assert is_supported_text_file(tmp_path / "app.py") is True
    assert is_supported_text_file(tmp_path / "Dockerfile") is True
    assert is_supported_text_file(tmp_path / ".env") is False
    assert is_supported_text_file(tmp_path / "archive.zip") is False


def test_boundary_blocks_traversal_and_symlinks(tmp_path: Path) -> None:
    root = _build_sample_project(tmp_path)
    outside = tmp_path / "outside.txt"
    outside.write_text("top secret", encoding="utf-8")

    escape_link = root / "escape.txt"
    escape_link.symlink_to(outside)

    with pytest.raises(ProjectPolicyError, match="outside"):
        resolve_within_root(root, "../outside.txt")

    with pytest.raises(ProjectPolicyError, match="outside"):
        resolve_within_root(root, "escape.txt")

    with pytest.raises(ProjectPolicyError, match="Absolute paths"):
        resolve_within_root(root, str(outside))

    with pytest.raises(ProjectPolicyError, match="excluded"):
        resolve_within_root(root, ".env")

    with pytest.raises(ProjectPolicyError, match="excluded"):
        resolve_within_root(root, "node_modules/pkg/index.js")


def test_list_files_excludes_noise_and_secrets(tmp_path: Path) -> None:
    root = _build_sample_project(tmp_path)
    manager = ProjectManager(roots=(root,))

    entries, truncated = manager.list_files()
    assert truncated is False
    assert "src/" in entries
    assert "src/main.py" in entries
    assert ".env.example" in entries
    assert ".env" not in entries
    assert "secret.pem" not in entries
    assert not any("node_modules" in e for e in entries)
    assert not any(".git" in e for e in entries)


def test_read_file_pagination_and_rejections(tmp_path: Path) -> None:
    root = _build_sample_project(tmp_path)
    manager = ProjectManager(roots=(root,))

    result = manager.read_file("src/main.py", start_line=1, max_lines=2)
    assert result.total_lines == 4
    assert result.start_line == 1
    assert result.end_line == 2
    assert result.truncated is True
    assert "1: def greet" in result.content

    with pytest.raises(ProjectPolicyError):
        manager.read_file(".env")

    with pytest.raises(ProjectPolicyError):
        manager.read_file("src/binary.bin")

    with pytest.raises(ProjectError, match="past end"):
        manager.read_file("src/main.py", start_line=99)


def test_search_code_and_summary(tmp_path: Path) -> None:
    root = _build_sample_project(tmp_path)
    manager = ProjectManager(roots=(root,))

    matches, scanned, truncated = manager.search_code("greet")
    assert truncated is False
    assert scanned >= 2
    assert len(matches) == 2
    assert all(m.path == "src/main.py" for m in matches)

    # Secrets inside .env must never show up in search results
    secret_matches, _, _ = manager.search_code("do_not_expose")
    assert secret_matches == []

    summary = manager.summarize_project()
    assert summary.project == "sample_app"
    assert "README.md" in summary.manifests
    assert "pyproject.toml" in summary.manifests
    assert "src/" in summary.top_level_entries


def test_large_project_caps_are_respected(tmp_path: Path) -> None:
    root = tmp_path / "big"
    root.mkdir()
    for i in range(25):
        (root / f"mod_{i}.py").write_text(
            f"# module {i}\nVALUE = {i}\n", encoding="utf-8"
        )

    limits = ProjectLimits(
        max_files_listed=5,
        max_search_matches=3,
        max_search_files_scanned=10,
        max_summary_files=8,
    )
    manager = ProjectManager(roots=(root,), limits=limits)

    entries, truncated = manager.list_files()
    assert len(entries) == 5
    assert truncated is True

    matches, _, s_truncated = manager.search_code("VALUE")
    assert len(matches) == 3
    assert s_truncated is True

    summary = manager.summarize_project()
    assert summary.total_files_scanned == 8
    assert summary.truncated is True


def test_empty_and_multiple_authorized_roots(tmp_path: Path) -> None:
    empty_mgr = ProjectManager(roots=())
    with pytest.raises(ProjectError, match="No project folders"):
        empty_mgr.list_files()

    root_a = tmp_path / "alpha"
    root_b = tmp_path / "beta"
    root_a.mkdir()
    root_b.mkdir()
    (root_a / "a.py").write_text("x = 1\n", encoding="utf-8")
    (root_b / "b.py").write_text("y = 2\n", encoding="utf-8")

    multi = ProjectManager(roots=(root_a, root_b))
    with pytest.raises(ProjectError, match="Multiple projects"):
        multi.list_files()

    entries_a, _ = multi.list_files("alpha")
    assert entries_a == ["a.py"]



def test_read_file_rejects_symlinked_parent_and_file(tmp_path: Path) -> None:
    root = _build_sample_project(tmp_path)
    outside_dir = tmp_path / "outside_dir"
    outside_dir.mkdir()
    (outside_dir / "secret.py").write_text("SECRET = True\n", encoding="utf-8")
    outside_file = tmp_path / "outside.py"
    outside_file.write_text("OUTSIDE = True\n", encoding="utf-8")

    (root / "linked_dir").symlink_to(outside_dir, target_is_directory=True)
    (root / "linked_file.py").symlink_to(outside_file)

    manager = ProjectManager(roots=(root,))
    with pytest.raises(ProjectPolicyError):
        manager.read_file("linked_dir/secret.py")
    with pytest.raises(ProjectPolicyError):
        manager.read_file("linked_file.py")
