"""The patch convention (ADR-038, convention P).

A patch body is a JSON object whose keys are all optional:

- a key that is **absent** is not patched: the field keeps its value;
- a key that is present with the value ``null`` **clears** the field;
- a key that is present with any other value **sets** the field;
- an **unknown key** is a 422 (the body model forbids extra fields);
- a ``null`` for a field that cannot be empty is a 422;
- a **nested object is merged**, not replaced;
- the response is the whole resource after the patch.

There is one applier: :func:`apply_patch`. The typed body models
call it through :meth:`PatchBody.patch`, and the nested case calls it
through :func:`merge_patch`.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any, ClassVar

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict


class PatchBody(BaseModel):
    """The base of every patch body model.

    Extra fields are forbidden, so an unknown key is a 422. The
    fields an explicit ``null`` may clear are declared per model in
    ``clearable_fields``; a ``null`` for any other field is a 422.
    """

    model_config = ConfigDict(extra="forbid")

    # The fields an explicit null may clear. Clearability is declared
    # per field, not inferred from the type.
    clearable_fields: ClassVar[frozenset[str]] = frozenset()

    def sent_fields(self) -> dict[str, Any]:
        """The fields the client sent, keyed by field name.

        A field that was sent as ``null`` is in here; a field that
        was not sent is not. That is what makes "not patched" and
        "cleared" distinguishable.
        """
        return {name: getattr(self, name) for name in self.model_fields_set}

    def patch(self) -> dict[str, Any]:
        """The values of the patch, ready for the domain layer.

        An absent field is not in the result, a cleared field is
        ``None`` and a set field is its value.
        """
        values, _ = apply_patch(
            self.sent_fields(),
            clearable=self.clearable_fields,
            known=frozenset(type(self).model_fields),
        )
        return values


def apply_patch(
    patch: Mapping[str, Any],
    *,
    clearable: frozenset[str] = frozenset(),
    known: frozenset[str] | None = None,
    prefix: str = "",
) -> tuple[dict[str, Any], list[str]]:
    """Apply one patch body.

    Returns the values that were patched (a cleared field is
    ``None``) and the paths that were cleared. An unknown key and a
    ``null`` for a field that cannot be empty are a 422.
    """
    values: dict[str, Any] = {}
    cleared: list[str] = []
    for key, value in patch.items():
        path = f"{prefix}{key}"
        if known is not None and path not in known:
            raise HTTPException(
                status_code=422,
                detail=f"unknown field: {path}",
            )
        if value is None:
            if path not in clearable:
                raise HTTPException(
                    status_code=422,
                    detail=f"{path} cannot be empty",
                )
            values[key] = None
            cleared.append(path)
        elif isinstance(value, Mapping):
            nested, nested_cleared = apply_patch(
                value,
                clearable=clearable,
                known=known,
                prefix=f"{path}.",
            )
            values[key] = nested
            cleared.extend(nested_cleared)
        else:
            values[key] = value
    return values, cleared


def merge_patch(
    current: Mapping[str, Any],
    patch: Mapping[str, Any],
    *,
    clearable: frozenset[str] = frozenset(),
    known: frozenset[str] | None = None,
) -> tuple[dict[str, Any], list[str]]:
    """Apply a patch body to a mapping.

    A nested object is merged, not replaced: the keys that are absent
    from the patch keep their value. Returns the merged mapping and
    the paths that were cleared.
    """
    values, cleared = apply_patch(patch, clearable=clearable, known=known)
    merged = dict(current)
    for key, value in values.items():
        existing = merged.get(key)
        if isinstance(value, Mapping) and isinstance(existing, Mapping):
            merged[key] = {**existing, **value}
        else:
            merged[key] = value
    return merged, cleared
