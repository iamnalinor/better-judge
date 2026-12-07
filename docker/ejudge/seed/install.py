"""Install the disposable contests from the checked-in manifest at image build time."""

import hashlib
import json
from pathlib import Path
import re
import shutil
import sys
import xml.etree.ElementTree as ET

SEED = Path(__file__).parent
JUDGES = Path("/home/judges")
DATA = JUDGES / "data"
PAST = "2000-01-01 00:00:00"
FUTURE = "2099-01-01 00:00:00"
CHECKERS = {"A": "cmp_int", "B": "cmp_int_seq", "C": "cmp_long_long", "D": "cmp_int"}


def write_xml(path, root):
    ET.indent(root)
    ET.ElementTree(root).write(path, encoding="utf-8", xml_declaration=True)


def language_config(manifest):
    sample = (JUDGES / "000001/conf/serve.cfg").read_text()
    sections = re.findall(r"^\[language\]\n.*?(?=^\[|\Z)", sample, re.M | re.S)
    observed = {}
    for section in sections:
        identifier = re.search(r"^id = (\d+)$", section, re.M)[1]
        name = re.search(r'^short_name = "([^"]+)"$', section, re.M)[1]
        observed[identifier] = (name, section)
    expected = {language["id"]: language["shortName"] for language in manifest["languages"]}
    if {identifier: pair[0] for identifier, pair in observed.items()} != expected:
        raise ValueError(f"Unexpected eJudge compiler IDs and names: {list(observed.items())}")
    return "".join(observed[identifier][1] for identifier in expected)


def install_users(users):
    path = DATA / "db/userlist.xml"
    root = ET.parse(path).getroot()
    administrator = root.find("user")
    administrator.set("registered", PAST)
    administrator.set("last_login", PAST)
    for user in users:
        if user["testOnly"] is not True:
            raise ValueError("The stand accepts only test-only accounts")
        # The XML userlist expires old accounts without a last_login, even with never_clean set.
        node = ET.SubElement(
            root, "user", id=user["id"], registered=PAST, last_login=PAST, never_clean="yes"
        )
        ET.SubElement(node, "login", public="no").text = user["login"]
        digest = hashlib.sha1(user["password"].encode()).hexdigest()
        ET.SubElement(node, "password", method="sha1").text = digest
        ET.SubElement(node, "name").text = user["login"]
        contests = ET.SubElement(node, "contests")
        for identifier in user["contests"]:
            ET.SubElement(contests, "contest", id=identifier, status="ok")
    write_xml(path, root)


def install_problem(directory, problem, expected):
    short_name = problem["shortName"]
    source = SEED / "problems" / short_name
    dest = directory / "problems" / short_name
    tests = dest / "tests"
    tests.mkdir(parents=True)
    shutil.copyfile(source / "statement.xml", dest / "statement.xml")
    cases = (source / "cases.tsv").read_text().splitlines()
    if len(cases) != problem["testCount"]:
        raise ValueError(f"Unexpected case count for {short_name}")
    for number, line in enumerate(cases, 1):
        inputs, answer = line.split("\t")
        (tests / f"{number:03}.dat").write_text(inputs.replace("\\n", "\n") + "\n")
        (tests / f"{number:03}.ans").write_text(answer + "\n")

    limits = problem["limits"]
    settings = [
        "[problem]",
        f'id = {problem["id"]}',
        f'short_name = "{short_name}"',
        f'long_name = "{problem["name"]}"',
        f'standard_checker = "{CHECKERS[short_name]}"',
        f'time_limit_millis = {limits["timeMs"]}',
        f'max_vm_size = {limits["memoryBytes"]}',
        "real_time_limit = 5",
        "enable_suid_run",
        "use_stdin",
        "use_stdout",
        "use_corr",
        'test_sfx = ".dat"',
        'corr_sfx = ".ans"',
        'xml_file = "statement.xml"',
        f'enable_user_input = {int(expected["customRun"])}',
    ]
    if expected["protocolDepth"] == "testData":
        # run-test-json requires explicit full visibility in addition to the report capability.
        settings.append(f'open_tests = "1-{problem["testCount"]}:full"')
    if short_name == "B" and expected["deadlines"]:
        settings.append('date_penalty = "2099/01/01 -5-1/1000w"')
    if "attachment" in problem:
        name = problem["attachment"]["name"]
        attachments = dest / "attachments"
        attachments.mkdir()
        shutil.copyfile(source / "attachments" / name, attachments / name)
        if expected["markdown"]:
            shutil.copyfile(source / "statement.md", dest / "statement.md")
            settings.append('md_file = "statement.md"')
    return "\n".join(settings)


def install_contest(template, contest, version, languages, language_ids):
    identifier = contest["id"]
    key = identifier.zfill(6)
    template.set("id", identifier)
    for tag in ("name", "name_en"):
        template.find(tag).text = contest["name"]
    template.find("root_dir").text = key
    template.find("sched_time").text = PAST if contest["started"] else FUTURE
    write_xml(DATA / f"contests/{key}.xml", template)

    directory = JUDGES / key
    conf = directory / "conf"
    conf.mkdir(parents=True)
    expected = contest["expected"][version]
    full_report = int(expected["protocolDepth"] == "testData")
    settings = [
        f"contest_id = {identifier}",
        f'root_dir = "{key}"',
        f'score_system = "{contest["scoreSystem"]}"',
        f'team_enable_rep_view = {full_report}',
        f'team_enable_src_view = {full_report}',
        f'team_show_judge_report = {full_report}',
        f'team_enable_ce_view = {full_report}',
        f'disable_user_standings = {int(not expected["standings"])}',
        f'disable_clars = {int(not expected["clars"])}',
        # Both run-test-json and get-submit read small files directly from the testing report.
        "enable_full_archive = 0",
    ]
    problems = []
    for problem in contest["problems"]:
        if set(problem["languages"]) != language_ids:
            raise ValueError(f'Unexpected language selection for {contest["name"]} {problem["shortName"]}')
        problems.append(install_problem(directory, problem, expected))
    (conf / "serve.cfg").write_text("\n\n".join([
        "\n".join(settings), (SEED / "serve-common.cfg").read_text().strip(),
        languages.strip(), *problems, (SEED / "serve-testers.cfg").read_text(),
    ]))


def install_mysql_config():
    path = DATA / "ejudge.xml"
    root = ET.parse(path).getroot()
    root.set("enable_contest_select", "no")
    plugins = root.find("plugins")
    common = ET.SubElement(plugins, "plugin", type="common", name="mysql", load="yes")
    config = ET.SubElement(common, "config", show_queries="no")
    ET.SubElement(config, "user").text = "ejudge"
    # The plugin requires a nonempty field even when MariaDB authenticates via the Unix socket.
    ET.SubElement(config, "password").text = "unused-with-unix-socket"
    ET.SubElement(config, "database").text = "ejudge"
    ET.SubElement(config, "socket").text = "/run/bj-seed-db/mysql.sock"
    for plugin_type in ("storage", "submit"):
        plugin = ET.SubElement(plugins, "plugin", type=plugin_type, name="mysql", load="yes")
        ET.SubElement(plugin, "config")
    write_xml(path, root)


def main(version):
    manifest = json.loads((SEED / "manifest.json").read_text())
    languages = language_config(manifest)
    language_ids = {language["id"] for language in manifest["languages"]}
    template = ET.parse(DATA / "contests/000001.xml").getroot()
    ET.SubElement(template, "sched_time")
    shutil.rmtree(JUDGES / "000001")
    install_users(manifest["users"])
    for contest in manifest["contests"]:
        install_contest(template, contest, version, languages, language_ids)
    install_mysql_config()


if __name__ == "__main__":
    main(sys.argv[1])
