# Multiscale and routing review

See [controlled runtime verification](controlled-runtime-verification.md) for the latest evidence and installation status. Historical findings below retain their original scope.

## Originality screening

The previous fixed-grid comparison could miss a copied object after rotation, resizing or relocation. The new local matcher compares normalized luminance patches at six scales, 15-degree orientation intervals and both mirror states. At least three patches must agree on a spatial transform before the new screen flags a candidate. Existing whole-image and regional checks remain active. A flag requires explicit originality review alongside the existing scientific review. The matcher does not decide scientific correctness or automatically reject biologically similar specimens.

On the local ARM64 8 GiB MacBook, the existing acorn preview pair produced 6 coherent matches at scale 0.8 with mirroring, in 711 ms. The previous regional check took 19 ms and flagged 3 of 14 regions. Process RSS after the run was 84 MiB. This is one local run, not a throughput guarantee. Reproduce with `node server/scripts/benchmark-image-matching.js --acorn-preview <local-preview.html>` from the worktree. The preview and source images are not included in the repository.

Tests cover synthetic crops, resizing, relocation, rotation, mirroring, recolouring, independent textures and smooth gradients. Coarse angle and scale sampling can miss copies. Repeated biological structures and regular patterns can still produce false positives. Expert review remains necessary. Evaluate more independently photographed specimens before treating the thresholds as calibrated.

## MCP routing and course selection

Read-only discovery of the installed combined plugin and standalone QA 2.0.0 found 12 overlapping tools, including account, course, PDF and audit operations. The combined server exposes the QA workflow and authoring tools. The schemas are not identical. Combined `whoami` accepts an optional course. `read_pdf` defaults images to true in the combined server and false in standalone QA, and the combined reader records pages for workflow validation. Combined `start_audit` additionally accepts course structure and mark scheme PDFs. Combined audit startup requires a fully read specification and course structure. Standalone accepts an optional syllabus and can start without it. Both are intended for read-only audits and local reports. Avoid moving audit codes between servers or assuming exact behavioral equivalence.

The overlapping names are `sign_in`, `whoami`, `sign_out`, `find_course`, `get_course_tree`, `read_pdf`, `start_audit`, `audit_status`, `audit_questions`, `submit_answers`, `submit_checks` and `write_report`. Coverage here means availability of the audit operations, not identical schemas or identical results. Live audits against production were not run.

The combined server is now the default for QA and authoring when available. Explicit standalone QA requests remain supported. Both generated skills explain routing. Instructions cannot force a host to select or forward a tool call. The installed plugins were left untouched.

Course selectors accept an exact title or code with qualifiers separated by `|`, for example `Biology (9700) | code=9700 | board=Cambridge | qualification=A Level | tier=No Tier | status=published`. An `id=` selector can include the same qualifiers, which are checked against the backend record. A capped search, multiple exact matches or an archived result requires confirmation. Previously recorded ambiguity cannot be bypassed by narrowing the query.

## Visual classification and model verification

`inspect_picture_reference` returns a local preview for a host that can inspect images. When processing is authorised, the host can pass observed kind and visible features to `classify_picture_reference`. This observation is host-reported and is not independent pixel recognition by the plugin. Conflicting diagram observations require review; photographic descriptions retain the reference-image route. No paid vision service is required. Do not send confidential images to an external host without approval.

The eight controlled prompts are in `runtime-model-verification.md`. Local in-memory MCP tests exercise request preparation, claim, import, previews and recovery using synthetic fixtures. These tests do not verify autonomous model routing or native generation. Run the prompts in each host after a later authorised installation. They create only fresh local protocol requests and stop before generation or import. Native image handoff requires a separate authorised host test.

## Review and boundaries

The first review checked routing, course ambiguity and review gates against their call sites. It found that conflicting host observations could otherwise select a drawing, so those conflicts now require review. The second review checked the matcher evidence, generated skills, local-only scripts and test coverage. The benchmark remains heuristic and host model behavior remains unverified. No installation, production writes, paid calls or external image transfers are part of this change.
