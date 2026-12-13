import pickle
import pytest
import requests


class Local(requests.adapters.BaseAdapter):
    def __init__(self):
        self.seen = []

    def send(self, request, **kwargs):
        self.seen.append(kwargs["timeout"])
        r = requests.Response()
        r.request = request
        r.url = request.url
        r._content = b"done"
        r.status_code = 200
        if request.url.endswith("/start"):
            r.status_code = 302
            r.headers["Location"] = "/end"
        return r


@pytest.mark.parametrize("mode", ["get", "post", "send"])
@pytest.mark.parametrize("overrides, expected", [
    ({}, (2, 5)), ({"timeout": 3}, 3), ({"timeout": None}, None),
    ({"timeout": (1, 4)}, (1, 4))
])
def test_route(mode, overrides, expected):
    session = requests.Session()
    session.trust_env = False
    session.timeout = (2, 5)
    adapter = Local()
    session.mount("https://", adapter)
    url = "https://example.invalid/start"
    if mode == "send":
        session.send(requests.Request("GET", url).prepare(), **overrides)
    else:
        getattr(session, mode)(url, **overrides)
    assert adapter.seen == [expected, expected]
    assert session.timeout == (2, 5)


def test_default():
    session = requests.Session()
    assert session.timeout is None
    session.trust_env = False
    adapter = Local()
    session.mount("https://", adapter)
    session.get("https://example.invalid/end")
    assert adapter.seen == [None]


def test_pickle():
    session = requests.Session()
    session.timeout = (1, 7)
    assert pickle.loads(pickle.dumps(session)).timeout == (1, 7)
