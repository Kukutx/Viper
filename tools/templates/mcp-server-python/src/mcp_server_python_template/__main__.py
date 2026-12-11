"""Serve MCP over stdio: `python -m mcp_server_python_template`, or the `mcp-server-python-template` command.

Standard output carries the protocol; anything else written to it breaks the connection, so log to stderr.
"""

from mcp_server_python_template.server import create_server


def main() -> None:
    create_server().run("stdio")


if __name__ == "__main__":
    main()
