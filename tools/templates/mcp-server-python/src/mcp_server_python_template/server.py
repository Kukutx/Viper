"""The server with every tool, resource and prompt registered.

`__main__` serves it over stdio; the tests connect to it in process. Add a capability as a function here, or as a
module with a `register(server)` function that `create_server` calls.
"""

import hashlib
from importlib.metadata import version
from typing import Annotated, Literal

from mcp.server.mcpserver import MCPServer
from mcp.types import ToolAnnotations
from pydantic import BaseModel, Field

SERVER_NAME = "mcp-server-python-template"
SERVER_VERSION = version(SERVER_NAME)
MAX_TEXT_LENGTH = 1_000_000

Algorithm = Literal["sha256", "sha512", "sha3_256", "blake2b"]


class Digest(BaseModel):
    """The structured result of hash_text."""

    algorithm: Algorithm = Field(description="The algorithm that produced the digest.")
    hex: str = Field(description="The digest, in lower-case hexadecimal.")
    bytes: int = Field(description="Length of the UTF-8 encoded text, in bytes.")


def digest(text: str, algorithm: Algorithm = "sha256") -> Digest:
    """The example tool's logic, kept apart from MCP so that it can be tested and reused on its own."""
    data = text.encode("utf-8")
    return Digest(algorithm=algorithm, hex=hashlib.new(algorithm, data).hexdigest(), bytes=len(data))


def create_server() -> MCPServer:
    server = MCPServer(
        name=SERVER_NAME,
        version=SERVER_VERSION,
        instructions="Use hash_text to compute the SHA-2, SHA-3 or BLAKE2 digest of a text.",
    )

    @server.tool(
        title="Hash a text",
        annotations=ToolAnnotations(read_only_hint=True, idempotent_hint=True, open_world_hint=False),
    )
    def hash_text(
        text: Annotated[str, Field(max_length=MAX_TEXT_LENGTH, description="The text to hash, encoded as UTF-8.")],
        algorithm: Annotated[Algorithm, Field(description="The hash function to use.")] = "sha256",
    ) -> Digest:
        """Compute the digest of a text with SHA-256, SHA-512, SHA3-256 or BLAKE2b, for checksums and comparisons."""
        return digest(text, algorithm)

    return server
