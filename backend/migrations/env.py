"""Alembic setup. Offline SQL rendering needs no live credentials."""
from alembic import context
from backend.db import get_engine
from backend.db_models import Base, SCHEMA

target_metadata = Base.metadata


def include_name(name, type_, parent_names):
    if type_ == "schema":
        return name == SCHEMA
    return True


def include_object(obj, name, type_, reflected, compare_to):
    return not obj.info.get("external", False)


def configure(**kwargs):
    context.configure(
        target_metadata=target_metadata,
        include_schemas=True,
        include_name=include_name,
        include_object=include_object,
        version_table="chartsense_alembic_version",
        version_table_schema="public",
        **kwargs,
    )


if context.is_offline_mode():
    configure(dialect_name="postgresql", literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()
elif context.config.attributes.get("connection") is not None:
    # Tests pass a connection to a throwaway local database; DATABASE_URL is not read.
    configure(connection=context.config.attributes["connection"])
    with context.begin_transaction():
        context.run_migrations()
else:
    with get_engine().connect() as connection:
        configure(connection=connection)
        with context.begin_transaction():
            context.run_migrations()
