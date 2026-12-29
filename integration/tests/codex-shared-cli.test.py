import importlib.util
import socket
import tempfile
import unittest
from pathlib import Path


SOURCE = Path(__file__).resolve().parents[1] / "codex-shared-cli.py"
SPEC = importlib.util.spec_from_file_location("codex_shared_cli", SOURCE)
LAUNCHER = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(LAUNCHER)


class SharedCliTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name) / "socket"
        listener = socket.socket(socket.AF_UNIX)
        self.addCleanup(listener.close)
        listener.bind(str(self.path))

    def test_existing_uuid_resume_uses_the_native_managed_endpoint(self):
        for command in ("exec", "e"):
            arguments = ["-c", "model_reasoning_effort=low", command, "--json", "resume", "uuid"]
            self.assertEqual(
                LAUNCHER.managed_arguments(arguments, socket=self.path),
                arguments[:3] + ["--remote", "unix://"] + arguments[3:],
            )

    def test_interactive_continuation_preserves_managed_attachment(self):
        arguments = ["resume", "uuid"]
        self.assertEqual(LAUNCHER.managed_arguments(arguments, socket=self.path), ["--remote", "unix://"] + arguments)

    def test_personal_home_does_not_fall_back_to_an_embedded_writer(self):
        for arguments in (["exec", "printf hello"], ["exec", "--", "resume"], ["review"], ["--no-daemon", "resume"]):
            with self.assertRaises(ValueError):
                LAUNCHER.managed_arguments(arguments, socket=self.path)
        with self.assertRaisesRegex(ValueError, "socket unavailable"):
            LAUNCHER.managed_arguments(["exec", "resume", "uuid"], socket=self.path.with_name("missing"))

    def test_explicit_remote_and_non_execution_options_are_preserved(self):
        for arguments in (["exec", "--remote", "unix://", "resume", "uuid"], ["exec", "--help"], ["app-server", "daemon", "version"]):
            self.assertEqual(LAUNCHER.managed_arguments(arguments, socket=self.path), arguments)
        arguments = ["exec", "--no-daemon", "fixture"]
        self.assertEqual(LAUNCHER.managed_arguments(arguments, socket=self.path, distinct_home=True), arguments)


if __name__ == "__main__":
    unittest.main()
