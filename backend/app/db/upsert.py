"""Insert-if-absent that works on PostgreSQL (production) and SQLite (tests)."""
from sqlalchemy.orm import Session


def insert_ignore(db: Session, model, rows: list[dict], index_elements: list[str]) -> int:
    """INSERT ... ON CONFLICT DO NOTHING. Returns how many rows were actually inserted."""
    dialect = db.get_bind().dialect.name
    if dialect == "postgresql":
        from sqlalchemy.dialects.postgresql import insert
    elif dialect == "sqlite":
        from sqlalchemy.dialects.sqlite import insert
    else:  # pragma: no cover
        raise RuntimeError(f"unsupported dialect {dialect}")
    inserted = 0
    for row in rows:  # one statement per row so the count is exact on both dialects
        result = db.execute(insert(model).values(**row).on_conflict_do_nothing(index_elements=index_elements))
        inserted += result.rowcount or 0
    return inserted
