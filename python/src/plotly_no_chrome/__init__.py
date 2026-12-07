"""Export plotly figures to PNG and SVG without Chrome or any browser.

    import plotly_no_chrome as pnc
    pnc.write_image(fig, "chart.png", scale=2)

Runs plotly.js under Node.js. Node 20+ on PATH is used if present; otherwise install the
``node`` extra (``pip install plotly-no-chrome[node]``) which brings its own Node.
"""
import json
import os
import shutil
import subprocess

__all__ = ["to_image", "write_image", "UnsupportedFigureError", "RenderError"]
__version__ = "0.1.0"

_CLI = os.path.join(os.path.dirname(__file__), "_js", "bin", "cli.js")


class RenderError(RuntimeError):
    pass


class UnsupportedFigureError(RenderError):
    """The figure uses WebGL, 3D or tile-map traces, which need a browser."""


def _node():
    explicit = os.environ.get("PLOTLY_NO_CHROME_NODE")
    if explicit:
        return explicit
    found = shutil.which("node")
    if found:
        out = subprocess.run([found, "-p", "process.versions.node"], capture_output=True, text=True)
        major = int((out.stdout or "0").split(".")[0] or 0)
        if major >= 20:
            return found
    try:
        from nodejs_wheel.executable import ROOT_DIR  # optional extra
        return os.path.join(ROOT_DIR, "node.exe") if os.name == "nt" else os.path.join(ROOT_DIR, "bin", "node")
    except ImportError:
        pass
    raise RenderError("Node.js 20+ not found. Install it, or: pip install 'plotly-no-chrome[node]'")


def _plotlyjs():
    # Use the plotly.js that ships with plotly.py, so the picture matches the installed version.
    try:
        import plotly
        p = os.path.join(os.path.dirname(plotly.__file__), "package_data", "plotly.min.js")
        return p if os.path.exists(p) else None
    except ImportError:
        return None


def _figure_json(fig):
    if hasattr(fig, "to_json"):
        return fig.to_json()
    if hasattr(fig, "to_plotly_json"):
        fig = fig.to_plotly_json()
    return json.dumps(fig)


def to_image(fig, format="png", width=None, height=None, scale=1, timeout=60, plotlyjs=None):
    """Return the figure as PNG or SVG bytes."""
    if format not in ("png", "svg"):
        raise ValueError("format must be 'png' or 'svg'")
    args = [_node(), _CLI, "-", "-f", format, "-s", str(scale), "--timeout", str(int(timeout * 1000))]
    if width:
        args += ["-w", str(width)]
    if height:
        args += ["-h", str(height)]
    js = plotlyjs or _plotlyjs()
    if js:
        args += ["--plotlyjs", js]
    p = subprocess.run(args, input=_figure_json(fig).encode(), capture_output=True, timeout=timeout + 30)
    err = p.stderr.decode(errors="replace").strip()
    if p.returncode == 3:
        raise UnsupportedFigureError(err)
    if p.returncode != 0:
        raise RenderError(err or "render failed (exit %d)" % p.returncode)
    if err:
        import warnings
        warnings.warn(err)
    return p.stdout


def write_image(fig, file, format=None, **kwargs):
    """Write the figure to a .png or .svg file (format from the extension unless given)."""
    fmt = format or os.path.splitext(str(file))[1].lstrip(".").lower() or "png"
    data = to_image(fig, format=fmt, **kwargs)
    with open(file, "wb") as f:
        f.write(data)
