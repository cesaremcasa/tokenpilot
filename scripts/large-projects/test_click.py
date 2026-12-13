import pytest
import click
from click.testing import CliRunner


@pytest.mark.parametrize("raw, expected", [
    ("1, 2,3", (1, 2, 3)), (" 4 ", (4,)), ("0,-1,0", (0, -1, 0)),
    (["3", "4"], (3, 4)), ((1, 2), (1, 2))
])
def test_convert(raw, expected):
    assert click.Delimited(click.INT).convert(raw, None, None) == expected


@pytest.mark.parametrize("raw", ["", "  ", "1,", ",1", "2,,3", "2, ,3", "1,a", []])
def test_invalid(raw):
    with pytest.raises(click.BadParameter):
        click.Delimited(click.INT).convert(raw, None, None)


@pytest.mark.parametrize("separator", ["", "::"])
def test_separator(separator):
    with pytest.raises(ValueError):
        click.Delimited(click.INT, separator=separator)


def test_custom_type():
    typ = click.Delimited(click.Choice(["Red", "Blue"], case_sensitive=False), separator="|")
    assert typ.convert("red | BLUE", None, None) == ("Red", "Blue")


def test_integration():
    @click.command()
    @click.option("--ids", type=click.Delimited(click.INT), multiple=True)
    def cli(ids):
        click.echo(repr(ids))

    result = CliRunner().invoke(cli, ["--ids", "1,2", "--ids", "3"])
    assert result.exit_code == 0 and result.output.strip() == "((1, 2), (3,))"
    assert CliRunner().invoke(cli, ["--ids", "1,"]).exit_code == 2
    assert CliRunner().invoke(cli, ["--help"]).exit_code == 0


def test_env():
    @click.command()
    @click.option("--ids", type=click.Delimited(click.INT), envvar="IDS")
    def cli(ids):
        click.echo(repr(ids))

    assert CliRunner().invoke(cli, [], env={"IDS": "1, 2"}).output.strip() == "(1, 2)"
