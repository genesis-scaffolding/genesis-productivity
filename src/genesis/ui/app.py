"""Streamlit entry script for the genesis productivity UI.

**This surface is frozen and deprecated.** The browser surface is the
Vite + React SPA in ``webui/`` (ADR-037); this module and the pages
it drives are the legacy surface. Nothing is to be added here: no
feature, no fix that is not a compatibility fix the port requires.
The module is kept, with its dependency on ``streamlit``, because it
still runs and because the deployment that serves it lives in
another repository. Retiring it is a later, separate decision by the
human, once the SPA has been live for a while.

What this module does today: it sets the page config, configures the
sidebar navigation, and runs the selected page. Authentication is not
gated in this script; ``genesis.ui._state.get_facade`` is the single
source of truth and self-heals when called without an authenticated
user (it shows the login form inline and stops the page module). Doing
it this way keeps the sidebar styled correctly on first load — if we
called ``st.stop()`` here, Streamlit would fall back to its
auto-discovered file list and render the sidebar as plain text
instead of our configured nav with icons and section grouping.

The nav shape depends on the account's onboarding state
(ADR-032). While the bootstrap is outstanding the onboarding page
is the only registered page and the navigation widget is hidden,
so the wizard owns the session. Once the bootstrap is terminal the
normal nav is back, with the onboarding page registered but hidden
so it leaves no trace in the nav bar.
"""

from __future__ import annotations

from pathlib import Path
from typing import Literal

import streamlit as st

_UI_DIR = Path(__file__).parent
_PAGES = _UI_DIR / "pages"


def _page(
    path: Path,
    title: str,
    icon: str,
    url_path: str,
    *,
    visibility: Literal["visible", "hidden"] = "visible",
) -> st.Page:
    return st.Page(str(path), title=title, icon=icon, url_path=url_path, visibility=visibility)


# ``st.set_page_config`` must be the first Streamlit call in the
# script.
st.set_page_config(
    page_title="genesis",
    layout="wide",
    page_icon=":material/bolt:",
)

from genesis.ui._auth import rehydrate_session, render_logout_button  # noqa: E402

# Restore session_state from the signed session cookie before any
# gate check, so a returning browser (e.g. phone just woken from
# sleep) lands on the app instead of the login form. ADR-021.
rehydrate_session()

# Build nav after auth rehydration so we can read configs.game.enabled
# from the authenticated Facade (ADR-026). The Character page only
# appears in the User group when the game layer is on.
from genesis.configs import resolve_config_path  # noqa: E402
from genesis.core.facade import Facade  # noqa: E402

_user_pages: list[st.Page] = [
    _page(_PAGES / "profile.py", "Profile", ":material/person:", "profile"),
    _page(_PAGES / "life_story.py", "Life Story", ":material/history_edu:", "life_story"),
]
_username = st.session_state.get("username")
_onboarding_pending = False
if _username:
    _cfg = Facade(resolve_config_path(_username), ensure_server=False)
    try:
        if _cfg.configs.game.enabled:
            # Character page slots in front of Profile and Life Story
            # when the game layer is enabled, so the personal-context
            # pages read top-down: Character → Profile → Life Story.
            _user_pages.insert(
                0,
                _page(_PAGES / "character.py", "Character", ":material/star:", "character"),
            )
        # ADR-032: the onboarding state is one small local file, so
        # this peek needs no DAV server.
        _onboarding_pending = _cfg.onboarding.is_pending()
    finally:
        _cfg.shutdown()

if _onboarding_pending:
    # The wizard owns the session: the navigation widget is hidden
    # and the onboarding page is the only page in the registry, so
    # no other page can be reached while the bootstrap is
    # outstanding. The sign-out control is suppressed too; the
    # wizard's own "Skip setup" control is the way out.
    st.navigation(
        {
            "Setup": [
                _page(
                    _PAGES / "onboarding.py",
                    "Setup",
                    ":material/rocket_launch:",
                    "onboarding",
                )
            ]
        },
        position="hidden",
    ).run()
else:
    render_logout_button()
    nav: dict[str, list[st.Page]] = {
        "Productivity": [
            _page(_PAGES / "dashboard.py", "Dashboard", ":material/dashboard:", "dashboard"),
            _page(_PAGES / "focus.py", "Focus", ":material/timer:", "focus"),
            _page(_PAGES / "projects.py", "Projects", ":material/folder:", "projects"),
            _page(_PAGES / "tasks.py", "Tasks", ":material/checklist:", "tasks"),
            _page(_PAGES / "calendar_page.py", "Calendar", ":material/calendar_month:", "calendar"),
            _page(_PAGES / "journal.py", "Journal", ":material/article:", "journal"),
            _page(_PAGES / "contacts.py", "Contacts", ":material/contacts:", "contacts"),
            _page(_PAGES / "statistics.py", "Statistics", ":material/analytics:", "statistics"),
        ],
        "User": _user_pages,
        "Account": [
            _page(_PAGES / "settings.py", "Settings", ":material/settings:", "settings"),
            # Registered but hidden: the nav bar shows nothing, the
            # url path keeps resolving, and the Settings control can
            # hand the session back to the wizard.
            _page(
                _PAGES / "onboarding.py",
                "Setup",
                ":material/rocket_launch:",
                "onboarding",
                visibility="hidden",
            ),
        ],
    }

    st.navigation(nav).run()
