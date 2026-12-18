"""Debug launcher listener policy (D-A128, D-A129), checked without running the launcher.

The launcher is read, never executed: `bash -n` checks its syntax, then this script resolves the shell variables it
assigns and finds the one command that starts the API. It checks the listener the API would really get, following the
API's own configuration precedence:

  * launchSettings.json would replace the environment, so `dotnet run` must pass `--no-launch-profile`;
  * Kestrel endpoints (environment or appsettings) win over `urls`, and `*_PORTS` bind every interface, so none may be set;
  * every address in `ASPNETCORE_URLS` must be loopback (localhost, 127.0.0.0/8, [::1]) and ASPNETCORE_ENVIRONMENT local;
  * Docker runs only the PostGIS image, publishes on 127.0.0.1 only, builds no image and starts no other container.

A value the script cannot resolve to a literal (a command substitution, a caller-provided `${VAR:-default}`, a variable
assigned twice with different values) fails the check: the listener must not depend on the caller. Configuration outside
the launcher (user secrets, the caller's shell) is not visible here; for it the API refuses to start
(LocalDevelopment.ListenerRefusals) and stops when bound beyond loopback (ListensOnLoopbackOnly).

    python3 -I backend/scripts/debug_launcher_policy.py <launcher.sh> <appsettings-directory>

Exit 0: the policy holds. Exit 1: a violation (each is listed). Exit 2: the check could not run.
"""

import ipaddress
import json
import os
import re
import shlex
import subprocess
import sys

LISTENER_OVERRIDES = re.compile(
    r"^(ASPNETCORE_HTTP_PORTS|ASPNETCORE_HTTPS_PORTS|DOTNET_HTTP_PORTS|DOTNET_HTTPS_PORTS|DOTNET_URLS|"
    r"urls|http_ports|https_ports|Kestrel__\w*|ASPNETCORE_Kestrel__\w*)$",
    re.IGNORECASE,
)
ASSIGNMENT = re.compile(r"^([A-Za-z_][A-Za-z0-9_]*)=(.*)$", re.S)
MESSAGE_COMMANDS = {"say", "fail", "echo", "printf"}
LOCAL_ENVIRONMENTS = {"Development", "Testing"}


class Unresolved(Exception):
    """A value that depends on something other than a literal in the launcher."""


def logical_lines(text):
    """Comment-free commands, one per entry, with backslash continuations joined and quotes respected."""
    joined = re.sub(r"\\\n", " ", text)
    commands = []
    for raw in joined.splitlines():
        stripped = raw.strip()
        if not stripped or stripped.startswith("#"):
            continue
        try:
            lexer = shlex.shlex(stripped, posix=True, punctuation_chars=";&|()")
            lexer.whitespace_split = True
            lexer.commenters = "#"
            tokens = list(lexer)
        except ValueError:
            tokens = None  # unbalanced quotes on one line (a multi-line string); not a command this check needs
        if tokens is None:
            continue
        command = []
        for token in tokens + [";"]:
            if token in (";", "&&", "||", "&", "|", "(", ")", ";;"):
                if command:
                    commands.append((stripped, command))
                command = []
            else:
                command.append(token)
    return commands


def collect_assignments(commands):
    """Every NAME=VALUE the launcher assigns (plain, exported, or as a command prefix), by name."""
    values = {}
    for _, words in commands:
        candidates = words[1:] if words and words[0] in ("export", "local", "readonly") else words
        for word in candidates:
            match = ASSIGNMENT.match(word)
            if not match:
                if words and words[0] not in ("export", "local", "readonly"):
                    break  # a command prefix ends at the first non-assignment word
                continue
            values.setdefault(match.group(1), []).append(match.group(2))
    return values


def resolve(value, assignments, seen=()):
    """The literal value of a word, expanding $NAME and ${NAME} from the launcher's own assignments only."""
    if "$(" in value or "`" in value:
        raise Unresolved("command substitution")

    def variable(name):
        if name in seen:
            raise Unresolved(f"recursive ${name}")
        candidates = set(assignments.get(name, []))
        if len(candidates) != 1:
            raise Unresolved(f"${name} is {'not assigned' if not candidates else 'assigned more than once'} in the launcher")
        return resolve(candidates.pop(), assignments, seen + (name,))

    def expand(match):
        name = match.group(1) or match.group(3)
        if match.group(2) is not None:
            raise Unresolved(f"${{{name}{match.group(2)}...}} depends on the caller")
        return variable(name)

    pattern = re.compile(r"\$\{([A-Za-z_][A-Za-z0-9_]*)([:\-=+?#%/][^}]*)?\}|\$([A-Za-z_][A-Za-z0-9_]*)")
    result = pattern.sub(expand, value)
    if "$" in result:
        raise Unresolved("unexpanded $")
    return result


def is_loopback_url(url):
    match = re.match(r"^https?://(\[[^\]]*\]|[^:/]+)(:\d+)?(/.*)?$", url, re.IGNORECASE)
    if not match:
        return False
    host = match.group(1).strip("[]")
    if host.lower() == "localhost":
        return True
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


def main(argv):
    if len(argv) != 3 or not os.path.isfile(argv[1]) or not os.path.isdir(argv[2]):
        print("usage: debug_launcher_policy.py <launcher.sh> <appsettings-directory>", file=sys.stderr)
        return 2
    launcher, settings = argv[1], argv[2]
    with open(launcher, encoding="utf-8") as f:
        text = f.read()

    failures = []

    def check(description, ok):
        print(("ok    " if ok else "FAIL  ") + description)
        if not ok:
            failures.append(description)

    syntax = subprocess.run(["bash", "-n", launcher], capture_output=True, text=True)
    check("the launcher is valid shell (bash -n)", syntax.returncode == 0)
    if syntax.returncode != 0:
        print("LAUNCHER POLICY: FAIL")
        return 1

    commands = logical_lines(text)
    assignments = collect_assignments(commands)
    executed = [(line, words) for line, words in commands if words and words[0] not in MESSAGE_COMMANDS]

    # 1. The API: started exactly once, on this host, by `dotnet run`.
    def tails(words, program):
        """The words after each occurrence of a program, including one inside $(...) or after a { or (."""
        return [words[i + 1:] for i, w in enumerate(words) if w == program or re.search(r"[({]" + program + "$", w)]

    runs = [words for _, words in executed if any(t[:1] == ["run"] for t in tails(words, "dotnet"))]
    check(f"the API is started exactly once, on this host, by dotnet run ({len(runs)})", len(runs) == 1)
    other_paths = [w for _, words in executed for w in words if w.endswith("shahm.dll")]
    check("the launcher has no other API start path (shahm.dll)", not other_paths)

    # 2. Listener-relevant environment: nothing that overrides or widens ASPNETCORE_URLS, anywhere in the launcher.
    overrides = sorted(name for name in assignments if LISTENER_OVERRIDES.match(name))
    check(f"no all-interface or endpoint override is assigned ({', '.join(overrides) or 'none'})", not overrides)

    def single(name):
        values = assignments.get(name, [])
        if len(set(values)) != 1:
            raise Unresolved(f"{name} is {'not set' if not values else 'set more than once'}")
        return resolve(values[0], assignments)

    try:
        urls = single("ASPNETCORE_URLS")
        addresses = [a.strip() for a in urls.split(";")]
        check(f"every ASPNETCORE_URLS address is loopback ({urls})",
              bool(addresses) and all(a and is_loopback_url(a) for a in addresses))
    except Unresolved as reason:
        check(f"ASPNETCORE_URLS resolves to a literal in the launcher ({reason})", False)
    try:
        environment = single("ASPNETCORE_ENVIRONMENT")
        check(f"the API runs in a local environment ({environment})", environment in LOCAL_ENVIRONMENTS)
    except Unresolved as reason:
        environment = None
        check(f"ASPNETCORE_ENVIRONMENT resolves to a literal in the launcher ({reason})", False)

    if len(runs) == 1:
        args = runs[0]
        check("dotnet run passes --no-launch-profile (launchSettings.json cannot replace the listener)",
              "--no-launch-profile" in args)
        listener_args = [a for a in args if re.match(r"^(--?urls|--launch-profile|-lp)(=|$)", a, re.IGNORECASE)
                         or "urls=" in a.lower() or "http_ports" in a.lower() or "kestrel" in a.lower()]
        check(f"dotnet run passes no listener or profile argument ({', '.join(listener_args) or 'none'})", not listener_args)

    # 3. Docker: PostGIS only, published on 127.0.0.1 only, no image build, no other container started.
    docker = [t for _, words in executed for t in tails(words, "docker") if t]
    builds = [d[0] for d in docker if d[0] in ("build", "buildx", "compose") or d[:2] == ["image", "build"]]
    check("the launcher builds no image", not builds)
    run_lines = [d for d in docker if d[0] in ("run", "create")]
    names, bad_images, bad_publish = set(), [], []
    for d in run_lines:
        images = [w for w in d if w.startswith("postgis/postgis:")]
        if not images:
            bad_images.append(" ".join(d))
        for i, word in enumerate(d):
            if word in ("--name",) and i + 1 < len(d):
                try:
                    names.add(resolve(d[i + 1], assignments))
                except Unresolved as reason:
                    bad_images.append(f"--name {d[i + 1]} ({reason})")
            if word in ("-P", "--publish-all", "--network=host", "--net=host") or \
                    (word in ("--network", "--net") and i + 1 < len(d) and d[i + 1] == "host"):
                bad_publish.append(word)
            value = None
            if word in ("-p", "--publish") and i + 1 < len(d):
                value = d[i + 1]
            elif word.startswith(("--publish=", "-p=")):
                value = word.split("=", 1)[1]
            elif word.startswith("-p") and len(word) > 2 and not word.startswith("-p="):
                value = word[2:]
            if value is not None:
                try:
                    if not resolve(value, assignments).startswith("127.0.0.1:"):
                        bad_publish.append(value)
                except Unresolved as reason:
                    bad_publish.append(f"{value} ({reason})")
    check("the launcher runs only the PostGIS image, no API container" + (f" ({'; '.join(bad_images)})" if bad_images else ""),
          not bad_images)
    check("every published port is bound to 127.0.0.1 (no -P, no host network)" + (f" ({', '.join(bad_publish)})" if bad_publish else ""),
          not bad_publish)
    bad_starts = []
    for d in docker:
        if d[0] in ("start", "restart") or d[:2] in (["container", "start"], ["container", "restart"]):
            operands = [w for w in d[1:] if not w.startswith("-") and w not in ("start", "restart")]
            # Redirections (>/dev/null, 2>&1, > file) are not container names.
            operands = [w for i, w in enumerate(operands) if not re.match(r"^\d*[<>]", w)
                        and not (i > 0 and re.match(r"^\d*[<>]+&?$", operands[i - 1]))]
            for target in operands:
                try:
                    if resolve(target, assignments) not in names:
                        bad_starts.append(target)
                except Unresolved as reason:
                    bad_starts.append(f"{target} ({reason})")
    check("the launcher starts only the PostGIS container it creates" + (f" ({', '.join(bad_starts)})" if bad_starts else ""),
          not bad_starts)

    # 4. The configuration files the API loads in that environment add no listener (Kestrel endpoints win over urls).
    files = [os.path.join(settings, "appsettings.json")]
    if environment and os.path.isfile(os.path.join(settings, f"appsettings.{environment}.json")):
        files.append(os.path.join(settings, f"appsettings.{environment}.json"))
    keys = []
    for path in files:
        with open(path, encoding="utf-8-sig") as f:
            keys += [f"{os.path.basename(path)}:{k}" for k in json.load(f) if k.lower() in ("kestrel", "urls", "http_ports", "https_ports")]
    check(f"appsettings for {environment or 'the environment'} add no listener ({', '.join(keys) or 'none'})", not keys)

    print("LAUNCHER POLICY: " + ("FAIL" if failures else "PASS"))
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
