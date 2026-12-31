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


WORKFLOWS = sorted(WORKFLOW.parent.glob("*.yml"))


def step_script(name):
    """Comenzile unui pas din publica-site.yml, după începutul numelui lui."""
    steps = [step for step in re.split(r"\n(?=      - )", WORKFLOW.read_text(encoding="utf-8")) if step.lstrip().startswith(f"- name: {name}")]
    assert len(steps) == 1, name
    return textwrap.dedent(re.split(r"\n(?=  \S)", steps[0].split("run: |\n")[1])[0])


def run_blocks(text):
    """Comenzile (run:) ale unui workflow, pe rând."""
    lines = text.split("\n")
    for number, line in enumerate(lines):
        found = re.match(r"^(\s*)(- )?run: ?(.*)$", line)
        if not found:
            continue
        indent = len(found[1]) + len(found[2] or "")
        block = [found[3]]
        for following in lines[number + 1:]:
            if following.strip() and len(following) - len(following.lstrip()) <= indent:
                break
            block.append(following)
        yield "\n".join(block)


class WorkflowSafety(unittest.TestCase):
    def test_values_reach_commands_only_through_env(self):
        for path in WORKFLOWS:
            blocks = list(run_blocks(path.read_text(encoding="utf-8")))
            self.assertTrue(blocks, path.name)
            for block in blocks:
                self.assertNotIn("${{", block, f"{path.name}: valoarea se pune la „env:”, nu direct în comandă")

    def test_tokens_stay_only_where_they_are_needed(self):
        for path in WORKFLOWS:
            text = path.read_text(encoding="utf-8")
            top = re.search(r"^permissions:\n((?:  .*\n)+)", text, re.M)
            self.assertTrue(top and "contents: read" in top[1], path.name)
            self.assertNotIn("contents: write", top[1], path.name)
            for step in re.findall(r"uses: actions/checkout@.*\n(?:(?:        |          ).*\n)*", text):
                self.assertIn("persist-credentials: false", step, path.name)
            for line in text.split("\n"):
                if "github.token" in line:
                    self.assertRegex(line, r"^\s+GH_TOKEN: \$\{\{ github\.token \}\}$", path.name)
            jobs = re.split(r"\n(?=  [a-z]+:\n)", text.split("\njobs:\n")[1])
            for job in jobs:
                self.assertEqual("contents: write" in job, "git push" in job, f"{path.name}: {job.split(chr(10))[0]}")

    def test_personal_stories_are_checked_before_anything_is_logged(self):
        text = WORKFLOW.read_text(encoding="utf-8")
        job = text.split("\n  verifica:\n")[1].split("\n  browser:\n")[0]
        steps = re.split(r"\n(?=      - )", job)
        self.assertIn("if: github.event.repository.private != true", steps[2])
        self.assertIn("run: python3 scripts/stories.py personalizate", steps[2])


class OldVersions(unittest.TestCase):
    """Revenirea la o versiune veche nu readuce un panou de administrare vulnerabil și nici poveștile retrase."""

    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.repo = Path(self.folder.name)
        self.env = {**os.environ, "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t", "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@t"}
        self.git("init", "-q", "-b", "master")
        self.with_new_panel()

    def git(self, *args):
        return subprocess.run(["git", *args], cwd=self.repo, env=self.env, check=True, capture_output=True, text=True).stdout.strip()

    def commit(self, **stories):
        for name, text in stories.items():
            path = self.repo / "public/stories" / name / "story.json"
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text, encoding="utf-8")
        self.git("add", "-A")
        self.git("commit", "-q", "--allow-empty", "-m", "x")
        return self.git("rev-parse", "HEAD")

    def with_new_panel(self):
        (self.repo / "public/api").mkdir(parents=True, exist_ok=True)
        (self.repo / "public/api/paza.php").write_text("<?php\n", encoding="utf-8")

    def revert_to(self, version, minimum):
        self.git("checkout", "-q", "master")
        self.git("update-ref", "refs/remotes/origin/master", "master")
        return subprocess.run(["bash", "-e", "-o", "pipefail", "-c", step_script("Revenire")], cwd=self.repo, capture_output=True, text=True,
                              env={**self.env, "VERSIUNE": version, "VERSIUNE_MINIMA": minimum})

    def test_versions_before_the_threshold_are_refused(self):
        old = self.commit(a="{}")
        minimum = self.commit(b="{}")
        self.commit(c="{}")
        self.git("tag", "publicat-nou")
        last = self.commit(d="{}")
        self.git("checkout", "-q", "-b", "alta", old)
        side = self.commit(e="{}")
        refused = self.revert_to(old, minimum)
        self.assertEqual(refused.returncode, 1)
        self.assertIn("pragului de securitate", refused.stdout)
        self.assertEqual(self.git("rev-parse", "HEAD"), last, "nu s-a trecut pe versiunea veche")
        self.assertIn("nu este o versiune de pe master", self.revert_to(side, minimum).stdout)
        for version in (minimum, "publicat-nou"):
            done = self.revert_to(version, minimum)
            self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
            self.assertEqual(self.git("rev-parse", "HEAD"), self.git("rev-parse", f"{version}^{{commit}}"))

    def test_versions_with_the_old_panel_are_refused_whatever_the_threshold(self):
        (self.repo / "public/api/paza.php").unlink()
        old = self.commit(a="{}")
        self.with_new_panel()
        new = self.commit(b="{}")
        refused = self.revert_to(old, old)
        self.assertEqual(refused.returncode, 1)
        self.assertIn("panoul vechi", refused.stdout)
        self.assertEqual(self.git("rev-parse", "HEAD"), new)
        self.assertEqual(self.revert_to(new, old).returncode, 0)

    def test_the_threshold_is_a_whole_commit_written_once(self):
        text = WORKFLOW.read_text(encoding="utf-8")
        self.assertEqual(len(re.findall(r"^  VERSIUNE_MINIMA: [0-9a-f]{40}$", text, re.M)), 1)
        self.assertEqual(len(re.findall(r"VERSIUNE_MINIMA: ", text)), 1)

    def test_withdrawn_stories_do_not_come_back(self):
        yes, no = '{"personalized": {"for": "Ana"}, "approved": true}', '{"personalized": {"for": "Ana"}, "approved": false}'
        version = self.commit(obisnuita="{}", stearsa="{}", ascunsa="{}", aprobata=yes, retrasa=yes, stricata=yes, disparuta=yes)
        self.commit(ascunsa='{"verified": false}', retrasa=no, stricata="{ nu e json")
        for name in ("stearsa", "disparuta"):
            self.git("rm", "-rq", f"public/stories/{name}")
        self.git("commit", "-qm", "șterse")
        done = self.revert_to(version, version)
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(sorted(p.name for p in (self.repo / "public/stories").iterdir()), ["aprobata", "obisnuita", "stearsa"])
        for name in ("retrasa", "stricata", "disparuta", "Ana"):
            self.assertNotIn(name, done.stdout)


if __name__ == "__main__":
    unittest.main()
