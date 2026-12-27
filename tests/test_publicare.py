"""Pașii din publica-site.yml care se pot încerca fără GitHub."""
import os
import re
import subprocess
import tempfile
import textwrap
import unittest
from pathlib import Path

WORKFLOW = Path(__file__).resolve().parent.parent / ".github/workflows/publica-site.yml"


class KeepVoices(unittest.TestCase):
    """Un clip care nu s-a putut face nu are voie să le piardă pe cele deja făcute (și plătite)."""

    def step(self):
        steps = re.split(r"\n(?=      - )", WORKFLOW.read_text(encoding="utf-8"))
        at = [i for i, step in enumerate(steps) if "păstrează vocile" in step.split("\n")[0]]
        self.assertEqual(len(at), 1)
        self.assertIn("if: failure()", steps[at[0]])
        for needed in ("voci", "voci_verificate"):
            before = [i for i, step in enumerate(steps) if f"\n        id: {needed}\n" in step]
            self.assertTrue(before and before[0] < at[0], needed)
        return textwrap.dedent(steps[at[0]].split("run: |\n")[1])

    def test_only_the_voices_reach_the_repository(self):
        script = self.step()
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / "bin").mkdir()
            (root / "bin/gh").write_text("#!/bin/sh\nexit 0\n")
            (root / "bin/gh").chmod(0o755)
            env = {**os.environ, "PATH": f"{root / 'bin'}:{os.environ['PATH']}", "HOME": folder, "GIT_CONFIG_NOSYSTEM": "1",
                   "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t", "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@t"}

            def git(*args, at):
                return subprocess.run(["git", *args], cwd=at, env=env, check=True, capture_output=True, text=True).stdout

            def write(at, path, text):
                (at / path).parent.mkdir(parents=True, exist_ok=True)
                (at / path).write_text(text)

            git("init", "-q", "--bare", "-b", "master", "origin.git", at=root)
            git("clone", "-q", "origin.git", "job", at=root)
            job = root / "job"
            for path in ("public/assets/audio/a.mp3", "public/stories/x/story.json", "public/stories/x/audio/1.mp3", "rapoarte/buget-voce.json", "rapoarte/x.md"):
                write(job, path, "vechi")
            git("add", "-A", at=job)
            git("commit", "-qm", "start", at=job)
            git("push", "-q", "origin", "HEAD:master", at=job)
            git("clone", "-q", "origin.git", "other", at=root)
            write(root / "other", "public/altceva.txt", "între timp")
            git("add", "-A", at=root / "other")
            git("commit", "-qm", "altcineva", at=root / "other")
            git("push", "-q", "origin", "HEAD:master", at=root / "other")

            for path in ("public/assets/audio/b.mp3", "public/stories/x/story.json", "public/stories/x/audio/1.mp3", "rapoarte/buget-voce.json", "rapoarte/x.md"):
                write(job, path, "nou")
            for _ in range(2):  # a doua oară nu mai e nimic de păstrat și nu e o eroare
                done = subprocess.run(["bash", "-e", "-o", "pipefail", "-c", script], cwd=job, env=env, capture_output=True, text=True)
                self.assertEqual(done.returncode, 0, done.stderr)
                self.assertNotIn("::warning::", done.stdout)

            show = lambda path: git("show", f"master:{path}", at=root / "origin.git")
            for path in ("public/assets/audio/b.mp3", "public/stories/x/audio/1.mp3", "rapoarte/buget-voce.json"):
                self.assertEqual(show(path), "nou", path)
            for path in ("public/stories/x/story.json", "rapoarte/x.md"):
                self.assertEqual(show(path), "vechi", path)
            self.assertEqual(show("public/altceva.txt"), "între timp")


if __name__ == "__main__":
    unittest.main()
