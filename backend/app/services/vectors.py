"""The only control-plane write is the explicit provisioning command."""

from functools import lru_cache
from time import monotonic, sleep

from pinecone import ConflictError, NotFoundError, Pinecone
from pinecone.models.indexes.deployment import ManagedDeployment
from pinecone.models.indexes.schema import DenseVectorField

from app.core.config import settings as cfg


class ConfigurationError(Exception):
    pass


def connect(provision=False):
    if not cfg.pinecone_api_key.strip():
        raise ConfigurationError("Set PINECONE_API_KEY.")
    pc = Pinecone(api_key=cfg.pinecone_api_key, timeout=15)
    name = cfg.pinecone_index_name
    if provision and not pc.indexes.exists(name):
        try:
            pc.indexes.create(
                name=name,
                schema={
                    "fields": {
                        "embedding": {
                            "type": "dense_vector",
                            "dimension": cfg.openai_embedding_dimensions,
                            "metric": "cosine",
                        }
                    }
                },
                deployment={
                    "deployment_type": "managed",
                    "cloud": cfg.pinecone_cloud,
                    "region": cfg.pinecone_region,
                },
                timeout=-1,
            )
        except ConflictError:
            pass
    deadline = monotonic() + 120
    while True:
        info = pc.indexes.describe(name)
        fields = info.schema.fields
        field = fields.get("embedding")
        deployment = info.deployment
        if (
            len(fields) != 1
            or not isinstance(field, DenseVectorField)
            or field.dimension != cfg.openai_embedding_dimensions
            or field.metric != "cosine"
            or not isinstance(deployment, ManagedDeployment)
            or deployment.cloud != cfg.pinecone_cloud
            or deployment.region != cfg.pinecone_region
        ):
            raise ConfigurationError(
                "Index configuration conflict. Check field, dimensions, cosine metric, cloud and region."
            )
        if info.status.ready and info.host:
            return pc.index(host=info.host).documents
        if monotonic() >= deadline:
            raise ConfigurationError("Index readiness timed out.")
        sleep(2)


@lru_cache(maxsize=1)
def client():
    return connect()


def fetch(namespace, ids):
    if not namespace or not ids:
        raise ValueError("A namespace and vector IDs are required.")
    index = client()
    try:
        response = index.fetch(namespace=namespace, ids=ids)
    except NotFoundError:
        return {}
    return {doc.id: doc.to_dict() for doc in response.documents.values()}


def delete(namespace, ids):
    if not namespace or not ids:
        raise ValueError("Refusing unscoped delete.")
    index = client()
    try:
        index.delete(namespace=namespace, ids=ids)
    except NotFoundError:
        return
    verify(namespace, ids, False)


def verify(namespace, ids, present, expected=None):
    for delay in (0, 0.5, 1, 2, 4, 8):
        sleep(delay)
        found = fetch(namespace, ids)
        if not present and not found:
            return
        if (
            present
            and set(found) == set(ids)
            and (
                not expected
                or all(
                    all(
                        found[doc["_id"]].get(key) == value
                        for key, value in doc.items()
                        if key not in {"embedding", "_id"}
                    )
                    for doc in expected
                )
            )
        ):
            return
    raise TimeoutError("Vector synchronization pending.")


def matches(scope, embedding, filters=None, limit=10, exclude_source=None, kinds=None):
    """Restricted vector matching for future retrieval. Never return provider content."""
    from pinecone import DenseVectorQuery

    if not 1 <= limit <= 300:
        raise ValueError("Invalid retrieval limit.")
    constraints=scope.metadata_filter(filters)
    if exclude_source:
        constraints["$and"].append({"knowledge_source_id":{"$ne":str(exclude_source)}})
    if kinds:
        constraints["$and"].append({"knowledge_type":{"$in":kinds}})
    result = client().search(
        namespace=scope.namespace,
        score_by=[DenseVectorQuery(values=embedding, field="embedding")],
        filter=constraints,
        top_k=limit,
    )
    return result.matches


def match_ids(scope, embedding, filters=None, limit=10, exclude_source=None):
    return [doc.id for doc in matches(scope, embedding, filters, limit * 3, exclude_source)]

def search(db,scope,embedding,filters=None,limit=10):
    return scope.authoritative(db,match_ids(scope,embedding,filters,limit),filters)[:limit]


if __name__ == "__main__":
    try:
        index = connect(provision=True)
        try:
            index.fetch(namespace="provision_check", ids=["connectivity"])
        except NotFoundError:
            pass
        print(cfg.pinecone_index_name, "ready", cfg.pinecone_cloud, cfg.pinecone_region)
    except ConfigurationError as exc:
        raise SystemExit(str(exc)) from None
    except Exception as exc:  # noqa: BLE001 - avoid exposing provider responses on the CLI
        raise SystemExit(
            f"Provisioning failed ({type(exc).__name__}). Check account access, cloud, region and network."
        ) from None
