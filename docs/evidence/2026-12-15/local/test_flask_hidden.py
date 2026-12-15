import io
import json
import copy
import inspect

import pytest
from flask import Flask
from flask.json.provider import DefaultJSONProvider, JSONProvider


@pytest.fixture
def app():
    return Flask(__name__)


@pytest.fixture
def provider(app):
    return DefaultJSONProvider(app)


def _has_methods(p):
    return hasattr(p, "dump_lines") and hasattr(p, "load_lines")


@pytest.fixture(autouse=True)
def _require_api(provider):
    if not _has_methods(provider):
        pytest.fail("dump_lines/load_lines not available")


def _dump(provider, objs, **kw):
    """Return the jsonlines text regardless of whether dump_lines returns str,
    an iterable of lines, or writes to a file object."""
    sig = inspect.signature(provider.dump_lines)
    params = list(sig.parameters)
    if "fp" in params:
        fp = io.StringIO()
        res = provider.dump_lines(objs, fp, **kw)
        if res is None or isinstance(res, int):
            return fp.getvalue()
    else:
        res = provider.dump_lines(objs, **kw)
    if isinstance(res, str):
        return res
    return "".join(l if l.endswith("\n") else l + "\n" for l in res)


def test_roundtrip_basic(provider):
    objs = [{"a": 1}, [1, 2, 3], "x", 5, None, True]
    text = _dump(provider, objs)
    assert list(provider.load_lines(io.StringIO(text))) == objs


def test_one_line_per_object_with_newline(provider):
    objs = [{"a": 1}, {"b": [1, 2]}, {"c": {"d": "e"}}]
    text = _dump(provider, objs)
    assert text.endswith("\n")
    lines = text.split("\n")
    assert lines[-1] == ""
    lines = lines[:-1]
    assert len(lines) == len(objs)
    for line, obj in zip(lines, objs):
        assert json.loads(line) == obj


def test_no_embedded_newlines_in_strings(provider):
    objs = [{"t": "a\nb\r\nc"}]
    text = _dump(provider, objs)
    assert text.count("\n") == 1
    assert list(provider.load_lines(io.StringIO(text))) == objs


def test_empty_input_dump(provider):
    assert _dump(provider, []) == ""


def test_empty_and_whitespace_lines_skipped(provider):
    text = '{"a": 1}\n\n   \n\t\n{"b": 2}\n   \n'
    assert list(provider.load_lines(io.StringIO(text))) == [{"a": 1}, {"b": 2}]


def test_empty_stream(provider):
    assert list(provider.load_lines(io.StringIO(""))) == []


def test_no_trailing_newline(provider):
    assert list(provider.load_lines(io.StringIO('1\n2'))) == [1, 2]


def test_crlf_lines(provider):
    assert list(provider.load_lines(io.StringIO('{"a":1}\r\n{"b":2}\r\n'))) == [
        {"a": 1},
        {"b": 2},
    ]


def test_invalid_json_raises(provider):
    with pytest.raises(ValueError):
        list(provider.load_lines(io.StringIO('{"a": 1}\n{bad\n')))


def test_invalid_json_after_valid_yields_first(provider):
    it = iter(provider.load_lines(io.StringIO('{"a": 1}\nnot json\n')))
    assert next(it) == {"a": 1}
    with pytest.raises(ValueError):
        next(it)


def test_lazy_loading(provider):
    class Stream:
        def __init__(self):
            self.lines = ['{"a": 1}\n', '{"b": 2}\n', "garbage\n"]
            self.read_count = 0

        def __iter__(self):
            return self

        def __next__(self):
            if not self.lines:
                raise StopIteration
            self.read_count += 1
            return self.lines.pop(0)

        def readline(self):
            try:
                return next(self)
            except StopIteration:
                return ""

    s = Stream()
    try:
        it = iter(provider.load_lines(s))
        first = next(it)
    except TypeError:
        pytest.fail("load_lines requires a real file object")
    assert first == {"a": 1}
    assert s.read_count < 3
    assert next(it) == {"b": 2}


def test_lazy_does_not_raise_until_consumed(provider):
    try:
        gen = provider.load_lines(io.StringIO("garbage\n"))
    except ValueError:
        pytest.fail("should be lazy")
    with pytest.raises(ValueError):
        list(gen)


def test_unicode_nested_and_no_mutation(provider):
    objs = [{"k": ["é", {"日本": "語", "e": "😀"}], "n": {"x": [1, {"y": "ß"}]}}]
    before = copy.deepcopy(objs)
    text = _dump(provider, objs)
    assert objs == before
    assert list(provider.load_lines(io.StringIO(text))) == before


def test_unicode_ensure_ascii_kwarg(provider):
    objs = [{"a": "é"}]
    text = _dump(provider, objs, ensure_ascii=False)
    assert "é" in text
    text2 = _dump(provider, objs, ensure_ascii=True)
    assert "é" not in text2
    assert json.loads(text2) == objs[0]


def test_dump_does_not_modify_provider(provider):
    state = dict(vars(provider))
    _dump(provider, [{"a": 1}])
    list(provider.load_lines(io.StringIO('{"a":1}\n')))
    assert dict(vars(provider)) == state


def test_generator_input(provider):
    gen = ({"i": i} for i in range(3))
    text = _dump(provider, gen)
    assert len(text.splitlines()) == 3


def test_kwargs_forwarded_to_dumps(app):
    calls = []

    class P(DefaultJSONProvider):
        def dumps(self, obj, **kwargs):
            calls.append(kwargs)
            return super().dumps(obj, **kwargs)

    p = P(app)
    _dump(p, [{"a": 1}, {"b": 2}], sort_keys=True)
    assert calls
    assert all(c.get("sort_keys") is True for c in calls)


def test_custom_subclass_dumps_used(app):
    class P(DefaultJSONProvider):
        def dumps(self, obj, **kwargs):
            return '"custom"'

    text = _dump(P(app), [1, 2])
    assert text == '"custom"\n"custom"\n'


def test_custom_subclass_loads_used(app):
    class P(DefaultJSONProvider):
        def loads(self, s, **kwargs):
            return ("L", super().loads(s, **kwargs))

    out = list(P(app).load_lines(io.StringIO("1\n2\n")))
    assert out == [("L", 1), ("L", 2)]


def test_kwargs_forwarded_to_loads(app):
    seen = []

    class P(DefaultJSONProvider):
        def loads(self, s, **kwargs):
            seen.append(kwargs)
            return super().loads(s, **kwargs)

    list(P(app).load_lines(io.StringIO("1\n2\n"), parse_int=str))
    assert seen
    assert all("parse_int" in k for k in seen)


def test_base_provider_works_with_subclass(app):
    class P(JSONProvider):
        def dumps(self, obj, **kwargs):
            return json.dumps(obj, **kwargs)

        def loads(self, s, **kwargs):
            return json.loads(s, **kwargs)

    p = P(app)
    if not _has_methods(p):
        pytest.fail("not on base")
    text = _dump(p, [{"a": 1}, 2])
    assert list(p.load_lines(io.StringIO(text))) == [{"a": 1}, 2]


def test_docstrings_present():
    assert JSONProvider.dump_lines.__doc__
    assert JSONProvider.load_lines.__doc__
