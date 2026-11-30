# Deploy rules

These apply to `plan`, `deploy`, `ci:deploy` and `destroy` commands that run `alchemy` or `pulumi`.

| Rule                     | Checks                                                                                      |
| ------------------------ | ------------------------------------------------------------------------------------------- |
| `deploy/explicit-target` | The command names its target: `--stage`, `--stack` or a variable assignment in front of it. |
| `deploy/same-target`     | All four scripts in a package name the same target.                                         |
| `deploy/interactive`     | `ci:deploy` passes `--yes`; `deploy` and `destroy` do not.                                  |
| `deploy/plan`            | `plan` is `alchemy plan`, and exists when `deploy` does.                                    |
| `deploy/no-checks`       | `deploy` and `ci:deploy` run none of the check verbs and rewrite no files.                  |
