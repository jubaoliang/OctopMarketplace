"""Frontend-only Runtime Health app.

The plugin deliberately registers no tools and writes no files. Its Apps page
reads Octop's existing trajectory and usage-window APIs through the host proxy,
so authentication, per-user scope and shared-expert visibility stay with Octop.
"""

from __future__ import annotations

from typing import Any


def setup(ctx: Any) -> None:
    """Required plugin entry point; this plugin has no backend tools."""
    _ = ctx
