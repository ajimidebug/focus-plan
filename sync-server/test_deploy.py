"""Deployment flow tests with fake Docker/curl; no live certificate or cloud writes."""
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parent


class DeployTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        for file in ("deploy-ip.sh", "compose.https.yaml"):
            shutil.copyfile(ROOT / file, self.root / file)
        shutil.copytree(ROOT / "proxy", self.root / "proxy")
        bin_dir = self.root / "bin"
        bin_dir.mkdir()
        (bin_dir / "docker").write_text(r'''#!/bin/bash
printf '%s\n' "$*" >> "$MOCK_LOG"
case "$*" in
  *"image inspect"*) [[ "${FAIL_IMAGE:-}" != 1 ]]; exit $? ;;
  *"test -s"*) test -f "$MOCK_CERT"; exit $? ;;
  *"certonly"*"--staging"*) [[ "${FAIL_STAGE:-}" != 1 ]]; exit $? ;;
  *"certonly"*) touch "$MOCK_CERT" ;;
  *"certbot renew"*) [[ "${FAIL_RENEW:-}" != 1 ]]; exit $? ;;
  *"nginx -t"*) [[ "${FAIL_CONFIG:-}" != 1 ]]; exit $? ;;
esac
exit 0
''')
        (bin_dir / "curl").write_text('#!/bin/bash\nprintf \'{"ok":true}\\n\'\n')
        for file in bin_dir.iterdir():
            file.chmod(0o755)
        self.log = self.root / "docker.log"
        self.env = dict(os.environ, PATH=str(bin_dir) + ":" + os.environ["PATH"],
                        MOCK_LOG=str(self.log), MOCK_CERT=str(self.root / "mock-cert"))

    def run_deploy(self, *args, **flags):
        return subprocess.run(["bash", "deploy-ip.sh", *args], cwd=self.root,
                              env=dict(self.env, **flags), capture_output=True, text=True)

    def test_install_and_retry(self):
        result = self.run_deploy("install", "8.8.4.4")
        self.assertEqual(result.returncode, 0, result.stderr)
        token_file = self.root / ".env"
        token = token_file.read_text()
        self.assertEqual(token_file.stat().st_mode & 0o777, 0o600)
        self.assertNotIn(token.splitlines()[0], result.stdout + result.stderr)
        self.assertIn("8.8.4.4", (self.root / "proxy-runtime/tls.conf").read_text())
        calls = self.log.read_text()
        self.assertLess(calls.index("--staging"), calls.index("--keep-until-expiring"))
        self.assertLess(calls.index("nginx -t"), calls.index("nginx -s reload"))
        result = self.run_deploy("install", "8.8.4.4")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(token, token_file.read_text())
        self.assertEqual(self.log.read_text().count("--staging"), 1)

    def test_offline_install_and_renew_never_pull_or_build(self):
        result = self.run_deploy("install", "8.8.4.4", FOCUS_SYNC_OFFLINE="1")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertTrue((self.root / "proxy-runtime/offline-images").exists())
        calls = self.log.read_text()
        self.assertIn("up -d --no-build --pull never sync proxy", calls)
        self.assertNotIn("up -d --build", calls)
        self.assertIn("--pull never certbot certonly", calls)
        self.log.write_text("")
        result = self.run_deploy("renew")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("--pull never certbot renew", self.log.read_text())

    def test_offline_missing_image_stops_before_start(self):
        result = self.run_deploy("install", "8.8.4.4", FOCUS_SYNC_OFFLINE="1", FAIL_IMAGE="1")
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn("up -d", self.log.read_text())
        self.assertFalse((self.root / "proxy-runtime/offline-images").exists())

    def test_staging_failure_stops_before_production(self):
        result = self.run_deploy("install", "8.8.4.4", FAIL_STAGE="1")
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn("--keep-until-expiring", self.log.read_text())
        self.assertFalse((self.root / "proxy-runtime/tls.conf").exists())

    def test_proxy_config_failure_does_not_activate_tls(self):
        result = self.run_deploy("install", "8.8.4.4", FAIL_CONFIG="1")
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn("nginx -s reload", self.log.read_text())
        self.assertFalse((self.root / "proxy-runtime/tls.conf").exists())

    def test_renewal_failure_is_reported_without_reload(self):
        self.assertEqual(self.run_deploy("install", "8.8.4.4").returncode, 0)
        self.log.write_text("")
        result = self.run_deploy("renew", FAIL_RENEW="1")
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn("nginx -s reload", self.log.read_text())

    def test_existing_deployment_rejects_ip_change(self):
        self.assertEqual(self.run_deploy("install", "8.8.4.4").returncode, 0)
        self.log.write_text("")
        self.assertNotEqual(self.run_deploy("install", "1.1.1.1").returncode, 0)
        self.assertEqual(self.log.read_text(), "")


if __name__ == "__main__":
    unittest.main()
