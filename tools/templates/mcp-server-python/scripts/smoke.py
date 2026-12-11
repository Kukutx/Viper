"""Start the server the way a host does, over stdio, and call its tool once."""

import anyio
from mcp import Client, StdioServerParameters

from mcp_server_python_template.server import SERVER_NAME


async def main() -> None:
    server = StdioServerParameters(command="uv", args=["run", "--quiet", SERVER_NAME])
    async with Client(server) as client:
        tools = (await client.list_tools()).tools
        assert any(tool.name == "hash_text" for tool in tools), "hash_text is listed"
        result = await client.call_tool("hash_text", {"text": "Hello, 世界"})
        assert result.is_error is False, result
        assert result.structured_content is not None
        assert result.structured_content["bytes"] == 13
        print(f"smoke test passed: {len(tools)} tool(s), {result.structured_content}")


if __name__ == "__main__":
    anyio.run(main)
