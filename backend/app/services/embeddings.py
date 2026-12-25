from array import array
from functools import lru_cache
from math import isfinite

from openai import AuthenticationError, NotFoundError, PermissionDeniedError

from app.core.config import settings as cfg
from app.services.ai_usage import RequestUsage, budget
from app.services.documents import tokens
from app.services.vectors import ConfigurationError


@lru_cache
def model():
    from langchain_openai import OpenAIEmbeddings

    if not cfg.openai_api_key.strip():
        raise ConfigurationError("Set OPENAI_API_KEY.")
    return OpenAIEmbeddings(
        api_key=cfg.openai_api_key,
        model=cfg.openai_embedding_model,
        dimensions=cfg.openai_embedding_dimensions,
        request_timeout=30,
        max_retries=0,
        check_embedding_ctx_length=False,
        chunk_size=cfg.embedding_batch_size,
    )


def validate(values, size):
    if len(values) != size or any(
        len(v) != cfg.openai_embedding_dimensions or not all(map(isfinite, v))
        for v in values
    ):
        raise ConfigurationError("Unexpected embedding dimensions or values.")


class EmbeddingService:
    def __init__(self, db, scope):
        self.db = db
        self.scope = scope

    def embed(self, texts, source=None, pending=None, *, generation=None):
        count = sum(tokens(t) for t in texts)
        if (
            not texts
            or len(texts) > cfg.embedding_batch_size
            or count > 290000
            or any(not t.strip() or tokens(t) > 8191 for t in texts)
        ):
            raise ValueError("Invalid embedding batch.")
        operation={"AI_GENERATED_FAQ":"FAQ","HUMAN_APPROVED_ANSWER":"FAQ","MANUAL_FAQ":"FAQ","DOCUMENT":"DOCUMENT","MANUAL_TEXT":"TEXT"}[source.knowledge_type] if source else "QUERY"
        name=cfg.openai_embedding_model
        gid=generation.id if generation else None
        budget(self.db,gid,name,count)
        client=model()
        request=RequestUsage.scoped(self.scope,operation+"_EMBEDDING",name,source.id if source else generation.source_id if generation else None,gid)
        try:
            # Use the LangChain client's underlying SDK response to retain provider usage.
            response=client.client.create(input=texts,model=name,dimensions=cfg.openai_embedding_dimensions)
        except Exception as exc:
            request.record(self.db,status="Failed")
            if isinstance(exc,(AuthenticationError,PermissionDeniedError,NotFoundError)):
                raise ConfigurationError("OpenAI denied embedding access. Check the project key and model permissions.") from None
            raise
        values=[record.embedding for record in response.data]
        usage=getattr(response,"usage",None)
        request.identifier=getattr(response,"_request_id",None) or request.identifier
        try:
            validate(values,len(texts))
        except ConfigurationError:
            request.record(self.db,inputs=usage.prompt_tokens if usage else count,reported=bool(usage),status="Invalid")
            raise
        request.record(self.db,inputs=usage.prompt_tokens if usage else count,reported=bool(usage),commit=False)
        if pending:
            for chunk, value in zip(pending, values, strict=True):
                chunk.pending_embedding = array("f", value).tobytes()
        if self.scope.message_id is None:
            self.db.commit()
        return values

    def query(self, text, generation=None):
        return self.embed([text],generation=generation)[0]
