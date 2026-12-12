# Changelog

## Unreleased (experiment 0350)

- docs/TREE.md: the tree's design, moved here from field-view#5 where it was reviewed and approved.
- The package: `tree.wisp` serves the tree's page (a placeholder until the page lands), its files
  from `web/` by exact name, and the trust root from its `registrars` and `pinned` args. Its
  manifest grants a listen address and a timer only.
- Built reproducibly by nix with theater-repl v0.1.88; tests/test-tree; CI and release workflows.
