# Release v1.4.1 — Core R21 JSON error compatibility

This is the release note for Plugin `v1.4.1`, paired with Core `v1.6.3`.
The published install commands pin the `v1.4.1` tag.

## Fixed

- `runJson()` now reads the structured JSON failure envelope emitted by Core
  R21 on stdout. When a Core command exits non-zero, the envelope's
  `error_code` and `error` become the `CLI_FAILED` detail, so a lease conflict
  or a read-only/locked index no longer surfaces as an empty detail.
- The stderr fallback is preserved: an older Core that writes only stderr,
  malformed stdout, and empty output all still map to a stable `CLI_FAILED`.

## Compatibility

- Bridge schema stays `1`; the seven-tool surface and the DSH-facing error
  category (`CLI_FAILED`) are unchanged. No peer range, Core schema dependency
  or new tool was added.
- Core v1.6.3 is the recommended companion. Core v1.6.2 remains supported: on
  it this detail extraction is simply unused and behaviour is identical to
  v1.4.0.
- No release of Core is required to install this Plugin patch, and no Plugin
  upgrade is required to run Core v1.6.2.

## Verification

- Red-first regression, mutation verification (2/2), full Plugin suite
  (143/143), build and `tsc --noEmit` all pass.
- Core<->Plugin compatibility smoke 7/7: schema 1, seven tools, success path,
  structured failure detail extraction, stderr fallback, malformed output and
  empty output.

## Upgrade

Install the `v1.4.1` release tag. Core v1.6.3 is recommended for the full
structured-error experience; Core v1.6.2 continues to work.

## Known limitations

- Real DSH host loading and model-driven natural-language tool selection are
  NOT VERIFIED without an authorized DSH model session.
