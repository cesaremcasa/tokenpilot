**Task: Add JSON Lines support to Flask's `JSONProvider` (Flask 3.1.2)**

**Scope.** Change exactly three files and nothing else:
1. `src/flask/json/provider.py`
2. `tests/test_json_lines.py` (new)
3. `docs/api.rst`

**1. Implementation in `src/flask/json/provider.py`**

Add two methods to the base class `JSONProvider`, so that `DefaultJSONProvider` and any user subclass inherit them.

`dump_lines(self, objects: t.Iterable[t.Any], fp: t.IO[str], **kwargs: t.Any) -> None`
- Iterate over `objects` lazily, one record at a time. Do not materialize the iterable into a list and do not mutate the items or the iterable.
- For each object, serialize with `self.dumps(obj, **kwargs)`, so provider overrides of `dumps` and caller kwargs are honored.
- The output must be compact JSON Lines. Unless the caller explicitly supplies them, default `indent=None` and `separators=(",", ":")` should be applied via `kwargs.setdefault` on a per-call copy of kwargs (do not mutate the caller's dict). Also default `sort_keys` to whatever the provider default is, i.e. don't set it. Make sure `DefaultJSONProvider.dumps` does not reintroduce indentation or newlines in compact mode. Its default behavior adds `indent` only when `compact` is falsy in debug mode, so you must explicitly pass `indent=None` and separators to guarantee single-line output.
- If the serialized string contains a raw newline character, which a custom provider might produce, raise `ValueError`, so that each record occupies exactly one line.
- Write the serialized text followed by exactly one `"\n"` per record to `fp`. An empty iterable writes nothing. Return `None`.
- If serialization fails midway, the exception propagates. Records already written stay written, and the failing record writes nothing, not even a partial line or newline.

`load_lines(self, fp: t.IO[str], **kwargs: t.Any) -> t.Iterator[t.Any]`
- Must be a generator function. It does no work until iterated.
- Iterate over `fp` line by line. Strip the trailing newline characters (`\n` and `\r\n`). Skip lines that are empty or whitespace-only.
- For each remaining line, yield `self.loads(line, **kwargs)`, so provider overrides and kwargs are honored.
- Invalid JSON errors (e.g. `json.JSONDecodeError`/`ValueError`) propagate unchanged when the offending line is reached. Items before it have already been yielded.
- Text streams only. Do not add bytes handling.

Both methods need type hints and docstrings including `.. versionadded:: 3.1.2`-style notes. Do not change the existing method signatures or behavior of other methods.

**2. Tests in `tests/test_json_lines.py`**

Use `io.StringIO` and pytest only. Tests must run offline with `PYTHONPATH=src pytest tests/test_json_lines.py`. Include at least these 6 tests:
1. Round trip: `dump_lines` then `load_lines` on `DefaultJSONProvider(app)` returns equal objects, including unicode and nested structures.
2. Output format: the output is compact (no spaces after separators), has exactly N newline characters for N records, ends with a newline, and an empty iterable produces an empty string.
3. No mutation: input objects (deep-copied before) are unchanged after dumping. A generator input is consumed lazily, which you can verify with a generator that records progress.
4. `load_lines` skips blank and whitespace-only lines, handles `\r\n` endings, and is lazy (a generator is returned, and the first item is available before a later invalid line raises).
5. Invalid JSON propagates: a bad line raises `ValueError` after earlier valid records were yielded.
6. Custom provider override: a subclass overriding `dumps` and `loads` (e.g. recording calls or adding a wrapper) is used by both methods. Kwargs are forwarded, e.g. `sort_keys=True` changes key order on dump and `object_hook` or `parse_float` is forwarded on load.
7. A custom provider whose `dumps` returns a string containing a newline makes `dump_lines` raise `ValueError` without writing that record.
8. Flask-specific types, such as `datetime.date` and `uuid.UUID`, serialize through the default provider's `default` handling.

**3. Documentation in `docs/api.rst`**

In the existing JSON section near the `JSONProvider` documentation, add a short subsection, "JSON Lines", describing both methods. Make sure they appear via autodoc (e.g. the existing `.. autoclass:: JSONProvider` with `:members:` covers them, or add explicit `.. automethod::` entries if it doesn't). Include a short usage example:

with open("events.jsonl", "w", encoding="utf-8") as f:
    app.json.dump_lines(events, f)

with open("events.jsonl", encoding="utf-8") as f:
    for event in app.json.load_lines(f):
        handle(event)

Also mention that blank lines are skipped, that kwargs are passed through to `dumps`/`loads`, and that invalid JSON raises an error.

**Constraints**
- No new dependencies and no network access.
- Don't modify any other file, including the changelog.
- The existing test suite must continue to pass.
