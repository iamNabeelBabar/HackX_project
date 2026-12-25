import asyncio
import logging
from functools import lru_cache

from fastapi import HTTPException
from langchain_core.exceptions import OutputParserException
from langchain_openai import ChatOpenAI
from openai import APIError, APITimeoutError, RateLimitError
from pydantic import BaseModel, ValidationError
from starlette.concurrency import run_in_threadpool

from app.core.config import settings
from app.prompts.purpose import purpose_prompt
from app.schemas import Suggestion
from app.services.ai_usage import RequestUsage
from app.services.documents import tokens

logger = logging.getLogger(__name__)


class Draft(BaseModel):
    purpose: str | None


@lru_cache(maxsize=1)
def generator():
    model = ChatOpenAI(
        model="gpt-4o-mini",
        api_key=settings.openai_api_key,
        temperature=0.25,
        max_tokens=240,
        timeout=15,
        max_retries=0,
    )
    return purpose_prompt | model.with_structured_output(
        Draft, method="json_schema", strict=True, include_raw=True
    )


async def suggest(description: str, organization_type: str | None = None, *, db,actor,organization_id) -> Suggestion:
    if not settings.openai_api_key.strip():
        raise HTTPException(
            503, "AI suggestions are not configured. Enter a purpose manually."
        )
    request=RequestUsage(actor,"PURPOSE_RECOMMENDATION","gpt-4o-mini",organization_id)
    result=None
    status="Failed"
    try:
        async with asyncio.timeout(18):
            result = await generator().ainvoke(
                {
                    "description": description,
                    "organization_type": organization_type or "Unspecified",
                }
            )
        status="Invalid"
        draft = result["parsed"]
        if draft is None or result["parsing_error"] is not None:
            raise HTTPException(
                502,
                "Could not generate a usable suggestion. Try again or write your own.",
            )
        if not draft.purpose:
            raise HTTPException(
                422, "Describe your services and who you serve, then try again."
            )
        suggestion=Suggestion(purpose=draft.purpose)
        status="Succeeded"
        return suggestion
    except (APITimeoutError, TimeoutError):
        raise HTTPException(
            504, "The suggestion timed out. Try again or enter your own purpose."
        ) from None
    except RateLimitError:
        raise HTTPException(
            503,
            "AI capacity is temporarily unavailable. Try later or enter a purpose manually.",
        ) from None
    except (APIError, OutputParserException, ValidationError, ValueError) as error:
        logger.warning("Purpose generation failed (%s)", type(error).__name__)
        raise HTTPException(
            502, "AI could not generate a purpose. Try again or enter one manually."
        ) from None
    finally:
        raw=result.get("raw") if result else None
        await run_in_threadpool(request.record,db,raw=raw,status=status,
            inputs=tokens(purpose_prompt.format(description=description,organization_type=organization_type or "Unspecified")) if result else 0,
            outputs=tokens(str(result["parsed"])) if result else 0)
