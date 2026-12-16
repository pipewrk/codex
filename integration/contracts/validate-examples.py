#!/usr/bin/env python3
"""Validate illustrative documents against the checked-in native schemas.

Run with Python 3.11+ and PyYAML/jsonschema. No services are contacted.
This checks document shape, not admission, runtime loading or tool availability.
"""
import json
import tomllib
from pathlib import Path

import jsonschema
import yaml

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
SCHEMAS = ROOT / "codex-rs/app-server-protocol/schema/json/v2"
CONFIG_SCHEMA = json.loads((ROOT / "codex-rs/core/config.schema.json").read_text())

def validate(data, schema):
    jsonschema.Draft7Validator(schema).validate(data)

runtime = tomllib.loads((HERE / "runtime.example.toml").read_text())
validate(runtime, CONFIG_SCHEMA)
role = tomllib.loads((HERE / runtime["agents"]["reviewer"]["config_file"]).read_text())
assert role.pop("name") == "reviewer"
assert role.pop("description") == runtime["agents"]["reviewer"]["description"]
validate(role, CONFIG_SCHEMA)

methods = {
    "mcpServerStatus/list": "ListMcpServerStatusParams",
    "mcpServer/tool/call": "McpServerToolCallParams",
}
calls = yaml.safe_load((HERE / "tool-calls.example.yaml").read_text())
for call in calls:
    assert set(call) == {"jsonrpc", "id", "method", "params"}
    assert call["jsonrpc"] == "2.0"
    schema = json.loads((SCHEMAS / (methods[call["method"]] + ".json")).read_text())
    assert set(call["params"]) <= set(schema["properties"])
    validate(call["params"], schema)
print("PASS native runtime TOML, role config and both YAML RPC parameter examples")
