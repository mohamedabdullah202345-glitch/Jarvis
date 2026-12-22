"""Read-only access boundary, exclusion, and file-type policy for projects."""

from __future__ import annotations

import fnmatch
from pathlib import Path

EXCLUDED_DIRS: frozenset[str] = frozenset(
    {
        ".git",
        ".hg",
        ".svn",
        "node_modules",
        ".venv",
        "venv",
        "env",
        "__pycache__",
        ".pytest_cache",
        ".ruff_cache",
        ".mypy_cache",
        ".tox",
        ".nox",
        ".next",
        ".nuxt",
        ".svelte-kit",
        "dist",
        "build",
        "out",
        "target",
        "coverage",
        ".cache",
        ".parcel-cache",
        ".turbo",
    }
)

EXCLUDED_FILE_PATTERNS: tuple[str, ...] = (
    ".env",
    ".env.*",
    "*.pem",
    "*.key",
    "*.p12",
    "*.pfx",
    "*.jks",
    "*.keystore",
    "*.crt",
    "id_rsa",
    "id_rsa.*",
    "id_ed25519",
    "id_ed25519.*",
    "credentials.json",
    "credentials.*.json",
    "service-account*.json",
    "secrets.*",
    "*.sqlite",
    "*.sqlite3",
    "*.db",
    "*.db-wal",
    "*.db-shm",
)

SUPPORTED_EXTENSIONS: frozenset[str] = frozenset(
    {
        ".py",
        ".pyi",
        ".ts",
        ".tsx",
        ".js",
        ".jsx",
        ".mjs",
        ".cjs",
        ".json",
        ".toml",
        ".yaml",
        ".yml",
        ".md",
        ".mdx",
        ".txt",
        ".rst",
        ".css",
        ".scss",
        ".sass",
        ".less",
        ".html",
        ".htm",
        ".svg",
        ".xml",
        ".sql",
        ".sh",
        ".bash",
        ".zsh",
        ".go",
        ".rs",
        ".java",
        ".kt",
        ".kts",
        ".c",
        ".h",
        ".cpp",
        ".hpp",
        ".cs",
        ".rb",
        ".php",
        ".swift",
        ".ini",
        ".cfg",
        ".conf",
        ".csv",
        ".gitignore",
        ".dockerignore",
        ".editorconfig",
    }
)

SUPPORTED_FILENAMES: frozenset[str] = frozenset(
    {
        "Dockerfile",
        "Makefile",
        "LICENSE",
        "README",
        "Procfile",
        "Containerfile",
        ".gitignore",
        ".dockerignore",
        ".editorconfig",
        ".prettierrc",
        ".eslintrc",
        ".env.example",
        ".env.sample",
        ".env.template",
    }
)

KEY_MANIFEST_FILES: frozenset[str] = frozenset(
    {
        "pyproject.toml",
        "package.json",
        "Cargo.toml",
        "go.mod",
        "pom.xml",
        "build.gradle",
        "build.gradle.kts",
        "Gemfile",
        "composer.json",
        "Dockerfile",
        "docker-compose.yml",
        "docker-compose.yaml",
        "README.md",
        "AGENTS.md",
        "scenarios.yaml",
    }
)


class ProjectPolicyError(PermissionError):
    """Raised when a requested project path violates read-only policy."""


def is_excluded_dir(
    name: str, extra_excluded_dirs: frozenset[str] = frozenset()
) -> bool:
    return name in EXCLUDED_DIRS or name in extra_excluded_dirs


def is_excluded_file(name: str) -> bool:
    lower = name.lower()
    if lower in {".env.example", ".env.sample", ".env.template"}:
        return False
    return any(
        fnmatch.fnmatch(lower, pattern.lower()) for pattern in EXCLUDED_FILE_PATTERNS
    )


def is_supported_text_file(path: Path) -> bool:
    name = path.name
    if is_excluded_file(name):
        return False
    if name in SUPPORTED_FILENAMES:
        return True
    return path.suffix.lower() in SUPPORTED_EXTENSIONS


def resolve_within_root(root: Path, relative_path: str) -> Path:
    """Resolve ``relative_path`` strictly inside ``root`` (blocks ``..`` and symlinks)."""
    canonical_root = root.resolve()
    raw = (relative_path or "").strip()
    if not raw or raw in {".", "./"}:
        return canonical_root

    candidate_input = Path(raw)
    if candidate_input.is_absolute():
        raise ProjectPolicyError(
            "Absolute paths are not allowed; use a path relative to the project."
        )

    resolved = (canonical_root / candidate_input).resolve()
    if not resolved.is_relative_to(canonical_root):
        raise ProjectPolicyError(
            "Access outside the authorized project folder is denied."
        )

    rel_parts = resolved.relative_to(canonical_root).parts
    for part in rel_parts[:-1]:
        if is_excluded_dir(part):
            raise ProjectPolicyError(
                f'Directory "{part}" is excluded from project access.'
            )
    if rel_parts:
        last = rel_parts[-1]
        if resolved.is_dir() and is_excluded_dir(last):
            raise ProjectPolicyError(
                f'Directory "{last}" is excluded from project access.'
            )
        if resolved.is_file() and is_excluded_file(last):
            raise ProjectPolicyError(
                f'File "{last}" is excluded because it may contain secrets.'
            )

    return resolved


__all__ = [
    "EXCLUDED_DIRS",
    "EXCLUDED_FILE_PATTERNS",
    "KEY_MANIFEST_FILES",
    "SUPPORTED_EXTENSIONS",
    "SUPPORTED_FILENAMES",
    "ProjectPolicyError",
    "is_excluded_dir",
    "is_excluded_file",
    "is_supported_text_file",
    "resolve_within_root",
]
