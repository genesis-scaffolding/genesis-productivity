"""The legacy Streamlit surface of Genesis Productivity.

**Frozen and deprecated.** The browser surface is the Vite + React
SPA in ``webui/`` (ADR-037). Nothing is to be added here: the modules
and the pages stay, with their dependency on ``streamlit``, because
they still run and because the deployment that serves them lives in
another repository. Any change to a module in this package is a
mechanical compatibility fix that the port requires, never an
improvement.
"""
