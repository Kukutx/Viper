"""The plugin manifest, the MCP configuration and pyproject.toml describe the same server."""

import json
import tomllib
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent


def read_json(name: str) -> Any:
    return json.loads((ROOT / name).read_text(encoding="utf-8"))


def test_the_claude_code_plugin_matches_pyproject() -> None:
    project = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))["project"]
    plugin = read_json(".claude-plugin/plugin.json")
    assert plugin["name"] == project["name"]
    assert plugin["version"] == project["version"]
    assert plugin["description"] == project["description"]
    assert plugin["license"] == project["license"]


def test_mcp_json_starts_the_packaged_command() -> None:
    project = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))["project"]
    servers = read_json(".mcp.json")["mcpServers"]
    assert list(servers) == [project["name"]]
    assert servers[project["name"]]["args"][-1] == project["name"]
