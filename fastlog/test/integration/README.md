# FastLog integration tests

Run from the `fastlog` directory with an up-to-date extension build and
optionally set `VSCODE_EXECUTABLE_PATH` to an installed VS Code executable:

```sh
VSCODE_EXECUTABLE_PATH=/absolute/path/to/code node test/integration/index.js
```

Without `VSCODE_EXECUTABLE_PATH`, the runner downloads or reuses VS Code
1.96.4 using `@vscode/test-electron`. The download happens before the
120-second launch timeout.

The runner starts separate VS Code hosts for a single-folder workspace and a
two-folder workspace, with temporary user-data and extensions directories.
By default it does not access the system clipboard. The single-folder test
covers parameterized public saves, file contents, opening a file, and a custom
directory. The two-folder test sets a different directory for each root,
switches the active editor before saving without a root argument, and checks
the saved paths and bytes. It resets the second root and verifies both its
default directory and the first root's unchanged setting. Temporary files and
profiles are removed after the run.

To test the real OS clipboard, use a separate Xvfb display and explicitly opt
in. For example, with `xvfb-run` installed:

```sh
xvfb-run -a env FASTLOG_TEST_ISOLATED_DISPLAY=1 \
  VSCODE_EXECUTABLE_PATH=/absolute/path/to/code \
  node test/integration/index.js
```

The caller must ensure that the display and its clipboard are isolated from
the user's desktop. This mode exercises the no-argument `fastlog.save` command,
the real input box, acceptance and cancellation, clipboard contents, file
bytes, opening a file, and the configured directory. It leaves the input empty
and sends the accept or escape command after waiting for the save command to
remain pending. It does not type a summary or physically click the FastLog
button. Native clipboard mode applies only to the single-folder host. The
two-folder host still uses parameterized saves. Investigate any failure or
timeout before reporting successful UI acceptance.

To test the installable VSIX rather than a development extension, run from
`fastlog` on native Linux (also works in WSL with a Linux VS Code binary).
This requires Node 22+, `xvfb-run`, `Xvfb`, and `xauth`:

```sh
node test/installed-ui.mjs ./fastlog-workspace-0.2.0.vsix /absolute/path/to/code
```

The script starts its own Xvfb, installs the package into a temporary profile,
clicks the status bar, types a summary, and verifies the saved bytes, copied
reference and Escape cancellation. It prints the package hash and the path to
the retained report and screenshots. This does not exercise a Windows client
connected to a Remote–WSL extension host.
