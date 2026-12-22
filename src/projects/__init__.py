"""Read-only project understanding subsystem for Jarvis (Milestone 4)."""

from .policy import (
    EXCLUDED_DIRS,
    EXCLUDED_FILE_PATTERNS,
    SUPPORTED_EXTENSIONS,
    ProjectPolicyError,
    is_excluded_dir,
    is_excluded_file,
    is_supported_text_file,
    resolve_within_root,
)
from .reader import (
    AuthorizedProject,
    FileReadResult,
    ProjectError,
    ProjectLimits,
    ProjectManager,
    ProjectSummary,
    SearchMatch,
)
from .tools import PROJECT_TOOLS

__all__ = [
    "EXCLUDED_DIRS",
    "EXCLUDED_FILE_PATTERNS",
    "PROJECT_TOOLS",
    "SUPPORTED_EXTENSIONS",
    "AuthorizedProject",
    "FileReadResult",
    "ProjectError",
    "ProjectLimits",
    "ProjectManager",
    "ProjectPolicyError",
    "ProjectSummary",
    "SearchMatch",
    "is_excluded_dir",
    "is_excluded_file",
    "is_supported_text_file",
    "resolve_within_root",
]
