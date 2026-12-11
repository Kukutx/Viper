import hashlib
from typing import Any

import pytest
from mcp import Client

from mcp_server_python_template.server import SERVER_NAME, create_server, digest

pytestmark = pytest.mark.anyio


@pytest.fixture
def anyio_backend() -> str:
    return "asyncio"


async def test_the_tool_is_listed_with_both_schemas() -> None:
    async with Client(create_server()) as client:
        tools = (await client.list_tools()).tools
    tool = next(item for item in tools if item.name == "hash_text")
    assert tool.input_schema["required"] == ["text"]
    assert tool.output_schema is not None
    assert tool.annotations is not None
    assert tool.annotations.read_only_hint is True


async def test_hash_text_returns_structured_content() -> None:
    async with Client(create_server()) as client:
        result = await client.call_tool("hash_text", {"text": "abc", "algorithm": "sha3_256"})
    assert result.is_error is False
    expected: dict[str, Any] = {"algorithm": "sha3_256", "hex": hashlib.sha3_256(b"abc").hexdigest(), "bytes": 3}
    assert result.structured_content == expected


@pytest.mark.parametrize("arguments", [{"text": 42}, {"text": "a", "algorithm": "md5"}, {}])
async def test_invalid_arguments_are_a_tool_error(arguments: dict[str, Any]) -> None:
    async with Client(create_server()) as client:
        result = await client.call_tool("hash_text", arguments)
    assert result.is_error is True


def test_digest_counts_utf8_bytes() -> None:
    result = digest("你好", "sha256")
    assert result.bytes == 6
    assert result.hex == hashlib.sha256("你好".encode()).hexdigest()


def test_the_server_is_named_after_the_package() -> None:
    assert create_server().name == SERVER_NAME
