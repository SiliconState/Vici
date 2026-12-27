# Contributing to Vici

For a small fix, open a pull request with the behavior before and after, and a regression test. For changes to the on-disk format, networking, permissions or public tool API, open a design issue first. Explain what happens to older clients and saved canvases. Report security issues [privately](SECURITY.md).

## Run a change

From `app/` with Node 22 or later:

```sh
npm ci
node build.mjs
node test/models.mjs       # model selection and providers
node test/inputs.mjs       # browser media, using fake devices
node test/all.mjs quick    # tests without Chrome
```

Rebuild after changing source. Use `node test/all.mjs` with Chrome before submitting a change to browser behavior. See the [module map](docs/develop.md#find-your-way) and [test instructions](docs/develop.md#test-it).

- Keep changes focused. Prefer named helpers and one operation per line for permission checks, asynchronous cleanup and error paths. Separate mechanical formatting from behavior changes.
- Work in `app/src/`, not generated bundles. Do not commit personal canvases, pairing lines, tokens, build output or session transcripts.
- Include the tests you ran, platforms checked and anything still untested. For a UI change, include a screenshot with sample data.

By submitting a contribution you agree to license it under the [Apache License, Version 2.0](LICENSE) (Apache-2.0). You retain copyright in your contributions. Only submit work you have the right to share, and preserve third-party notices.
