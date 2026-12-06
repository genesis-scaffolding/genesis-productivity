"""Contact endpoints: list, create, read, update, delete.

Mirrors the productivity router shape: per-request
:class:`Facade` build, bearer-token auth via
:func:`current_subject`, and entity-to-wire translation in a
single ``_contact_to_wire`` helper. Mounted under
``/api/v1/productivity/contacts`` so the existing router prefix keeps
every domain endpoint under one OpenAPI tag.
"""

from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, status

from ...entities import ContactCreate, ContactUpdate
from ..auth import current_subject
from ..query import (
    CONTACT_SORT_FIELDS,
    CollectionParams,
    collection_params,
    paginate,
    resolve_collection,
    sort_items,
)
from ..schemas import (
    COLLECTION_DESCRIPTION,
    PATCH_DESCRIPTION,
    ContactCreateIn,
    ContactListOut,
    ContactOut,
    ContactUpdateIn,
)
from .productivity import _facade

router = APIRouter(prefix="/productivity/contacts", tags=["productivity"])

# The multi-value fields of a contact. A null clears them to an empty
# list: the entity holds a list, never a null.
_LIST_FIELDS = ("additional_names", "emails", "phones", "urls", "addresses")


def _contact_to_wire(contact) -> ContactOut:
    """Translate a :class:`Contact` entity to the wire model."""
    return ContactOut(
        uid=contact.uid,
        name=contact.name,
        given_name=contact.given_name,
        family_name=contact.family_name,
        additional_names=contact.additional_names,
        name_prefix=contact.name_prefix,
        name_suffix=contact.name_suffix,
        nickname=contact.nickname,
        organization=contact.organization,
        title=contact.title,
        emails=contact.emails,
        phones=contact.phones,
        urls=contact.urls,
        addresses=contact.addresses,
        note=contact.note,
        birthday=contact.birthday,
        created=contact.created,
        modified=contact.modified,
    )


@router.get(
    "",
    response_model=ContactListOut,
    description=(
        "List the contacts.\n\n"
        "The free-text filter is a case-insensitive substring match across name, "
        "organization, nickname, and emails.\n\n"
        f"{COLLECTION_DESCRIPTION}"
    ),
)
def list_contacts(
    subject: Annotated[str, Depends(current_subject)],
    params: Annotated[CollectionParams, Depends(collection_params)],
) -> ContactListOut:
    """List the contacts. The collection convention (ADR-038) applies."""
    query = resolve_collection(params, allowed_sort_fields=CONTACT_SORT_FIELDS)
    facade = _facade(subject)
    all_contacts = facade.carddav.list_contacts(search=query.q)
    items = [_contact_to_wire(c) for c in all_contacts]
    items = sort_items(items, query.sort)
    page, total, offset, limit = paginate(items, query.offset, query.limit)
    return ContactListOut(items=page, total=total, offset=offset, limit=limit)


@router.post("", response_model=ContactOut, status_code=status.HTTP_201_CREATED)
def create_contact(
    body: ContactCreateIn,
    subject: Annotated[str, Depends(current_subject)],
) -> ContactOut:
    """Create a contact."""
    facade = _facade(subject)
    contact = facade.carddav.create_contact(
        ContactCreate(
            name=body.name,
            given_name=body.given_name,
            family_name=body.family_name,
            additional_names=body.additional_names,
            name_prefix=body.name_prefix,
            name_suffix=body.name_suffix,
            nickname=body.nickname,
            organization=body.organization,
            title=body.title,
            emails=body.emails,
            phones=body.phones,
            urls=body.urls,
            addresses=body.addresses,
            note=body.note,
            birthday=body.birthday,
        )
    )
    return _contact_to_wire(contact)


@router.get("/{uid}", response_model=ContactOut)
def read_contact(
    uid: str,
    subject: Annotated[str, Depends(current_subject)],
) -> ContactOut:
    """Read one contact."""
    facade = _facade(subject)
    contact = facade.carddav.get_contact(uid)
    if contact is None:
        raise HTTPException(status_code=404, detail="Contact not found")
    return _contact_to_wire(contact)


@router.patch(
    "/{uid}",
    response_model=ContactOut,
    description=f"Patch one contact.\n\n{PATCH_DESCRIPTION}",
)
def update_contact(
    uid: str,
    body: ContactUpdateIn,
    subject: Annotated[str, Depends(current_subject)],
) -> ContactOut:
    """Patch one contact. The patch convention (ADR-038) applies."""
    facade = _facade(subject)
    existing = facade.carddav.get_contact(uid)
    if existing is None:
        raise HTTPException(status_code=404, detail="Contact not found")

    values = body.patch()
    kwargs: dict[str, Any] = {}
    for field_name in (
        "name",
        "given_name",
        "family_name",
        "additional_names",
        "name_prefix",
        "name_suffix",
        "nickname",
        "organization",
        "title",
        "emails",
        "phones",
        "urls",
        "addresses",
        "note",
        "birthday",
    ):
        if field_name not in values:
            continue
        value = values[field_name]
        if value is None and field_name in _LIST_FIELDS:
            # A cleared multi-value field is an empty list.
            value = []
        kwargs[field_name] = value

    if not kwargs:
        return _contact_to_wire(existing)

    contact = facade.carddav.update_contact(uid, ContactUpdate(**kwargs))
    if contact is None:
        raise HTTPException(status_code=409, detail="Contact was modified concurrently")
    return _contact_to_wire(contact)


@router.delete("/{uid}", status_code=status.HTTP_204_NO_CONTENT)
def delete_contact(
    uid: str,
    subject: Annotated[str, Depends(current_subject)],
) -> None:
    """Delete one contact."""
    facade = _facade(subject)
    if not facade.carddav.delete_contact(uid):
        raise HTTPException(status_code=404, detail="Contact not found")
