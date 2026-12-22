"""Read-only project discovery, file reading, search, and architecture summaries."""

from __future__ import annotations

import errno
import os
import stat
from collections import Counter
from dataclasses import dataclass
from pathlib import Path

from .policy import (
    KEY_MANIFEST_FILES,
    ProjectPolicyError,
    is_excluded_dir,
    is_excluded_file,
    is_supported_text_file,
    resolve_within_root,
)


class ProjectError(Exception):
    """Raised when a project lookup or read fails."""


@dataclass(frozen=True)
class AuthorizedProject:
    """A single user-authorized read-only project root."""

    name: str
    root: Path


@dataclass(frozen=True)
class ProjectLimits:
    """Safety caps to keep large projects fast and bounded."""

    max_files_listed: int = 120
    max_file_bytes: int = 512_000
    max_read_lines: int = 150
    max_search_matches: int = 30
    max_search_files_scanned: int = 500
    max_summary_files: int = 2000


@dataclass(frozen=True)
class FileReadResult:
    """Chunk of lines read from a supported text file."""

    project: str
    path: str
    start_line: int
    end_line: int
    total_lines: int
    truncated: bool
    content: str


@dataclass(frozen=True)
class SearchMatch:
    project: str
    path: str
    line_number: int
    line: str


@dataclass(frozen=True)
class ProjectSummary:
    project: str
    root_name: str
    total_files_scanned: int
    truncated: bool
    top_level_entries: tuple[str, ...]
    extension_counts: tuple[tuple[str, int], ...]
    manifests: tuple[str, ...]


def _is_binary_bytes(sample: bytes) -> bool:
    return b"\x00" in sample


def _read_authorized_file(root: Path, relative_path: Path, max_bytes: int) -> bytes:
    """Open a project file without following symlinks in any path component.

    Uses descriptor-relative traversal on POSIX so a path cannot be swapped
    to a symlink between validation and opening (TOCTOU).
    """
    if os.name != "posix" or not hasattr(os, "O_NOFOLLOW"):
        candidate = root
        for part in relative_path.parts:
            candidate = candidate / part
            if candidate.is_symlink():
                raise ProjectPolicyError(
                    "Symbolic links are not allowed in project reads."
                )
        candidate = candidate.resolve(strict=True)
        if not candidate.is_relative_to(root.resolve()):
            raise ProjectPolicyError(
                "Access outside the authorized project folder is denied."
            )
        with candidate.open("rb") as handle:
            data = handle.read(max_bytes + 1)
        if len(data) > max_bytes:
            raise ProjectError("File exceeds the configured read limit.")
        return data

    directory_flags = os.O_RDONLY | getattr(os, "O_DIRECTORY", 0) | os.O_NOFOLLOW
    file_flags = os.O_RDONLY | os.O_NOFOLLOW
    current_fd = os.open(root, directory_flags)
    try:
        parts = relative_path.parts
        if not parts:
            raise ProjectPolicyError("A file path is required.")
        for part in parts[:-1]:
            next_fd = os.open(part, directory_flags, dir_fd=current_fd)
            os.close(current_fd)
            current_fd = next_fd
        file_fd = os.open(parts[-1], file_flags, dir_fd=current_fd)
        try:
            info = os.fstat(file_fd)
            if not stat.S_ISREG(info.st_mode):
                raise ProjectPolicyError("Only regular project files can be read.")
            if info.st_size > max_bytes:
                raise ProjectError("File exceeds the configured read limit.")
            chunks: list[bytes] = []
            remaining = max_bytes + 1
            while remaining:
                chunk = os.read(file_fd, min(65536, remaining))
                if not chunk:
                    break
                chunks.append(chunk)
                remaining -= len(chunk)
            data = b"".join(chunks)
            if len(data) > max_bytes:
                raise ProjectError("File exceeds the configured read limit.")
            return data
        finally:
            os.close(file_fd)
    except OSError as exc:
        if exc.errno in {errno.ELOOP, errno.ENOTDIR}:
            raise ProjectPolicyError(
                "Symbolic links are not allowed in project reads."
            ) from exc
        raise
    finally:
        os.close(current_fd)


def _normalize_roots(
    roots: tuple[str | Path, ...] | list[str | Path],
) -> dict[str, AuthorizedProject]:
    projects: dict[str, AuthorizedProject] = {}
    for raw in roots:
        path = Path(raw).expanduser().resolve()
        if not path.exists() or not path.is_dir():
            continue
        base_name = path.name.lower() or "project"
        name = base_name
        suffix = 2
        while name in projects:
            if projects[name].root == path:
                break
            name = f"{base_name}-{suffix}"
            suffix += 1
        else:
            projects[name] = AuthorizedProject(name=name, root=path)
    return projects


class ProjectManager:
    """Read-only inspector over user-authorized project folders.

    Never writes, deletes, renames, or executes project files.
    """

    def __init__(
        self,
        roots: tuple[str | Path, ...] | list[str | Path] = (),
        *,
        limits: ProjectLimits | None = None,
    ) -> None:
        self._projects: dict[str, AuthorizedProject] = _normalize_roots(roots)
        self.limits = limits or ProjectLimits()

    def list_projects(self) -> list[AuthorizedProject]:
        return list(self._projects.values())

    def _get_project(self, project: str | None) -> AuthorizedProject:
        if not self._projects:
            raise ProjectError(
                "No project folders are currently authorized. "
                "Set JARVIS_PROJECT_ROOTS to enable read-only project access."
            )
        if project is None or not project.strip():
            if len(self._projects) == 1:
                return next(iter(self._projects.values()))
            names = ", ".join(sorted(self._projects))
            raise ProjectError(
                f"Multiple projects are authorized. Specify one of: {names}."
            )

        key = project.strip().lower()
        if key in self._projects:
            return self._projects[key]
        names = ", ".join(sorted(self._projects))
        raise ProjectError(
            f'Unknown project "{project}". Authorized projects: {names}.'
        )

    def list_files(
        self,
        project: str | None = None,
        *,
        subpath: str = "",
        max_depth: int = 3,
        max_entries: int | None = None,
    ) -> tuple[list[str], bool]:
        """List files and directories under ``subpath`` with pruning and caps."""
        proj = self._get_project(project)
        target = resolve_within_root(proj.root, subpath)
        if not target.exists():
            raise ProjectError(f'Path "{subpath}" does not exist in {proj.name}.')
        if not target.is_dir():
            raise ProjectError(f'Path "{subpath}" is not a directory.')

        limit = min(
            max_entries or self.limits.max_files_listed, self.limits.max_files_listed
        )
        bounded_depth = max(1, min(max_depth, 8))
        entries: list[str] = []
        truncated = False
        base_depth = len(target.relative_to(proj.root).parts)

        for current_root, dirnames, filenames in os.walk(target, followlinks=False):
            current_path = Path(current_root)
            rel_dir = current_path.relative_to(proj.root)
            depth = len(rel_dir.parts) - base_depth

            dirnames[:] = sorted(d for d in dirnames if not is_excluded_dir(d))
            if depth >= bounded_depth:
                dirnames[:] = []

            for d in dirnames:
                rel = (rel_dir / d).as_posix() + "/"
                entries.append(rel)
                if len(entries) >= limit:
                    truncated = True
                    return entries, truncated

            for fname in sorted(filenames):
                if is_excluded_file(fname):
                    continue
                file_path = current_path / fname
                rel = (rel_dir / fname).as_posix()
                marker = "" if is_supported_text_file(file_path) else " (unsupported)"
                entries.append(f"{rel}{marker}")
                if len(entries) >= limit:
                    truncated = True
                    return entries, truncated

        return entries, truncated

    def read_file(
        self,
        path: str,
        *,
        project: str | None = None,
        start_line: int = 1,
        max_lines: int | None = None,
    ) -> FileReadResult:
        """Read a slice of lines from an authorized, supported text file."""
        proj = self._get_project(project)
        resolved = resolve_within_root(proj.root, path)
        if not resolved.exists() or not resolved.is_file():
            raise ProjectError(f'File "{path}" was not found in {proj.name}.')
        if not is_supported_text_file(resolved):
            raise ProjectPolicyError(
                f'File "{path}" is not a supported readable text/source file.'
            )

        relative = resolved.relative_to(proj.root)
        try:
            raw = _read_authorized_file(
                proj.root,
                relative,
                self.limits.max_file_bytes,
            )
        except ProjectPolicyError:
            raise
        except OSError as exc:
            raise ProjectError(f'Could not read "{path}": {exc}') from exc

        if _is_binary_bytes(raw[:4096]):
            raise ProjectPolicyError(
                f'File "{path}" appears to be binary and cannot be read as text.'
            )

        text = raw.decode("utf-8", errors="replace")
        lines = text.splitlines()
        total_lines = len(lines)
        start = max(1, start_line)
        count = max(
            1, min(max_lines or self.limits.max_read_lines, self.limits.max_read_lines)
        )
        end = min(total_lines, start + count - 1)

        if start > total_lines and total_lines > 0:
            raise ProjectError(
                f"Start line {start} is past end of file ({total_lines} lines)."
            )

        numbered = [
            f"{idx}: {line}"
            for idx, line in enumerate(lines[start - 1 : end], start=start)
        ]
        rel = resolved.relative_to(proj.root).as_posix()
        return FileReadResult(
            project=proj.name,
            path=rel,
            start_line=start if total_lines else 0,
            end_line=end,
            total_lines=total_lines,
            truncated=end < total_lines,
            content="\n".join(numbered),
        )

    def search_code(
        self,
        query: str,
        *,
        project: str | None = None,
        subpath: str = "",
        max_matches: int | None = None,
    ) -> tuple[list[SearchMatch], int, bool]:
        """Bounded case-insensitive substring search across supported text files."""
        cleaned = (query or "").strip()
        if not cleaned:
            raise ProjectError("No search query was provided.")
        needle = cleaned.lower()

        proj = self._get_project(project)
        target = resolve_within_root(proj.root, subpath)
        if not target.exists() or not target.is_dir():
            raise ProjectError(f'Directory "{subpath}" does not exist in {proj.name}.')

        match_cap = min(
            max_matches or self.limits.max_search_matches,
            self.limits.max_search_matches,
        )
        matches: list[SearchMatch] = []
        scanned = 0
        truncated = False

        for current_root, dirnames, filenames in os.walk(target, followlinks=False):
            dirnames[:] = sorted(d for d in dirnames if not is_excluded_dir(d))
            current_path = Path(current_root)

            for fname in sorted(filenames):
                if scanned >= self.limits.max_search_files_scanned:
                    truncated = True
                    return matches, scanned, truncated
                file_path = current_path / fname
                if not is_supported_text_file(file_path):
                    continue
                try:
                    relative = file_path.relative_to(proj.root)
                    raw = _read_authorized_file(
                        proj.root,
                        relative,
                        self.limits.max_file_bytes,
                    )
                except (OSError, ProjectError, ProjectPolicyError):
                    continue

                if _is_binary_bytes(raw[:4096]):
                    continue

                scanned += 1
                rel = file_path.relative_to(proj.root).as_posix()
                for idx, line in enumerate(
                    raw.decode("utf-8", errors="replace").splitlines(), start=1
                ):
                    if needle in line.lower():
                        snippet = line.strip()
                        if len(snippet) > 160:
                            snippet = snippet[:157] + "..."
                        matches.append(
                            SearchMatch(
                                project=proj.name,
                                path=rel,
                                line_number=idx,
                                line=snippet,
                            )
                        )
                        if len(matches) >= match_cap:
                            truncated = True
                            return matches, scanned, truncated

        return matches, scanned, truncated

    def summarize_project(self, project: str | None = None) -> ProjectSummary:
        """Build a bounded architectural overview of an authorized project."""
        proj = self._get_project(project)
        top_level: list[str] = []
        try:
            for item in sorted(
                proj.root.iterdir(), key=lambda p: (not p.is_dir(), p.name.lower())
            ):
                if item.is_dir() and is_excluded_dir(item.name):
                    continue
                if item.is_file() and is_excluded_file(item.name):
                    continue
                top_level.append(f"{item.name}/" if item.is_dir() else item.name)
        except OSError as exc:
            raise ProjectError(f"Could not inspect project root: {exc}") from exc

        ext_counts: Counter[str] = Counter()
        manifests: list[str] = []
        total_files = 0
        truncated = False

        for current_root, dirnames, filenames in os.walk(proj.root, followlinks=False):
            dirnames[:] = sorted(d for d in dirnames if not is_excluded_dir(d))
            current_path = Path(current_root)
            rel_dir = current_path.relative_to(proj.root)

            for fname in sorted(filenames):
                if is_excluded_file(fname):
                    continue
                total_files += 1
                ext = Path(fname).suffix.lower() or fname
                ext_counts[ext] += 1
                if fname in KEY_MANIFEST_FILES and len(rel_dir.parts) <= 1:
                    manifests.append((rel_dir / fname).as_posix())
                if total_files >= self.limits.max_summary_files:
                    truncated = True
                    break
            if truncated:
                break

        return ProjectSummary(
            project=proj.name,
            root_name=proj.root.name,
            total_files_scanned=total_files,
            truncated=truncated,
            top_level_entries=tuple(top_level[:40]),
            extension_counts=tuple(ext_counts.most_common(12)),
            manifests=tuple(sorted(manifests)),
        )


__all__ = [
    "AuthorizedProject",
    "FileReadResult",
    "ProjectError",
    "ProjectLimits",
    "ProjectManager",
    "ProjectSummary",
    "SearchMatch",
]
