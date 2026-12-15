"""The user's configuration document: ``GET`` and ``PATCH /api/v1/user-config``.

One endpoint reads and patches every field of the user's
configuration (ADR-037 section 3a). The document is a flat list of
field descriptors, so the settings page renders itself from it.

The route does not write the configuration file. It goes through the
settings facade, which validates the value, writes the file
atomically and reports the new state; the API then drops the cached
facade of that subject, so the new values take effect for the next
request instead of waiting for a restart (ADR-035's known staleness).

The patch follows ADR-038's convention P: a key that is absent is
not patched, an explicit ``null`` clears the field, a value sets it,
an unknown key is a 422, and a nested object is merged.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Body, Depends, HTTPException

from ...configs import Configs, resolve_config_path
from ...settings.facade import ConfigFieldError, SettingsFacade
from ..auth import current_subject
from ..facades import clear_facade
from ..schemas import PATCH_DESCRIPTION, ConfigFieldOut, ConfigOptionOut, UserConfigOut, UserConfigPatch

router = APIRouter(tags=["configuration"])


def _settings(subject: str) -> SettingsFacade:
    """Return the settings facade of one account.

    The facade reads the account's own ``configs.yaml``. It does not
    need the full application facade, so building it stays cheap: no
    DAV server, no scheduler.
    """
    configs = Configs(yaml_path=resolve_config_path(subject))
    return SettingsFacade(configs)


def _document(facade: SettingsFacade) -> UserConfigOut:
    """Turn the facade's document into the wire shape."""
    return UserConfigOut(
        fields=[
            ConfigFieldOut(
                path=field.path,
                section=field.section,
                key=field.key,
                label=field.label,
                type=field.type,
                value=field.value,
                stored=field.stored,
                source=field.source.value,
                env_var=field.env_var,
                clearable=field.clearable,
                readonly=field.readonly,
                help=field.help,
                options=[ConfigOptionOut(value=option.value, label=option.label) for option in field.options],
            )
            for field in facade.user_config().fields
        ]
    )


@router.get("/user-config", response_model=UserConfigOut)
def read_user_config(subject: Annotated[str, Depends(current_subject)]) -> UserConfigOut:
    """Return the user's configuration document.

    Every field carries its effective value, the value stored in the
    configuration file, and the layer the effective value came from
    (``environment``, ``yaml`` or ``default``).
    """
    return _document(_settings(subject))


@router.patch(
    "/user-config",
    response_model=UserConfigOut,
    description=(
        "Patch the user's configuration and return the new document.\n\n"
        "The response is the whole document after the patch, so the client never has to "
        "re-fetch it.\n\n"
        f"{PATCH_DESCRIPTION}"
    ),
)
def patch_user_config(
    body: Annotated[UserConfigPatch, Body()],
    subject: Annotated[str, Depends(current_subject)],
) -> UserConfigOut:
    """Patch the user's configuration. The patch convention (ADR-038) applies."""
    facade = _settings(subject)
    patch = dict(body.model_dump(exclude_unset=True))
    try:
        facade.patch_config(patch)
    except ConfigFieldError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    # The cached facade holds a snapshot of the configuration; drop it
    # so the new values take effect on the next request.
    clear_facade(subject)
    return _document(facade)
